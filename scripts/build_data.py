#!/usr/bin/env python3
"""Build sharded offline dataset (`data/manifest.js` + `data/venues/*.js`) for the
IEEE IC & Microwave Paper Index (2000–2026).

Supports 15 venues across Solid-State Circuits, VLSI, RF/Microwave, and Circuits & Systems:
  Conferences (8): ISSCC, CICC, VLSI, VLSI-C, VLSI-T, ESSERC (ESSCIRC/ESSERC), A-SSCC, RFIC
  Journals    (7): JSSC, OJ-SSCS, TCAS-I, TCAS-II, TMTT, MWCL (MGWL/MWCL/MWTL), JMW

Reads standardized canonical JSONL files from `--input-dir` (never modifies source files).
Outputs:
  - `data/manifest.js`         (`window.PAPERS_MANIFEST = ...;`)
  - `data/venues/<shard>.js`   (`window.__PAPERS_SHARDS["<shard>"] = ...;`)

Every generated data shard is at most 4.2 MiB (splitting large venues on year boundaries),
keeping Git commits lean and 100% compatible with both GitHub Pages and double-click `file://`.
"""

from __future__ import annotations

import argparse
from collections import Counter, defaultdict
from datetime import datetime, timezone
import html
import json
from pathlib import Path
import re
import sys
import unicodedata
from typing import Dict, List, Optional, Sequence, Tuple

# ---------------------------------------------------------------------------
# Paths, Venue Registry & Constants
# ---------------------------------------------------------------------------

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_LOCAL_CANON = REPO_ROOT.parent / "_ic_paper_index_src" / "data_canonical"
DEFAULT_INPUT_DIR = DEFAULT_LOCAL_CANON if DEFAULT_LOCAL_CANON.exists() else (REPO_ROOT / "data_canonical")
DEFAULT_OUT_DIR = REPO_ROOT / "data"
SEARCH_RULES = REPO_ROOT / "src_app" / "src" / "lib" / "searchRules.json"

MAX_SHARD_BYTES = int(4.2 * 1024 * 1024)  # 4.2 MiB hard ceiling (Git pre-commit is 5.0 MiB)
SPLIT_TARGET_BYTES = int(3.5 * 1024 * 1024)

YEAR_MIN = 2000
YEAR_MAX = 2026
YEARS = list(range(YEAR_MIN, YEAR_MAX + 1))

PACKS = (
    {"id": "ic", "label": "集成电路与系统", "defaultEnabled": True},
    {"id": "rf", "label": "射频与微波", "defaultEnabled": True},
    {"id": "optics_core", "label": "光通信与硅光核心", "defaultEnabled": False},
    {"id": "optics_broad", "label": "泛光学高通量刊会", "defaultEnabled": False},
)

# Inclusive windows keyed by slug, e.g. ((2000, 2015), (2016, 2021), (2022, 2026)).
# Keep the configured bounds in the file name as new records fill out a window.
SHARD_YEAR_BUCKETS: Dict[str, Tuple[Tuple[int, int], ...]] = {
    "jlt": ((2000, 2015), (2016, 2026)),
    "ptl": ((2000, 2014), (2015, 2026)),
    "ofc": ((2000, 2015), (2016, 2026)),
    "cleo_eu": ((2000, 2013), (2014, 2026)),
    "oe": ((2000, 2009), (2010, 2012), (2013, 2015), (2016, 2018),
           (2019, 2021), (2022, 2024), (2025, 2026)),
    "ol": ((2000, 2010), (2011, 2016), (2017, 2022), (2023, 2026)),
    "cleo": ((2000, 2007), (2008, 2012), (2013, 2017), (2018, 2022), (2023, 2026)),
}

# Ordered venue registry: defines display order, group, colors, aliases, citation metadata, and notes.
VENUE_SPECS = (
    # --- Conferences ---
    {
        "code": "ISSCC",
        "slug": "isscc",
        "group": "conference",
        "label": "ISSCC",
        "abbr": "IEEE ISSCC",
        "fullName": "IEEE International Solid-State Circuits Conference",
        "color": "#18181B",
        "omittedYears": [],
        "priority": 1,
        "note": "含官方 Tutorial 与 Short Course",
    },
    {
        "code": "CICC",
        "slug": "cicc",
        "group": "conference",
        "label": "CICC",
        "abbr": "IEEE CICC",
        "fullName": "IEEE Custom Integrated Circuits Conference",
        "color": "#52525B",
        "omittedYears": [2016],
        "priority": 2,
        "note": "2016 年未举办（0 篇）；含官方 Tutorial",
    },
    {
        "code": "VLSI",
        "slug": "vlsi",
        "group": "conference",
        "label": "VLSI (22–26)",
        "abbr": "IEEE Symp. VLSI Technol. Circuits",
        "fullName": "IEEE Symposium on VLSI Technology and Circuits (2022–2026 合卷)",
        "color": "#0F766E",
        "omittedYears": [],
        "priority": 4,
        "note": "2022 起 VLSI Circuits 与 VLSI Technology 合并为统一论文集",
    },
    {
        "code": "VLSI-C",
        "slug": "vlsi_c",
        "group": "conference",
        "label": "VLSI-C",
        "abbr": "Symp. VLSI Circuits",
        "fullName": "IEEE Symposium on VLSI Circuits (2000–2021 电路卷)",
        "color": "#14B8A6",
        "omittedYears": [],
        "priority": 5,
        "note": "2000–2021 独立电路分卷（2022 起并入 VLSI）",
    },
    {
        "code": "VLSI-T",
        "slug": "vlsi_t",
        "group": "conference",
        "label": "VLSI-T",
        "abbr": "Symp. VLSI Technol.",
        "fullName": "IEEE Symposium on VLSI Technology (2000–2021 工艺卷)",
        "color": "#0D9488",
        "omittedYears": [],
        "priority": 6,
        "note": "2000–2021 独立工艺器件分卷（2022 起并入 VLSI）",
    },
    {
        "code": "RFIC",
        "slug": "rfic",
        "pack": "rf",
        "group": "conference",
        "label": "RFIC",
        "abbr": "IEEE RFIC Symp.",
        "fullName": "IEEE Radio Frequency Integrated Circuits Symposium",
        "color": "#C2410C",
        "omittedYears": [],
        "priority": 7,
        "note": "",
    },
    {
        "code": "ESSERC",
        "slug": "esserc",
        "group": "conference",
        "label": "ESSCIRC/ESSERC",
        "abbr": "IEEE ESSCIRC / ESSERC",
        "fullName": "IEEE European Solid-State Circuits / Electronics Research Conference",
        "color": "#7C3AED",
        "omittedYears": [2020],
        "priority": 8,
        "note": "2000–2023 为 ESSCIRC（2020 因疫情停办），2024 起更名合并为 ESSERC",
    },
    {
        "code": "A-SSCC",
        "slug": "asscc",
        "group": "conference",
        "label": "A-SSCC",
        "abbr": "IEEE A-SSCC",
        "fullName": "IEEE Asian Solid-State Circuits Conference",
        "color": "#6D28D9",
        "omittedYears": [],
        "priority": 9,
        "note": "2005 年首届。2026 年仅收录官方口头报告议程，待正式出版。",
    },
    # --- Journals ---
    {
        "code": "JSSC",
        "slug": "jssc",
        "group": "journal",
        "label": "JSSC",
        "abbr": "IEEE J. Solid-State Circuits",
        "fullName": "IEEE Journal of Solid-State Circuits",
        "color": "#2563EB",
        "omittedYears": [],
        "priority": 3,
        "note": "含 Early Access 与编辑部/勘误记录",
    },
    {
        "code": "OJ-SSCS",
        "slug": "oj_sscs",
        "group": "journal",
        "label": "OJ-SSCS",
        "abbr": "IEEE Open J. Solid-State Circuits Soc.",
        "fullName": "IEEE Open Journal of the Solid-State Circuits Society",
        "color": "#3B82F6",
        "omittedYears": [],
        "priority": 10,
        "note": "2021 年创刊；含 Early Access",
    },
    {
        "code": "TCAS-I",
        "slug": "tcas1",
        "group": "journal",
        "label": "TCAS-I",
        "abbr": "IEEE Trans. Circuits Syst. I",
        "fullName": "IEEE Transactions on Circuits and Systems I: Regular Papers",
        "color": "#0284C7",
        "omittedYears": [],
        "priority": 11,
        "note": "2000–2003 为 Fundamental Theory & Applications，2004 起为 Regular Papers",
    },
    {
        "code": "TCAS-II",
        "slug": "tcas2",
        "group": "journal",
        "label": "TCAS-II",
        "abbr": "IEEE Trans. Circuits Syst. II",
        "fullName": "IEEE Transactions on Circuits and Systems II: Express Briefs",
        "color": "#0EA5E9",
        "omittedYears": [],
        "priority": 12,
        "note": "2000–2003 为 Analog & Digital Signal Processing，2004 起为 Express Briefs",
    },
    {
        "code": "TMTT",
        "slug": "tmtt",
        "pack": "rf",
        "group": "journal",
        "label": "TMTT",
        "abbr": "IEEE Trans. Microw. Theory Techn.",
        "fullName": "IEEE Transactions on Microwave Theory and Techniques",
        "color": "#DC2626",
        "omittedYears": [],
        "priority": 13,
        "note": "含 Early Access",
    },
    {
        "code": "MWCL",
        "slug": "mwcl",
        "pack": "rf",
        "group": "journal",
        "label": "MWCL/MWTL",
        "abbr": "IEEE Microw. Wireless Technol. Lett.",
        "fullName": "IEEE Microwave and Wireless Components / Technology Letters",
        "color": "#EA580C",
        "omittedYears": [],
        "priority": 14,
        "note": "2000 为 MGWL，2001–2022 为 MWCL，2023 起更名 MWTL",
    },
    {
        "code": "JMW",
        "slug": "jmw",
        "pack": "rf",
        "group": "journal",
        "label": "JMW",
        "abbr": "IEEE J. Microw.",
        "fullName": "IEEE Journal of Microwaves",
        "color": "#E11D48",
        "omittedYears": [],
        "priority": 15,
        "note": "2021 年创刊；含 Early Access",
    },
    # --- Optical communications, silicon photonics, and broader optics ---
    {
        "code": "JLT", "slug": "jlt", "pack": "optics_core", "group": "journal",
        "label": "JLT", "abbr": "IEEE/Optica J. Lightwave Technol.",
        "fullName": "IEEE/Optica Journal of Lightwave Technology", "color": "#0369A1",
        "omittedYears": [], "priority": 16, "doiPrefixes": ["10.1109/JLT.", "10.1109/50."],
        "note": "",
    },
    {
        "code": "PTL", "slug": "ptl", "pack": "optics_core", "group": "journal",
        "label": "PTL", "abbr": "IEEE Photon. Technol. Lett.",
        "fullName": "IEEE Photonics Technology Letters", "color": "#0284C7",
        "omittedYears": [], "priority": 17, "doiPrefixes": ["10.1109/LPT.", "10.1109/68."],
        "note": "",
    },
    {
        "code": "JSTQE", "slug": "jstqe", "pack": "optics_core", "group": "journal",
        "label": "JSTQE", "abbr": "IEEE J. Sel. Topics Quantum Electron.",
        "fullName": "IEEE Journal of Selected Topics in Quantum Electronics", "color": "#0891B2",
        "omittedYears": [], "priority": 18, "doiPrefixes": ["10.1109/JSTQE.", "10.1109/2944."],
        "note": "",
    },
    {
        "code": "JOCN", "slug": "jocn", "pack": "optics_core", "group": "journal",
        "label": "JOCN", "abbr": "J. Opt. Commun. Netw.",
        "fullName": "IEEE/Optica Journal of Optical Communications and Networking", "color": "#0E7490",
        "omittedYears": [], "priority": 19, "doiPrefixes": ["10.1364/JOCN."],
        "note": "2009 年创刊",
    },
    {
        "code": "JQE", "slug": "jqe", "pack": "optics_core", "group": "journal",
        "label": "JQE", "abbr": "IEEE J. Quantum Electron.",
        "fullName": "IEEE Journal of Quantum Electronics", "color": "#1D4ED8",
        "omittedYears": [], "priority": 20, "doiPrefixes": ["10.1109/JQE.", "10.1109/3."],
        "note": "",
    },
    {
        "code": "PJ", "slug": "pj", "pack": "optics_core", "group": "journal",
        "label": "PJ", "abbr": "IEEE Photon. J.",
        "fullName": "IEEE Photonics Journal", "color": "#2563EB",
        "omittedYears": [], "priority": 21, "doiPrefixes": ["10.1109/JPHOT."],
        "note": "2009 年创刊",
    },
    {
        "code": "Optica", "slug": "optica", "pack": "optics_core", "group": "journal",
        "label": "Optica", "abbr": "Optica",
        "fullName": "Optica", "color": "#4F46E5",
        "omittedYears": [], "priority": 22, "doiPrefixes": ["10.1364/OPTICA."],
        "note": "2014 年创刊",
    },
    {
        "code": "PRJ", "slug": "prj", "pack": "optics_core", "group": "journal",
        "label": "PRJ", "abbr": "Photonics Res.",
        "fullName": "Photonics Research", "color": "#6366F1",
        "omittedYears": [], "priority": 23, "doiPrefixes": ["10.1364/PRJ."],
        "note": "2013 年创刊",
    },
    {
        "code": "NatPhoton", "slug": "natphoton", "pack": "optics_core", "group": "journal",
        "label": "NatPhoton", "abbr": "Nat. Photonics",
        "fullName": "Nature Photonics", "color": "#7C3AED",
        "omittedYears": [], "priority": 24,
        "doiPrefixes": ["10.1038/s41566-", "10.1038/nphoton."],
        "note": "含 News & Views / Highlights 等非技术条目，默认隐藏",
    },
    {
        "code": "OFC", "slug": "ofc", "pack": "optics_core", "group": "conference",
        "label": "OFC", "abbr": "Optical Fiber Commun. Conf.",
        "fullName": "Optical Fiber Communication Conference", "color": "#047857",
        "omittedYears": [], "priority": 25,
        "doiPrefixes": ["10.1364/OFC.", "10.1364/NFOEC.", "10.1109/OFC."], "note": "",
    },
    {
        "code": "ECOC", "slug": "ecoc", "pack": "optics_core", "group": "conference",
        "label": "ECOC", "abbr": "Eur. Conf. Opt. Commun.",
        "fullName": "European Conference on Optical Communication", "color": "#059669",
        "omittedYears": [2000, 2003, 2004], "priority": 26,
        "doiPrefixes": ["10.1109/ECOC.", "10.1049/cp.", "10.1049/icp.", "10.1364/ECOC.", "10.1364/ECEOC."],
        "note": "2000、2003、2004 年原出版商未向 IEEE / Crossref 登记官方 DOI",
    },
    {
        "code": "SiPhotonics", "slug": "siphotonics", "pack": "optics_core", "group": "conference",
        "label": "SiPhotonics", "abbr": "IEEE Silicon Photonics Conf.",
        "fullName": "IEEE Silicon Photonics Conference", "color": "#10B981",
        "omittedYears": [], "priority": 27,
        "doiPrefixes": ["10.1109/GROUP4.", "10.1109/GFP.", "10.1109/SiPhotonics."],
        "note": "2004–2023 年名为 IEEE GFP，2024 年起更名为 SiPhotonics",
    },
    {
        "code": "OIP", "slug": "oip", "pack": "optics_core", "group": "conference",
        "label": "OIP", "abbr": "IEEE Opt. Interconnects Photon.",
        "fullName": "IEEE Optical Interconnects & Photonics", "color": "#0D9488",
        "omittedYears": [], "priority": 28,
        "doiPrefixes": ["10.1109/OIC.", "10.1109/OIP."],
        "note": "2012 年起举办，原名 OI Conference",
    },
    {
        "code": "MWP", "slug": "mwp", "pack": "optics_core", "group": "conference",
        "label": "MWP", "abbr": "IEEE Int. Top. Meeting Microw. Photon.",
        "fullName": "IEEE International Topical Meeting on Microwave Photonics", "color": "#14B8A6",
        "omittedYears": [], "priority": 29, "doiPrefixes": ["10.1109/MWP."], "note": "",
    },
    {
        "code": "OE", "slug": "oe", "pack": "optics_broad", "group": "journal",
        "label": "OE", "abbr": "Opt. Express",
        "fullName": "Optics Express", "color": "#9333EA",
        "omittedYears": [], "priority": 30, "doiPrefixes": ["10.1364/OE.", "10.1364/OPEX."], "note": "",
    },
    {
        "code": "OL", "slug": "ol", "pack": "optics_broad", "group": "journal",
        "label": "OL", "abbr": "Opt. Lett.",
        "fullName": "Optics Letters", "color": "#A855F7",
        "omittedYears": [], "priority": 31, "doiPrefixes": ["10.1364/OL."], "note": "",
    },
    {
        "code": "CLEO", "slug": "cleo", "pack": "optics_broad", "group": "conference",
        "label": "CLEO", "abbr": "Conf. Lasers Electro-Optics",
        "fullName": "Conference on Lasers and Electro-Optics (US Main Conference)", "color": "#D97706",
        "omittedYears": [], "priority": 32,
        "doiPrefixes": ["10.1109/CLEO.", "10.1109/QELS.", "10.1364/CLEO_AT.", "10.1364/CLEO_SI.", "10.1364/CLEO_QELS."],
        "note": "CLEO 美国主会",
    },
    {
        "code": "CLEO-EU", "slug": "cleo_eu", "pack": "optics_broad", "group": "conference",
        "label": "CLEO-EU", "abbr": "CLEO/Europe–EQEC",
        "fullName": "CLEO/Europe–EQEC European Conference", "color": "#EA580C",
        "omittedYears": [2001, 2002, 2004, 2006, 2008, 2010, 2012, 2014, 2015, 2016, 2018, 2020, 2022, 2024, 2026],
        "priority": 33,
        "doiPrefixes": ["10.1109/CLEOE-EQEC.", "10.1109/CLEOE.", "10.1109/CLEOE-IQEC.", "10.1109/EQEC.", "10.1109/IQEC."],
        "note": "双年举办；2015 年未在 IEEE / Optica / Crossref 登记官方 DOI",
    },
    {
        "code": "CLEO-PR", "slug": "cleo_pr", "pack": "optics_broad", "group": "conference",
        "label": "CLEO-PR", "abbr": "CLEO Pacific Rim",
        "fullName": "Conference on Lasers and Electro-Optics Pacific Rim", "color": "#F59E0B",
        "omittedYears": [], "priority": 34,
        "doiPrefixes": ["10.1109/CLEOPR.", "10.1109/CLEO-PR.", "10.1109/IQEC-CLEO.", "10.1364/CLEOPR."],
        "note": "2001–2017 年单数年举办，2018 年起改为双数年举办",
    },
)

VENUE_BY_CODE = {v["code"]: v for v in VENUE_SPECS}
VENUE_RANK = {v["code"]: i for i, v in enumerate(VENUE_SPECS)}

CANONICAL_TOPICS = (
    "RF射频/功放/混频器",
    "天线/微波无源/电磁",
    "滤波器",
    "PLL/DLL与时钟/频率合成",
    "ADC/DAC与数据转换",
    "高速IO/SerDes与收发链路",
    "电源管理/电压转换",
    "模拟电路基础",
    "存储器",
    "处理器/DSP/数字逻辑",
    "图像传感器/成像",
    "传感器/MEMS/生物医疗",
    "器件/工艺/建模/可靠性",
    "控制/动力学与系统理论",
    "信号/图像与通信算法",
    "编辑部/索引/更正/评论",
    "其他/待归类",
    "光通信系统与相干传输",
    "硅光与光子集成电路",
    "激光器/调制器与光电器件",
    "通用光学与基础光子学",
)

NON_TECHNICAL_DOC_TYPES = frozenset({
    "社论与导言",
    "更正与勘误",
    "评论与回复",
    "撤稿声明(Notice of Violation)",
    "关注声明", "移除通知", "撤稿通知", "违反出版原则的通知", "已撤稿原文",
    "研讨会议程", "主席致辞", "专题讨论", "分会介绍", "审稿人名单",
    "专利题录汇编", "跨刊题录汇编", "人物访谈", "联合场次另卷题录",
    "同页重复题录", "已有正式版的早期题录",
    "主编短文", "期末同题短文", "跨年重收题录", "纪念文章",
})

NON_PERSON_AUTHORS = frozenset({
    "Reality Labs",
    "Meta",
})

# ---------------------------------------------------------------------------
# Text normalization helpers (matching only; displayed fields stay verbatim)
# ---------------------------------------------------------------------------

_DASH_RE = re.compile(r"[‐‑‒–—―−]")
_TEX_MU_M_RE = re.compile(r"\\mu\s*(?:\\mathrm\{\s*m\s*\}|m\b)")
_HTML_TAG_RE = re.compile(
    r"</?(?:sub|sup|i|b|em|strong|span|br|p|div|font|small|big|u|tt|code)\b[^>]*>",
    re.I,
)


def normalize_for_match(title: str) -> str:
    if not title:
        return ""
    s = html.unescape(str(title))
    s = unicodedata.normalize("NFKC", s)
    s = _HTML_TAG_RE.sub(" ", s)
    s = _TEX_MU_M_RE.sub("um", s)
    s = re.sub(r"[uμµ]hboxm\b", "um", s)
    s = re.sub(r"(?<![0-9])\.(\d+)\s*(?:[uμµ]m)\b", r"0.\1um", s)
    s = _DASH_RE.sub("-", s)
    s = re.sub(r"^\s*\d{1,2}\.\d{1,2}\s+(?=[A-Za-z0-9\"'(])", "", s)
    s = (
        s.replace("ΣΔ", " Sigma-Delta ")
        .replace("ΔΣ", " Delta-Sigma ")
        .replace("σδ", " sigma-delta ")
        .replace("δσ", " delta-sigma ")
        .replace("∑∆", " Sigma-Delta ")
        .replace("∆∑", " Delta-Sigma ")
        .replace("Σ-Δ", " Sigma-Delta ")
        .replace("Δ-Σ", " Delta-Sigma ")
    )
    s = s.replace("$", " ").replace("{", " ").replace("}", " ")
    s = re.sub(r"\s+", " ", s).strip()
    return s


# ---------------------------------------------------------------------------
# Process Node & Technology Family Extraction (strict, zero optical leaks)
# ---------------------------------------------------------------------------

_UM_TO_NM = {
    "0.1": 100, "0.10": 100, "0.11": 110, "0.12": 120, "0.13": 130,
    "0.14": 140, "0.15": 150, "0.153": 153, "0.16": 160, "0.18": 180,
    "0.2": 200, "0.20": 200, "0.22": 220, "0.24": 240, "0.25": 250,
    "0.3": 300, "0.30": 300, "0.35": 350, "0.4": 400, "0.40": 400,
    "0.5": 500, "0.50": 500, "0.6": 600, "0.60": 600, "0.65": 650, "0.7": 700,
    "0.8": 800, "0.80": 800, "1": 1000,
}

_PRIMARY_NM_NODES = {
    2, 3, 4, 5, 6, 7, 8, 10, 12, 14, 16, 20, 22, 28, 32, 40, 45, 55, 65, 90,
    110, 120, 130, 150, 180, 250, 350, 500, 600, 800,
}

_NM_TOKEN_RE = re.compile(r"(?<![A-Za-z0-9.])(\d+(?:\.\d+)?)\s*-?\s*nm\b", re.I)
_UM_TOKEN_RE = re.compile(r"(?<![A-Za-z0-9.])(0\.\d+|1)\s*-?\s*[uμµ]m\b", re.I)

_NON_NODE_AFTER_RE = re.compile(
    r"^\s*-?\s*(?:"
    r"wavelengths?|spectral|optical\s+(?:band|range|window|spectrum)|band\b|laser|leds?|light|"
    r"resolutions?|precisions?|accurac(?:y|ies)|rms|errors?|noise|jitter|shifts?|drifts?|"
    r"pitches?|pixels?|thick(?:ness)?|spacings?|steps?|diameters?|radi(?:us|i)|gaps?|widths?|"
    r"displacements?|range\b|deflections?|cells?\s+area|²|\^2|2\b|x\s*\d|×\s*\d|unit\s+pixels?|"
    r"full-?depth|trench|sub-?pixels?|backside|micro-?bumps?|bumps?|pads?|vias?|lines?\s+width|"
    r"bond|pitch-?matched|concentration|molar|roughness|gate\s+pitch|metal\s+pitch|half-?pitch|"
    r"fin\s+pitch|film|layer|oxide|spacer|channel\s+thickness|eot\b"
    r")",
    re.I,
)
_OPTICAL_BEFORE_RE = re.compile(r"(?:wavelength|spectral|at|from|of|\d+\s*/\s*)\s*$", re.I)
_UM_PROCESS_CTX_RE = re.compile(
    r"\b(?:cmos|bicmos|bcd|bcdmos|soi|fd-?soi|sige|gaas|inp|gan|hemt|phemt|mhemt|hbt|dhbt|mosfet|process|"
    r"technology|technologies|foundry|digital\s+process|standard|bulk|triple-?well|high-?voltage|"
    r"hv|epi|flash|sram|dram|fram|mram|pram|rram|reram|nand|nor|sti|nvm|rom|embedded|logic|"
    r"copper|cu|metal|dpdm|poly|dm|dmos|ldmos|jfet|fet|tft|mmic)\b",
    re.I,
)

_PROC_FAMILY_RULES: Sequence[Tuple[str, re.Pattern, Optional[re.Pattern]]] = (
    ("CFET", re.compile(r"\b(?:cfets?|complementary\s+fet|3dsfet)\b", re.I), None),
    ("GAA", re.compile(r"\b(?:GAA|GAAFETs?|GAA-NS|gate[- ]all[- ]around)\b", re.I), None),
    ("Nanosheet", re.compile(r"\bnanosheets?\b", re.I), None),
    ("FinFET", re.compile(r"\bfinfets?\b", re.I), None),
    ("FD-SOI", re.compile(r"\b(?:fd-?soi|utbb[\-\s]?soi|etsoi|fully[- ]depleted\s+(?:extremely\s+thin\s+)?soi)\b", re.I), None),
    ("SOI", re.compile(r"\b(?:pd-?soi|soi|silicon-on-insulator|gan-on-soi|rf-?soi|sos\s+cmos|silicon-on-sapphire)\b", re.I), None),
    ("BCD", re.compile(r"\b(?:bcd|bcdmos|bipolar-cmos-dmos)\b", re.I), re.compile(r"\bBCD\s+adders?\b", re.I)),
    ("GaN", re.compile(r"\b(?:GaN|AlGaN|InGaN)(?:[-/](?:on[-/])?(?:Si|SiC|SOI|HEMTs?|FETs?|ICs?|MMICs?))?\b"), re.compile(r"\bgenerative\s+adversarial\b", re.I)),
    ("SiC", re.compile(r"\b(?:(?:\dH-)?SiC|silicon\s+carbide)\b"), re.compile(r"\bself-?interference\s+cancellation\b", re.I)),
    ("Ga2O3", re.compile(r"\b(?:Ga2O3|β-Ga2O3|gallium\s+oxide)\b", re.I), None),
    ("SiGe", re.compile(r"\bSiGe\b"), None),
    ("BiCMOS", re.compile(r"\bbicmos\b", re.I), None),
    ("GaAs", re.compile(r"\bGaAs\b"), None),
    ("InGaAs", re.compile(r"\bInGaAs\b"), None),
    ("AlGaAs", re.compile(r"\bAlGaAs\b"), None),
    ("InP", re.compile(r"\bInP\b"), None),
    ("HEMT / pHEMT", re.compile(r"\b(?:p?hemts?|mhemts?)\b", re.I), None),
    ("HBT / DHBT", re.compile(r"\b(?:d?hbts?)\b", re.I), None),
    ("IGZO / 氧化物半导体", re.compile(r"\b(?:a-?igzo|igzo|in2o3|ito\s+tfts?|oxide\s+semiconductor|zno\s+(?:fet|tft|channel))\b", re.I), None),
    ("2D 材料", re.compile(r"\b(?:mos2|wse2|ws2|graphene|2-?d\s+(?:materials?|transistors?|fets?|nmos|pmos|channels?))\b", re.I), None),
    ("CNT / 碳纳米管", re.compile(r"\b(?:cnts?|cntfets?|cnfets?|carbon[- ]nanotubes?)\b", re.I), None),
    ("LTCC / LCP", re.compile(r"\b(?:ltcc|htcc|lcp\s+(?:substrate|package|antenna|filter|interconnect)|liquid\s+crystal\s+polymer)\b", re.I), None),
    ("LDMOS / HV", re.compile(r"\b(?:ldmos|hv-?cmos|high-?voltage\s+cmos|dmos)\b", re.I), None),
    ("CMOS", re.compile(r"\b(?:cmos|rf-?cmos|rfcmos|cryo-?cmos|hv-?cmos|bcdmos)\b", re.I), None),
)

_OPTICAL_PROC_FAMILY_RULES: Sequence[Tuple[str, re.Pattern, Optional[re.Pattern]]] = (
    ("SiPh / 硅光", re.compile(r"\b(?:SiPh|silicon\s+photonics?|silicon\s+photonic\s+(?:platform|integrat\w*|circuit))\b", re.I), None),
    ("SiN / 氮化硅", re.compile(r"\b(?:SiN|Si3N4|silicon\s+nitride)\b"), None),
    ("TFLN / 薄膜铌酸锂", re.compile(r"\b(?:TFLN|thin[- ]film\s+lithium\s+niobate)\b", re.I), None),
    ("SiO2 / PLC", re.compile(r"\b(?:SiO2|silica|planar\s+lightwave\s+circuit|PLC)\b", re.I), None),
    ("III-V/Si 异质集成", re.compile(r"\b(?:III\s*[-–]\s*V\s*(?:/|on)\s*Si|III-V/Si|heterogeneous\s+integration\s+of\s+III-V)\b", re.I), None),
)


_DEVICE_SIZE_BEFORE = re.compile(
    r"(?:\b(?:channel length|gate length|fin width|lg|wfin)\s*(?:of|=|~|:)?\s*|\bbeyond (?:the )?|\bsub[- ])$", re.I
)
_DEVICE_SIZE_AFTER = re.compile(r"^[ -]*(?:(?:gate|channel)[ -]?length|lg)\b", re.I)
_EXPLICIT_PROCESS = re.compile(r"^[ -]*(?:(?:bulk|digital|analog|rf|standard|low[- ]power)[ -]+)?(?:cmos|bicmos|finfets?|fd-?soi|soi|technology node)\b", re.I)
_OPTICAL_PROCESS_CONTEXT = re.compile(
    r"\b(?:CMOS|BiCMOS|FinFET|FD[- ]?SOI|SiGe|BCD|MOSFET|foundry|technology\s+node)\b", re.I
)
_OPTICAL_NON_NODE_CONTEXT = re.compile(
    r"\b(?:wavelength|spectral|waveguide|thin[- ]film|film|layer|thickness|oxide|cladding|laser|Ti:sapphire)\b", re.I
)


def extract_process(title: str, doc_type: str, pack: str = "ic") -> List[str]:
    if doc_type in NON_TECHNICAL_DOC_TYPES:
        return []
    s = normalize_for_match(title)
    if not s:
        return []
    optical_pack = pack in {"optics_core", "optics_broad"}

    found_nodes: List[int] = []
    seen_nodes = set()

    for m in _NM_TOKEN_RE.finditer(s):
        num_str = m.group(1)
        if "." in num_str:
            continue
        val = int(num_str)
        after = s[m.end(): m.end() + 40]
        before = s[max(0, m.start() - 32): m.start()]
        local = s[max(0, m.start() - 64): min(len(s), m.end() + 64)]
        if optical_pack and (
            not (_OPTICAL_PROCESS_CONTEXT.search(local) or _OPTICAL_PROCESS_CONTEXT.search(s))
            or _OPTICAL_NON_NODE_CONTEXT.search(local)
        ):
            continue
        if _DEVICE_SIZE_BEFORE.search(before) or _DEVICE_SIZE_AFTER.search(after):
            continue
        if val not in _PRIMARY_NM_NODES and not (1 <= val <= 1000 and _EXPLICIT_PROCESS.search(after)):
            continue
        if _NON_NODE_AFTER_RE.search(after):
            continue
        if _OPTICAL_BEFORE_RE.search(before):
            if re.search(r"\d+\s*/\s*$", before) or re.search(r"wavelength|spectral", before, re.I):
                continue
        if val >= 500 and re.search(r"\b(?:optical|wavelength|spectrometer|fluorescence|photodiode|ppg|laser|led|photon)\b", s, re.I):
            continue
        if re.search(r"\b(?:wavelength|displacement|surface\s+roughness|thickness|pitch)\b", s[max(0, m.start() - 30): m.end() + 30], re.I):
            continue
        if val not in seen_nodes:
            seen_nodes.add(val)
            found_nodes.append(val)

    for m in _UM_TOKEN_RE.finditer(s):
        raw_num = m.group(1)
        val = _UM_TO_NM.get(raw_num)
        after = s[m.end(): m.end() + 40]
        local = s[max(0, m.start() - 64): min(len(s), m.end() + 64)]
        if optical_pack and (
            not (_OPTICAL_PROCESS_CONTEXT.search(local) or _OPTICAL_PROCESS_CONTEXT.search(s))
            or _OPTICAL_NON_NODE_CONTEXT.search(local)
        ):
            continue
        if val is None or (val not in _PRIMARY_NM_NODES and not _EXPLICIT_PROCESS.search(after)):
            continue
        if _DEVICE_SIZE_BEFORE.search(s[max(0, m.start() - 32):m.start()]) or _DEVICE_SIZE_AFTER.search(after):
            continue
        if _NON_NODE_AFTER_RE.search(after):
            continue
        if val >= 400:
            local = s[max(0, m.start() - 25): m.end() + 45]
            if re.search(r"\b(?:pixel|pitch|photodiode|trench|diode|cell\s+size|mpixel|megapixel|thickness|width|gap)\b", local, re.I):
                continue
            if not _UM_PROCESS_CTX_RE.search(local):
                continue
        if val not in seen_nodes:
            seen_nodes.add(val)
            found_nodes.append(val)

    out = [f"{n}nm" for n in sorted(found_nodes)]

    has_fdsoi = False
    family_rules = _PROC_FAMILY_RULES + (_OPTICAL_PROC_FAMILY_RULES if optical_pack else ())
    for label, rx, neg_rx in family_rules:
        if label == "SOI" and has_fdsoi:
            if not re.search(r"\b(?:pd-?soi|gan-on-soi|rf-?soi)\b", s, re.I):
                continue
        if rx.search(s):
            if neg_rx is not None and neg_rx.search(s):
                continue
            if label == "CMOS":
                if not re.search(r"\b(?:cmos|rf-?cmos|rfcmos|cryo-?cmos|hv-?cmos)\b", s, re.I):
                    continue
            if label == "FD-SOI":
                has_fdsoi = True
            out.append(label)

    return out


# ---------------------------------------------------------------------------
# Fine-grained IC / RF / Microwave / CAS / VLSI Sub-tags (53 canonical tags)
# ---------------------------------------------------------------------------

def _rx(pattern: str, flags: int = re.I) -> re.Pattern:
    return re.compile(pattern, flags)


SUBTAG_RULES: Sequence[Tuple[str, Sequence[re.Pattern], Optional[re.Pattern]]] = (
    # --- Power Management / Analog / WPT ---
    (
        "WPT / 无线供电",
        (
            _rx(r"\bwireless[- ]+power(?![- ]+amplifier)\b"),
            _rx(r"\b(?:inductively|magnetically)[- ]coupled\b.*\b(?:power[- ](?:receiv\w*|transfer)|rectifiers?)\b"),
            _rx(r"\b(?:wpt|ipt|inductive\s+power(?:\s+(?:transfer|link|delivery|receiver|transmission))?|resonant\s+wireless\s+power|wireless\s+charging|wireless\s+battery\s+charg\w*|inductive\s+(?:charging|telemetry|link\s+power)|capacitive\s+power\s+transfer|acoustic\s+power\s+transfer|ultrasonic\s+power\s+(?:transfer|delivery|receiver|link)|wireless\s+power\s+and\s+data|simultaneous\s+wireless\s+information\s+and\s+power|swipt|qi[- ]compliant|rectennas?)\b"),
            _rx(r"\bremotely[- ]powered\b|\bwirelessly[- ]powered\b|\binductively[- ]powered\b|\bultrasonically[- ]powered\b"),
        ),
        None,
    ),
    (
        "Rectifier / 整流器",
        (
            _rx(r"\b(?:rectifiers?|rectifying|rectification|rectennas?|ac[\-/]dc\s+(?:converters?|power)|ac-to-dc|sshi|sshc|s-?sshi|p-?sshi|sece|bias-?flip|flipping-?capacitor\s+rectifier|regulating\s+rectifier|active\s+rectifier|synchronous\s+rectifier|reconfigurable\s+resonant\s+regulating|r3\s+rectifier|voltage\s+doubler\s+rectifier)\b"),
        ),
        None,
    ),
    (
        "SIMO / 多路输出",
        (
            _rx(r"\b(?:simo|sido|sibo|sidido|mimo\s+(?:dc-?dc|buck|boost|converter)|single-?inductor\s+(?:multiple|multi|dual|triple|quad|bipolar|two|three|four|five|\d+)[- ]?(?:output|rail|channel|input)|(?:dual|triple|quad|multi|bipolar)[- ]?(?:(?:dual|triple|quad|multi)[- ]?)?output\s+(?:dc-?dc|buck|boost|converter|regulator|regulating\s+rectifier|rectifier|sc|switched-?capacitor|power)|bipolar-?output\s+(?:isolated\s+)?(?:dc-?dc|converter|regulator|gate\s+driver\s+power))\b"),
        ),
        _rx(r"\b(?:wireless\s+mimo|simo\s+wireless|simo\s+receiver|simo\s+radar|massive\s+mimo|simo\s+ofdm)\b"),
    ),
    (
        "Buck / Boost / DC-DC",
        (
            _rx(r"\b(?:buck|boost|buck[\-\s]?boost|flyback|sepic|cuk|llc|forward\s+converter|step-?down|step-?up|dc[\-/]dc|dc-to-dc|fivr|ivr|integrated\s+voltage\s+regulator|switching\s+(?:voltage\s+)?(?:regulator|converter)|pwm\s+(?:dc-?dc|converter|regulator)|pfm\s+(?:dc-?dc|converter|regulator)|hysteretic\s+(?:buck|boost|converter|regulator)|48\s*v-?to-|12\s*v-?to-|24\s*v-?to-|inductive\s+(?:dc-?dc|converter)|envelope[- ]tracking\s+(?:supply|modulator|converter)|supply\s+modulator|battery\s+charger|power\s+factor\s+correction|\bpfc\b)\b"),
        ),
        _rx(r"\b(?:gain[- ]boost(?:ed|ing)?|bandwidth[- ]boost(?:ed|ing)?|gm[- ]boost(?:ed|ing)?|swing[- ]boost(?:ed|ing)?|speed[- ]boost(?:ed|ing)?|snr[- ]boost(?:ed|ing)?|q[- ]boost(?:ed|ing)?|charge[- ]boost(?:ed|ing)?|floating[- ]diffusion\s+boost|wordline\s+boost|bitline\s+boost|write[- ]assist\s+boost|negative\s+bitline\s+boost|clk[- ]boost|clock[- ]boost|boosted\s+(?:sampling|switch|driver|gate|wordline|supply\s+for\s+sram))\b"),
    ),
    (
        "SC / 混合转换器",
        (
            _rx(r"\b(?:switched[\-\s]?capacitor\s+(?:dc[\-/]dc|dc-to-dc|power|voltage\s+)?(?:converters?|regulators?|chargers?|inverters?|doublers?|battery\s+management)|sc\s+(?:dc[\-/]dc|power\s+)?(?:converters?|regulators?)|scvr|hybrid\s+(?:buck|boost|buck-?boost|dc[\-/]dc|step-?down|step-?up|switched-?capacitor|inductive-?capacitive|power)\s+(?:converters?|regulators?|chargers?|combo|topolog\w*|buck|boost|battery\s+management)|hybrid\s+resonant\s+(?:dc[\-/]dc\s+)?(?:converters?|regulators?|chargers?|rectifiers?|inverters?)|flying[\-\s]?capacitor|dickson|fibonacci\s+(?:converter|switched|sc|charge)|series-?parallel\s+(?:sc|switched-?capacitor|converter)|ladder\s+(?:sc|switched-?capacitor|hybrid)?\s*converters?|multi-?level\s+(?:buck|boost|dc[\-/]dc|hybrid|converter|inverter)|charge\s+pumps?|voltage\s+(?:doublers?|triplers?|multipliers?))\b"),
        ),
        _rx(r"\b(?:pll\s+charge\s+pump|charge-?pump\s+pll|cp-?pll|switched-?capacitor\s+(?:filter|pa|power\s+amplifier|adc|dac|integrator|dsm|modulator|amplifier))\b"),
    ),
    (
        "LDO",
        (
            _rx(r"\b(?:ldos?|d-?ldos?|dldos?|a-?ldos?|h-?ldos?|cap-?less\s+ldo|output-?capacitor-?less\s+ldo|low[\-\s]?drop[\-\s]?out(?:\s+(?:linear\s+)?(?:regulators?|voltage\s+regulators?))?|digital\s+ldos?|analog\s+ldos?|linear\s+voltage\s+regulators?)\b"),
        ),
        None,
    ),
    (
        "能量采集 / EH",
        (
            _rx(r"\b(?:energy[\-\s]+harvest(?:er|ers|ing)|power[\-\s]+harvest(?:er|ers|ing)|energy[\-\s]+scaveng(?:er|ers|ing)|rf\s+energy\s+harvest\w*|solar\s+(?:energy\s+)?harvest\w*|photovoltaic\s+(?:energy\s+)?(?:harvest\w*|cell\s+interface|interface|converter|mppt)|pv\s+(?:harvest\w*|mppt)|thermoelectric\s+(?:energy\s+)?(?:harvest\w*|generator|teg)|teg\s+(?:harvest\w*|interface|converter)|piezoelectric\s+(?:energy\s+)?harvest\w*|triboelectric\s+(?:energy\s+)?harvest\w*|teng\b|vibration\s+energy\s+harvest\w*|microbial\s+fuel\s+cell|mppt|maximum\s+power\s+point\s+tracking|self-?powered|batteryless|battery-?less|battery-?free)\b"),
        ),
        None,
    ),
    (
        "电力电子 / 逆变器 / 电机",
        (
            _rx(r"\b(?:grid-?connected\s+(?:inverters?|converters?)|three-?phase\s+(?:inverters?|converters?|rectifiers?|pfc)|power\s+inverters?|photovoltaic\s+inverters?|microgrids?|motor\s+drives?|pmsm\b|bldc\b|dc[\-/]ac\s+(?:inverters?|converters?)|modular\s+multilevel\s+converters?|mmc\b|dual\s+active\s+bridge)\b"),
        ),
        None,
    ),
    (
        "基准源 / Bandgap",
        (
            _rx(r"\b(?:bandgap(?:\s+voltage)?(?:\s+references?)?|bgrs?|voltage\s+references?|current\s+references?|vref\b|sub-?bandgap|(?:ptat|ctat)\s+(?:voltage|current)?\s*(?:references?|generators?|sources?)|curvature[- ]compensated\s+(?:bandgap|reference)|temperature-?compensated\s+(?:voltage|current)\s+references?|brokaw|resistor-?less\s+(?:voltage|current|bandgap)\s+references?)\b"),
        ),
        None,
    ),
    (
        "比较器",
        (
            _rx(r"\b(?:comparators?|strongarm(?:\s+latch)?|double-?tail\s+(?:latch|comparator)|dynamic\s+latch\s+comparator|zero-?crossing\s+(?:detector|comparator)|zcd\b|reverse-?current\s+(?:detector|comparator))\b"),
        ),
        None,
    ),
    (
        "运放 / 缓冲器",
        (
            _rx(r"\b(?:op-?amps?|opamps?|operational\s+amplifiers?|otas?|operational\s+transconductance\s+amplifiers?|instrumentation\s+amplifiers?|in-?amps?|ias?\s+with\s+chopper|chopper(?:-stabilized)?\s+(?:amplifiers?|op-?amps?|otas?|instrumentation)|auto-?zero(?:ing)?\s+(?:amplifiers?|op-?amps?)|ring\s+amplifiers?|ringamps?|current-?sense\s+amplifiers?|programmable-?gain\s+amplifiers?|pgas?|variable-?gain\s+amplifiers?|unity-?gain\s+buffers?|reference\s+buffers?|input\s+buffers?|analog\s+buffers?|rail-?to-?rail\s+(?:op-?amps?|amplifiers?|buffers?)|class-?ab\s+(?:op-?amps?|otas?|buffers?|amplifiers?)|miller[- ]compensated|current\s+conveyors?|ccii\b)\b"),
        ),
        None,
    ),
    (
        "非线性 / 混沌 / 忆阻电路",
        (
            _rx(r"\b(?:chaotic\s+(?:circuits?|oscillators?|systems?|attractors?|maps?|generators?)|hyperchaotic|chua'?s?\s+circuit|scroll\s+attractors?|memristive\s+(?:circuits?|oscillators?|systems?|chaotic|neural|networks?)|memristors?\s+(?:emulator|circuit|oscillator|bridge)|fractional-?order\s+(?:circuits?|oscillators?|capacitors?|inductors?|filters?|systems?)|bifurcation)\b"),
        ),
        None,
    ),
    # --- Data Converters ---
    (
        "SAR ADC",
        (
            _rx(r"\b(?:sar[\-\s]+(?:adcs?|a/d|converters?|quantizers?)|(?:ns|ci|noise-?shaping|pipelined|pipeline|time-?interleaved|ti|async\w*|asynchronous|zoom|hybrid|two-?step|subranging|vco-?assisted|oversampling|incremental|differential|single-?ended|split|redundant|charge-?redistribution|dynamic|reconfigurable)[\-\s]+sar\b|successive[\-\s]+approximation(?:\s+register)?\s+(?:adcs?|a/d|converters?)|sar-?assisted\s+(?:ct\s+|dt\s+)?(?:adc|a/d|delta-?sigma|sigma-?delta|dsm|sdm|modulator|converter|quantizer|pipeline|subranging|digital\s+noise)|sar-?adc|c-?dac\s+for\s+sar)\b"),
        ),
        _rx(r"\b(?:synthetic\s+aperture\s+radar|specific\s+absorption\s+rate)\b"),
    ),
    (
        "Delta-Sigma / DSM",
        (
            _rx(r"\b(?:delta[\-\s]?sigma|sigma[\-\s]?delta|ct-?dsm|dt-?dsm|ct-?sdm|dt-?sdm|dsms?|sdms?|ct-?ds|dt-?ds|incremental\s+(?:adcs?|modulators?|converters?)|zoom\s+adcs?|mash\s+(?:adcs?|modulators?|dsm|sdm|delta-?sigma|sigma-?delta)|oversampling\s+(?:adcs?|modulators?|converters?|dacs?)|noise[\-\s]?shaping\s+(?:adcs?|sar|quantizers?|modulators?|tdcs?)|continuous-?time\s+(?:bandpass\s+|low-?pass\s+|quadrature\s+)?(?:modulators?|adcs?)|sturdy\s+mash)\b"),
        ),
        None,
    ),
    (
        "Pipeline / TI-ADC",
        (
            _rx(r"\b(?:pipelined?[\-\s]+(?:sar\s+)?(?:adcs?|a/d|converters?)|pipelined-?sar|pipeline-?sar|time[\-\s]?interleaved\s+(?:sar\s+|pipelined?\s+|flash\s+|subranging\s+|folding\s+|vco-?based\s+|hybrid\s+)?(?:adcs?|a/d|converters?)|ti[\-\s]?adcs?|ti-?sar|folding[\-\s]+(?:and[\-\s]+interpolating\s+)?(?:adcs?|a/d)|flash\s+(?:adcs?|a/d)|subranging\s+(?:adcs?|a/d)|two-?step\s+(?:adcs?|a/d)|cyclic\s+(?:adcs?|a/d)|algorithmic\s+(?:adcs?|a/d)|mdac)\b"),
        ),
        None,
    ),
    (
        "DAC",
        (
            _rx(r"\b(?:dacs?|d/a\s+converters?|digital[\-\s]+to[\-\s]+analog(?:\s+converters?)?|current[\-\s]?steering\s+(?:dac|d/a)|rf[\-\s]?dacs?|idacs?|rdacs?|cdacs?|mdacs?|audio\s+dacs?|r-2r\s+(?:dac|ladder))\b"),
        ),
        None,
    ),
    # --- Clocking / PLL / VCO ---
    (
        "PLL / 频率合成",
        (
            _rx(r"\b(?:plls?|adplls?|dplls?|mdlls?|ssplls?|bbplls?|splls?|ilplls?|ro-?plls?|lc-?plls?|cp-?plls?|dlls?|flls?|phase[\-\s]+locked[\-\s]?loops?|delay[\-\s]+locked[\-\s]?loops?|frequency[\-\s]+locked[\-\s]?loops?|frequency\s+synthesizers?|frequency\s+synthesis|fractional-?n|integer-?n|sub-?sampling\s+pll|bang-?bang\s+pll|clock\s+multipliers?|clock\s+generators?|spread-?spectrum\s+clock|sscg|direct\s+digital\s+(?:frequency\s+)?synthesizers?|ddfs\b|dds\b|lo\s+generators?|injection-?locked\s+clock\s+multiplier|ilcm)\b"),
        ),
        None,
    ),
    (
        "VCO / 振荡器",
        (
            _rx(r"\b(?:vcos?|dcos?|ncos?|qvcos?|rtwos?|dros?|oscillators?|crystal\s+oscillators?|xo\b|tcxo|vcxo|mems\s+oscillators?|lc-?vco|ring-?vco|ring\s+oscillators?|relaxation\s+oscillators?|harmonic\s+oscillators?|colpitts|class-[cf]\s+(?:vco|oscillator)|vco-?based|rc\s+timers?|wake-?up\s+timers?|injection-?locked\s+(?:oscillator|ring|frequency\s+(?:divider|multiplier)))\b"),
        ),
        None,
    ),
    # --- Wireline / High-Speed IO / Optical ---
    (
        "SerDes / 高速链路",
        (
            _rx(r"\b(?:serdes|wireline|backplane|serial[\-\s]+links?|high[\-\s]?speed\s+(?:i/?o|links?|serial|transceivers?|receivers?|transmitters?|interconnects?)|cdrs?|clock[\-\s]+and[\-\s]+data[\-\s]+recovery|clock-?data\s+recovery|serializers?|deserializers?|die-?to-?die|d2d|ucie|chip-?to-?chip|pcie|pci\s+express|ethernet|10gbase|100gbe|200gbe|400gbe|800gbe|usb\s*[234]|hdmi|displayport|sata|mipi|lvds|sonet|sdh|ddr[2345]?\s+(?:phy|interface|i/?o|rx|tx|transceiver|receiver)|lpddr[3456]?x?\s+(?:phy|interface|i/?o)|gddr[34567]?x?\s+(?:phy|interface|i/?o)|hbm\d?[e]?\s+(?:phy|interface|i/?o|dq)|xgs-?pon|gpon|prbs|baud-?rate)\b"),
        ),
        None,
    ),
    (
        "PAM4 / 均衡",
        (
            _rx(r"\b(?:pam[\-\s]?[34678]|4-?pam|8-?pam|nrz|duobinary|discrete\s+multitone|dmt\s+(?:wireline|transceiver|receiver|transmitter|link)|ffe\b|dfe\b|ctle\b|mlse\b|feed[\-\s]?forward\s+equaliz\w*|decision[\-\s]?feedback\s+equaliz\w*|continuous[\-\s]?time\s+linear\s+equaliz\w*|linear\s+equaliz\w*|adaptive\s+equaliz\w*|equalizers?|equalization|pre-?emphasis|de-?emphasis)\b"),
        ),
        None,
    ),
    (
        "光互连 / Photonics",
        (
            _rx(r"\b(?:optical\s+(?:receivers?|transmitters?|transceivers?|links?|interconnects?|engines?|routers?|networks?|modulators?|communication|coherent|front-?ends?|transponders?|fiber|wireless)|silicon\s+photonics|siph\b|photonic(?:s)?(?:\s+(?:interposers?|links?|transceivers?|routers?|switches?|i/?o|ics?|integrated|dac|adc|computing|processors?|accelerator))?|co-?packaged\s+optics|cpo\b|electro-?optical|opto-?electronic\w*|fiber-?optic\w*|vcsel\w*|mach-?zehnder|mzm\b|microring\s+modulator|mrm\b|ring-?resonator|tfln|laser\s+drivers?|photoreceivers?|lightwave|wdm\b|dwdm\b|pam-?4\s+optical|coherent\s+optical|epon\b|gpon\b|xgs-?pon\b|burst-?mode\s+tia)\b"),
            _rx(r"\b(?:transimpedance\s+amplifiers?|tias?)\b"),
        ),
        None,
    ),
    (
        "微波光子 / MWP",
        (
            _rx(r"\b(?:microwave\s+photonic\w*|mwp\b|optoelectronic\s+oscillator|oeo\b|photonic\s+(?:radar|beamform\w*|filter|mixer|down-?conver\w*|up-?conver\w*|phase\s+shifter|delay\s+line|rf)|radio-?over-?fiber|rof\b)\b"),
        ),
        None,
    ),
    # --- RF / mmWave / THz / Microwave Passives / Antennas ---
    (
        "PA 功放",
        (
            _rx(r"\b(?:power\s+amplifiers?|rf\s+pas?|mm-?wave\s+pas?|cmos\s+pas?|sige\s+pas?|gan\s+pas?|gaas\s+pas?|inp\s+pas?|digital\s+pas?|dpas?|scpas?|sfcpas?|switched[\-\s]?capacitor\s+pas?|doherty(?:\s+pa|\s+power|\s+transmitter|\s+amplifier)?|outphasing|chireix|class-?(?:e|f|f-1|j|e/f|ab|d-1|g|h)\s+(?:rf\s+|mm-?wave\s+|cmos\s+|gan\s+|gaas\s+|sige\s+|doherty\s+|polar\s+|digital\s+|switching\s+|linear\s+|broadband\s+|wideband\s+)?(?:pas?|power\s+amplifiers?)|load-?modulated\s+(?:pa|power\s+amplifier|balanced)|lmba\b|envelope[- ]tracking\s+(?:pa|power\s+amplifier)|dpd\b|digital\s+pre-?distortion|watt-?class\s+pa)\b"),
            _rx(r"\bPAs?\b(?=\s+(?:in|for|with|using|at|delivering|achieving|,|$))", 0),
        ),
        _rx(r"\b(?:photoacoustic|audio\s+power\s+amplifier|speaker|headphone|class-?d\s+audio)\b"),
    ),
    (
        "LNA",
        (
            _rx(r"\b(?:lnas?|lnvas?|lntas?|low[\-\s]?noise\s+(?:transconductance\s+)?amplifiers?|noise[\-\s]?cancel(?:l)?ing\s+(?:lna|receiver|front-?end))\b"),
        ),
        _rx(r"\b(?:neural|biopotential|bio-?potential|ecg|eeg|emg)\s+low-?noise\s+amplifier\b"),
    ),
    (
        "混频器 / 收发机",
        (
            _rx(r"\b(?:mixers?|mixer[\-\s]?first|down[\-\s]?converters?|up[\-\s]?converters?|n[\-\s]?path\s+(?:filter|receiver|mixer|front-?end)|rf\s+(?:transceivers?|receivers?|transmitters?|front[\-\s]?ends?|ics?)|rfics?|mmics?|wireless\s+(?:transceivers?|receivers?|transmitters?)|direct[\-\s]?conversion\s+(?:receivers?|transceivers?|transmitters?)|superheterodyne|low[\-\s]?if\s+(?:receivers?|transceivers?)|zero[\-\s]?if|polar\s+(?:transmitters?|modulators?)|cartesian\s+(?:transmitters?|modulators?)|full[\-\s]?duplex\s+(?:transceivers?|receivers?|radios?|front-?ends?)|self[\-\s]?interference\s+cancellation|wake[\-\s]?up\s+(?:receivers?|radios?)|wurx\b|super[\-\s]?regenerative|backscatter(?:ing)?|software[\-\s]?defined\s+radios?|saw[\-\s]?less|t/r\s+switch(?:es)?)\b"),
        ),
        None,
    ),
    (
        "天线 / 阵列天线",
        (
            _rx(r"\b(?:antennas?|patch\s+antennas?|slot\s+antennas?|dipole\s+antennas?|monopole\s+antennas?|horn\s+antennas?|leaky-?wave\s+antennas?|mimo\s+antennas?|on-?chip\s+antennas?|antenna-?in-?package|reflectarrays?|transmitarrays?|lens\s+antennas?|filtering\s+antennas?|filtennas?|radiator\s+arrays?)\b"),
        ),
        None,
    ),
    (
        "波导 / SIW / 传输线",
        (
            _rx(r"\b(?:waveguides?|substrate\s+integrated\s+waveguides?|siw\b|hmsiw\b|ridge\s+gap\s+waveguides?|microstrips?|coplanar\s+waveguides?|cpw\b|striplines?|transmission\s+lines?|spoof\s+surface\s+plasmon|sspp\b|slow-?wave\s+(?:structures?|transmission|waveguides?))\b"),
        ),
        None,
    ),
    (
        "微波滤波器 / 双工器",
        (
            _rx(r"\b(?:(?:band-?pass|low-?pass|band-?stop|high-?pass|dual-?band|tri-?band|multi-?band|wideband|waveguide|cavity|microstrip|coaxial|dielectric|siw|planar|saw|baw|fbar|combline|interdigital|hairpin|coupled-?line|absorptive|reflectionless|tunable|reconfigurable|balanced|differential|microwave|rf)\s+filters?|diplexers?|triplexers?|quadruplexers?|multiplexers?)\b"),
        ),
        _rx(r"\b(?:analog\s+multiplexer|mux\b|time-?division\s+multiplexer|optical\s+multiplexer|kalman|fir\s+filter|iir\s+filter)\b"),
    ),
    (
        "耦合器 / 功分器 / 巴伦",
        (
            _rx(r"\b(?:directional\s+couplers?|hybrid\s+couplers?|branch-?line\s+couplers?|rat-?race\s+couplers?|lange\s+couplers?|couplers?|power\s+dividers?|power\s+combiners?|wilkinson\b|gysel\b|magic-?t\b|baluns?|circulators?|isolators?|duplexers?)\b"),
        ),
        _rx(r"\b(?:optical\s+coupler|grating\s+coupler|digital\s+isolator|galvanic\s+isolator)\b"),
    ),
    (
        "超材料 / 超表面 / RIS",
        (
            _rx(r"\b(?:metamaterials?|metasurfaces?|reconfigurable\s+intelligent\s+surfaces?|ris\b(?=\s+(?:for|with|in|using|assisted|based))|frequency\s+selective\s+surfaces?|fss\b|electromagnetic\s+bandgap|ebg\b|artificial\s+magnetic\s+conductors?|amc\b|metamaterial\s+absorbers?|microwave\s+absorbers?|polarization\s+converters?|radomes?|floquet)\b"),
        ),
        None,
    ),
    (
        "电磁仿真 / 测量 / VNA",
        (
            _rx(r"\b(?:electromagnetic\s+(?:modeling|simulation|analysis|scattering|solver|compatibility)|fdtd\b|method\s+of\s+moments|vector\s+network\s+analyzers?|vna\b|s-?parameters?|scattering\s+parameters?|on-?wafer\s+(?:probing|calibration|measurement)|de-?embedding|load-?pull|source-?pull|permittivity\s+(?:measurement|extraction|characterization)|complex\s+permittivity|dielectric\s+(?:characterization|measurement|spectroscopy)|near-?field\s+(?:scanning|measurement)|radar\s+cross\s+section|rcs\b)\b"),
        ),
        None,
    ),
    (
        "毫米波 / mmWave",
        (
            _rx(r"\b(?:mm[\-\s]?wave|millimeter[\-\s]?wave|millimetre[\-\s]?wave|ka[\-\s]?band|q[\-\s]?band|v[\-\s]?band|e[\-\s]?band|w[\-\s]?band|60[\-\s]?ghz|28[\-\s]?ghz|39[\-\s]?ghz|77[\-\s]?ghz|79[\-\s]?ghz|94[\-\s]?ghz|24[\-\s]?ghz)\b"),
            _rx(r"(?<![0-9.])(?:2[4-9]|[3-9]\d|10\d)(?:\.\d+)?\s*-?\s*ghz\b"),
        ),
        None,
    ),
    (
        "太赫兹 / Sub-THz",
        (
            _rx(r"\b(?:sub[\-\s]?thz|thz|terahertz|d[\-\s]?band|g[\-\s]?band|j[\-\s]?band|h[\-\s]?band)\b"),
            _rx(r"(?<![0-9.])(?:1[1-9]\d|[2-9]\d\d)(?:\.\d+)?\s*-?\s*ghz\b"),
        ),
        _rx(r"\bthz/s\b"),
    ),
    (
        "相控阵 / 波束成形",
        (
            _rx(r"\b(?:phased[\-\s]?arrays?|beam[\-\s]?form(?:er|ers|ing)|beam[\-\s]?steer(?:ing|able)|phase[\-\s]?shifters?|true[\-\s]?time[\-\s]?delay|ttd\b|butler\s+matrix|rotman\s+lens|mimo\s+(?:array|beamform|transceiver|receiver|transmitter|phased)|massive\s+mimo|spatial\s+notch|angle-?of-?arrival|aoa\b|active\s+antenna\s+arrays?)\b"),
        ),
        None,
    ),
    (
        "雷达 / FMCW",
        (
            _rx(r"\b(?:radars?|fmcw|pmcw|chirp\s+(?:synthesizer|generator|pll|radar|modulator)|automotive\s+radar|mimo\s+radar|doppler\s+radar|uwb\s+radar|impulse[- ]radio\s+radar|sar\s+imaging|synthetic\s+aperture\s+radar)\b"),
        ),
        None,
    ),
    (
        "Wi-Fi / BLE / UWB / 5G",
        (
            _rx(r"\b(?:wi[\-\s]?fi|wlans?|802\.11\w*|ble\b|bluetooth|uwb\b|ultra[\-\s]?wideband|5g\b|6g\b|nr\s+fr[12]|fr[12]\b|lte(?:-?a|-?m)?\b|nb[\-\s]?iot|zigbee|802\.15\.4\w*|lora(?:wan)?\b|gsm\b|gprs\b|wcdma\b|cdma\b|umts\b|3gpp|cellular\s+(?:transceiver|receiver|transmitter|pa|rf|iot|handset)|satcom|satellite\s+comm\w*|gnss\b|gps\b|nfc\b|rfid\b|dect\b)\b"),
            _rx(r"\b(?:gsm|gprs|wcdma)/edge\b|\bedge/(?:gsm|gprs|wcdma)\b"),
        ),
        None,
    ),
    # --- Memory & Computing / CAS / DSP ---
    (
        "SRAM",
        (
            _rx(r"\b(?:srams?|[468]t[\-\s]+(?:sram|bitcell|memory)|10t[\-\s]+(?:sram|bitcell)|12t[\-\s]+(?:sram|bitcell)|static\s+ram|static\s+random[\-\s]access\s+memory|register\s+files?|tcam|content[\-\s]addressable\s+memor(?:y|ies)|sram[\-\s]based|e-?sram|cache\s+(?:macro|array|sram))\b"),
        ),
        None,
    ),
    (
        "DRAM / HBM",
        (
            _rx(r"\b(?:drams?|sdrams?|edrams?|ddr[12345]\b|lpddr[123456]?x?\b|gddr[234567]?x?\b|hbm\d?[e]?\b|high[\-\s]?bandwidth\s+memory|1t1c\s+dram|2t0c|gain[\-\s]?cell\s+(?:edram|embedded\s+dram|memory)|3d[\-\s]?stacked\s+dram|mobile\s+dram|graphics\s+dram|rambus\s+dram|rdram|ddr\s+(?:phy|memory|controller|receiver|transmitter|interface|dll|i/?o))\b"),
        ),
        _rx(r"\bhbm\s+esd\b|\bhuman[\-\s]body[\-\s]model\b"),
    ),
    (
        "NVM / RRAM / MRAM / Flash",
        (
            _rx(r"\b(?:nvms?|non[\-\s]?volatile\s+memor(?:y|ies)|rrams?|rerams?|resistive\s+ram|mrams?|stt[\-\s]?mrams?|sot[\-\s]?mrams?|magnetoresistive\s+ram|pcms?\s+(?:memory|macro|array|chip)|pcrams?|prams?|phase[\-\s]?change\s+(?:memory|ram)|frams?|ferams?|ferroelectric\s+(?:ram|memory|fet|tunnel)|fefets?|nand\s+flash|nor\s+flash|3-?d\s+nand|v-?nand|vnand|tlc\s+nand|qlc\s+nand|mlc\s+(?:nand|flash)|flash\s+memor(?:y|ies)|eeproms?|eproms?|otp[\-\s]?(?:rom|memory|macro)|mtp\s+(?:memory|nvm)|efuses?|anti-?fuse|memrist\w*|spin-?transfer\s+torque|mtj\b|solid-?state\s+drives?|ssds?|selector\s+only\s+memory|ovonic\s+threshold)\b"),
        ),
        None,
    ),
    (
        "存内计算 / CIM",
        (
            _rx(r"\b(?:compute[\-\s]?in[\-\s]?memory|computing[\-\s]?in[\-\s]?memory|in[\-\s]?memory\s+comput\w*|computation[\-\s]?in[\-\s]?memory|processing[\-\s]?in[\-\s]?memory|in[\-\s]?memory\s+(?:mac|processing|accelerator|inference|training|matrix|dot-?product|multiply|search|logic|processor|engine|nn|ai)|near[\-\s]?memory\s+comput\w*|cim\b|acim\b|dcim\b|hcim\b|pim\b|imc\b|cimc\b|analog[\-\s]cim|digital[\-\s]cim|sram[\-\s]cim|rram[\-\s]cim|reram[\-\s]cim|mram[\-\s]cim|dram[\-\s]pim|hbm[\-\s]pim)\b"),
        ),
        _rx(r"\b(?:passive\s+intermodulation|pim\s+cancellation)\b"),
    ),
    (
        "AI / 神经网络加速",
        (
            _rx(r"\b(?:neural\s+(?:networks?|processing\s+units?|processors?|accelerators?|engines?|inference|training)|deep\s+(?:learning|neural)|machine\s+learning|npus?|tpus?|cnns?\b|dnns?\b|gnns?\b|rnns?\b|snns?\b|bnn\b|spiking\s+neural|transformers?\s+(?:accelerator|processor|inference|engine|decoder|learning)|llm(?:s)?\b|large\s+language\s+model|diffusion\s+(?:model\s+)?(?:accelerator|processor)|generative\s+ai|ai\s+(?:accelerator|processor|chip|engine|inference|training|edge|compute|core|soc|workloads?|applications?|supercycle)|neuromorphic|systolic\s+array|tensor\s+(?:core|processor|accelerator)|mac\s+array|gaussian\s+splatting|nerf\b|point-?cloud|vision\s+transformer|vit\b|attention\s+accelerator|keyword[\-\s]spotting|speech\s+recognition|object\s+detection|gan\s+accelerator|reinforcement\s+learning|hyperdimensional\s+computing|ising\s+(?:machine|chip|solver|processor)|annealing\s+processor|in-?sensor\s+computing|in-?pixel\s+computing|reservoir\s+computing|tinyml)\b"),
            _rx(r"\bAI[- ](?:enabled|assisted|driven|based|optimized|accelerator|processor|inference)\b", 0),
        ),
        None,
    ),
    (
        "CPU / RISC-V / DSP",
        (
            _rx(r"\b(?:cpus?|microprocessors?|multiprocessors?|risc[\-\s]?v|risc\b|x86\b|arm\s+(?:core|processor|cpu|cortex)|cortex-?[amrx]\d+|superscalar|out-?of-?order|vliw\b|simd\b|dsps?|digital\s+signal\s+processors?|microcontrollers?|mcus?|gpus?|graphics\s+processors?|dpus?|fpgas?|cgras?|coarse-?grained\s+reconfigurable|multi-?core\s+(?:processor|cpu|soc|dsp)|many-?core|\d+-core\s+(?:processor|cpu|soc|risc|server|x86|arm|dsp|accelerator)|network[\-\s]on[\-\s]chips?|nocs?|server\s+processors?|mobile\s+(?:processors?|socs?)|baseband\s+processors?|video\s+(?:decoders?|encoders?|codecs?|processors?)|hevc|vvc\b|h\.?26[456]|av1\b|ldpc\s+decod\w*|polar\s+(?:code\s+)?decod\w*|viterbi|turbo\s+decod\w*|fft\s+processor)\b"),
        ),
        None,
    ),
    (
        "数字滤波 / 算术 / 编码",
        (
            _rx(r"\b(?:fir\s+filters?|iir\s+filters?|adaptive\s+filters?|filter\s+banks?|cordic\b|approximate\s+(?:adders?|multipliers?|computing|circuits?)|residue\s+number\s+system|rns\b|stochastic\s+computing|posit\s+arithmetic|floating-?point\s+(?:units?|multipliers?|adders?)|booth\s+multiplier|carry-?save|montgomery\s+multiplier|compressed\s+sensing|compressive\s+sensing|graph\s+signal\s+processing)\b"),
        ),
        None,
    ),
    (
        "控制系统 / 复杂网络",
        (
            _rx(r"\b(?:multi-?agent\s+systems?|consensus\s+(?:of|for|control|tracking)|complex\s+networks?|event-?triggered\s+control|sliding-?mode\s+control|sampled-?data\s+control|state\s+estimation|kalman\s+filter(?:ing|s)?|boolean\s+networks?|synchronization\s+of\s+(?:complex|coupled|neural|delayed))\b"),
        ),
        None,
    ),
    (
        "安全 / 加密 / PUF",
        (
            _rx(r"\b(?:pufs?|physically\s+unclonable\s+function|trngs?|true\s+random\s+number|prng\b|qrng\b|random\s+number\s+generators?|aes\b|aes-?(?:128|192|256)|rsa\b|sha-?(?:2|3|256|512)|keccak|post[\-\s]?quantum\s+crypto\w*|pqc\b|kyber|dilithium|lattice-?based\s+crypto\w*|homomorphic\s+encryption|fhe\b|elliptic[\-\s]curve\s+crypto\w*|crypto(?:graphic|graphy|processor)\w*|side[\-\s]?channel\s+(?:attack|countermeasure|resistant|resilient|security|leakage|protection)|dpa[\-\s]?resistant|sca[\-\s]?resistant|em[\-\s]?sca|fault[\-\s]?injection|hardware\s+security|root[\-\s]of[\-\s]trust|secure\s+(?:element|enclave|boot|processor|soc)|encryption|decryption|zero[\-\s]knowledge\s+proof|zkp\b|authentication\s+ic)\b"),
        ),
        _rx(r"\b(?:ecc\s+(?:memory|dram|sram|nand|flash|error)|error[\-\s]correcting\s+code)\b"),
    ),
    # --- Imaging / Sensors / Bio ---
    (
        "图像传感器 / CIS",
        (
            _rx(r"\b(?:cmos\s+image\s+sensors?|image\s+sensors?|cis\b|imagers?|ccd\s+(?:image|sensor|imager)|active[\-\s]?pixel\s+sensors?|aps\s+imager|digital[\-\s]?pixel\s+sensors?|global[\-\s]?shutter|rolling[\-\s]?shutter|event[\-\s]?based\s+vision|dynamic\s+vision\s+sensors?|dvs\s+(?:sensor|pixel|camera|imager|array|vision)|vision\s+(?:sensors?|chips?)|backside[\-\s]?illuminated|bsi\s+(?:cmos|image|pixel)|correlated\s+double\s+sampling|x-?ray\s+(?:imager|image\s+sensor|detector)|infrared\s+(?:imager|image\s+sensor|bolometer|fpa)|bolometer|thermal\s+imager|hyperspectral|fluorescence\s+(?:imager|imaging|lifetime)|megapixel|mpixel|fingerprint\s+(?:sensor|imager)|camera\s+(?:soc|chip|sensor|module))\b"),
        ),
        _rx(r"\b(?:sar\s+imaging|radar\s+imaging|ultrasound\s+imaging|magnetic\s+resonance\s+imaging|impedance\s+tomography)\b"),
    ),
    (
        "SPAD / ToF / LiDAR",
        (
            _rx(r"\b(?:spads?|single[\-\s]?photon\s+avalanche|single[\-\s]?photon\s+(?:imager|sensor|detector|camera|counting|receiver|lidar)|lidar|ladar|time[\-\s]?of[\-\s]?flight|d-?tof\b|i-?tof\b|dtof\b|itof\b|tof\s+(?:sensor|imager|image\s+sensor|camera|ranging|rangefinder|pixel|array|receiver|depth|lidar|3d|3-d|system)|flash\s+lidar|fmcw\s+lidar|3d\s+(?:depth|ranging|range)\s+(?:sensor|imager|camera)|range\s+(?:imager|camera|image\s+sensor)|apd\s+(?:array|receiver|lidar)|avalanche\s+photodiode|sipm\b|flim\b|tcspc\b)\b"),
        ),
        None,
    ),
    (
        "生物医疗 / 神经接口",
        (
            _rx(r"\b(?:neural\s+(?:recording|interface|probes?|implants?|stimulat\w*|decoding|sensing|amplifier|front-?end|telemetry|readout|dust|pixel)|neuro[\-\s]?stimulat\w*|neuro[\-\s]?modulat\w*|neuromodulat\w*|optogenetic\w*|biomedical|bio[\-\s]?medical|bio[\-\s]?potential|biopotential|bio[\-\s]?impedance|bioimpedance|biosensors?|bio[\-\s]?sensors?|biosignal\w*|bio[\-\s]?chips?|immunosensors?|ecg\b|eeg\b|emg\b|exg\b|eog\b|ecog\b|lfp\b|ppg\b|spo2\b|photoplethysmograph\w*|plethysmogram\w*|vital[\-\s]?sign|cardiac|pacemakers?|defibrillators?|cochlear|retinal\s+prosthes\w*|hearing[\-\s]?aids?|brain[\-\s]?(?:machine|computer)|bci\b|bmi\b|closed-?loop\s+(?:neural|brain|stimulation|seizure|dbs)|deep[\-\s]brain|epilep\w*|seizure|implantable|ingestible|wearable\s+(?:health|medical|sensor|monitor|bio|ecg|eeg|ppg|patch)|ultrasound\s+(?:imaging|transceiver|receiver|tx|rx|probe|scanner|beamform\w*|implant|medical)|cmut\b|pmut\b|dna\s+(?:sequenc\w*|sens\w*|detect\w*|array)|glucose|sweat\s+sensor|potentiostats?|microelectrode\s+array|patch[\-\s]clamp|cytomet\w*|microfluidic\w*|lab[\-\s]on[\-\s]a[\-\s]chip|nmr\b|mri\b|electrical\s+impedance\s+tomography|eit\b|fnirs\b|living-?cell|stimulators?)\b"),
        ),
        None,
    ),
    (
        "温度 / 压力 / MEMS",
        (
            _rx(r"\b(?:temperature\s+(?:sensors?|sensing|monitors?|to-?digital)|thermal\s+(?:sensors?|monitors?)|bjt-?based\s+temperature|resistor-?based\s+temperature|td-?based\s+temperature|pressure\s+(?:sensors?|sensing|transducers?|readout)|humidity\s+(?:sensors?|sensing)|gas\s+(?:sensors?|sensing)|chemical\s+(?:sensors?|sensing)|mems\b|nems\b|gyroscopes?|accelerometers?|imus?|inertial\s+(?:sensors?|measurement)|magnetometers?|hall(?:-effect)?\s+(?:sensors?|magnetic)|magnetic\s+(?:sensors?|field\s+sensors?)|fluxgate|capacitive\s+(?:sensors?|sensor\s+interface|readout|touch)|capacitance[\-\s]to[\-\s]digital|cdc\b(?=\s+(?:for|with|in|achieving|using))|resistance[\-\s]to[\-\s]digital|bridge[\-\s]to[\-\s]digital|wheatstone\s+bridge|piezoresistive|strain\s+(?:sensors?|gauge)|force\s+sensors?|tactile\s+(?:sensors?|sensing)|microphones?|acoustic\s+sensors?|cantilevers?|eddy-?current|inductive\s+sensor|proximity\s+sensor|touch[\-\s]?(?:screen|panel)?\s*(?:controller|sensor|sensing|afe))\b"),
        ),
        _rx(r"\b(?:clock\s+domain\s+crossing|clock-data\s+compensation)\b"),
    ),
    # --- Specialty Process / VLSI Technology / Emerging ---
    (
        "GaN / SiC / 高压",
        (
            _rx(r"\b(?:GaN|AlGaN|(?:\dH-)?SiC|silicon\s+carbide|Ga2O3)\b", 0),
            _rx(r"\b(?:bcd|bcdmos|bipolar-cmos-dmos|ldmos|hv[\-\s]?cmos|igbt|high[\-\s]?voltage\s+(?:cmos|driver|gate\s+driver|converter|regulator|buck|boost|switch|level[\-\s]?shifter|pulser|stimulator|amplifier|interface|isolated|charge\s+pump|transmitter|power)|isolated\s+(?:gate\s+driver|dc-?dc|power|converter)|galvanic\s+isolation|digital\s+isolator|gate\s+drivers?|half[\-\s]?bridge\s+(?:gan|sic|driver|power\s+stage)|48[\-\s]?v\s+(?:to|bus|dc|buck|hybrid|converter|automotive)|600[\-\s]?v|650[\-\s]?v|1200[\-\s]?v|100[\-\s]?v|200[\-\s]?v|400[\-\s]?v|ac\s+mains|offline\s+(?:flyback|converter|led|ac-dc)|cmti\b|common-?mode\s+transient\s+immunity)\b"),
        ),
        _rx(r"\b(?:generative\s+adversarial|self-?interference\s+cancellation)\b"),
    ),
    (
        "先进晶体管 / 二维 / 铁电",
        (
            _rx(r"\b(?:cfets?|3dsfet|gaafets?|gate-?all-?around|nanosheets?\s+(?:fet|nfet|pfet|cmos|transistor)|a-?igzo|igzo\s+(?:fet|tft|channel|transistor)|in2o3\s+(?:fet|transistor)|oxide\s+semiconductor\s+(?:fet|tft|transistor)|mos2|wse2|2-?d\s+(?:transistors?|fets?|nmos|pmos|channels?|materials?)|hzo\b|ferroelectric\s+(?:transistors?|fets?|capacitors?|hzo|hafnia)|ncfets?|tfets?|cntfets?)\b"),
        ),
        None,
    ),
    (
        "低温 / 量子",
        (
            _rx(r"\b(?:cryo[\-\s]?cmos|cryo[\-\s]?bicmos|cryogenic|deep[\-\s]?cryogenic|4[\-\s]?k\b|4\.2[\-\s]?k\b|3[\-\s]?k\b|10[\-\s]?mk(?!-?\s*netd)\b|100[\-\s]?mk(?!-?\s*netd)\b|millikelvin|sub-?kelvin|quantum\s+(?:comput\w*|processors?|controllers?|control|readout|bits?|dot|dots|systems?|technology|emulat\w*|anneal\w*|error\s+correction|sensing|interface|circuits?)|qubits?|spin\s+qubits?|transmon|superconducting|sfq\b|rsfq\b|josephson|trapped[\-\s]?ion|dilution\s+refrigerator|nv[\-\s]?center|diamond\s+quantum|quantum[\-\s]inspired)\b"),
        ),
        _rx(r"\b(?:4k\s*(?:uhd|tv|video|display|resolution|pixel|camera|60fps|120fps|hevc|h\.?26[45]|codec|decoder|encoder|frame|image|x\s*2k|×\s*2k|mac|sram|kb|bit|point|fft|uhdtv|hdr|oled|lcd)|post[\-\s]?quantum|netd\b|bolometer)\b"),
    ),
    (
        "Chiplet / 3D-IC / 封装",
        (
            _rx(r"\b(?:chiplets?|3[\-\s]?d[\-\s]?ic|3dic\b|2\.5[\-\s]?d\b|3[\-\s]?d[\-\s]?(?:integration|integrated|stack(?:ed|ing)|packaging|interconnect|wafer|hybrid\s+bonding|heterogeneous|die[\-\s]stack)|three[\-\s]?dimensional\s+(?:integration|stacked|ic)|tsvs?\b|ntsv\b|through[\-\s]?silicon\s+(?:via|interconnect)|silicon\s+interposers?|organic\s+interposers?|interposer|hybrid\s+bonding|wafer[\-\s]?to[\-\s]?wafer|wafer[\-\s]?on[\-\s]?wafer|die[\-\s]?to[\-\s]?wafer|chip[\-\s]?on[\-\s]?wafer|face[\-\s]?to[\-\s]?face|f2f\b|co-?packaged|multi[\-\s]?die|multi[\-\s]?chiplet|heterogeneous\s+integration|system[\-\s]?in[\-\s]?package|sip\b|wafer[\-\s]?level\s+packaging|fan[\-\s]?out|cowos|emib|foveros|ucie\b|bunch\s+of\s+wires|bow\b|backside\s+power|backside\s+pdn|bspdn|buried\s+power\s+rail|micro[\-\s]?bumps?|flip[\-\s]?chip|antenna[\-\s]?in[\-\s]?package|aip\b|on[\-\s]?package)\b"),
        ),
        None,
    ),
)

OPTICAL_SUBTAG_RULES: Sequence[Tuple[str, Sequence[re.Pattern], Optional[re.Pattern]]] = (
    ("CPO / 共封装光学", (_rx(r"\b(?:co[- ]packaged\s+optics?|CPO|optical\s+I/O|co[- ]packaged\s+photonic)\b"),), None),
    ("硅光 / SiPh", (_rx(r"\b(?:silicon\s+photonics?|SiPh|silicon\s+photonic\s+(?:integrat\w*|circuits?|platforms?))\b"),), None),
    ("TFLN / 铌酸锂", (_rx(r"\b(?:TFLN|thin[- ]film\s+lithium\s+niobate|lithium\s+niobate|LiNbO3)\b"),), None),
    ("相干光通信", (_rx(r"\b(?:coherent\s+optical|coherent\s+fiber|coherent\s+transmission|optical\s+coherent\s+(?:receiver|system|communication))\b"),), None),
    ("IM/DD / PAM4 光链路", (_rx(r"\b(?:IM\s*/\s*DD|intensity[- ]modulation\s*/\s*direct[- ]detection|PAM[- ]?4|PAM4|direct[- ]detect(?:ion)?\s+optical)\b"),), None),
    ("微环调制器 / MRM", (_rx(r"\b(?:microring\s+(?:modulators?|resonators?)|micro[- ]ring\s+(?:modulators?|resonators?)|MRM)\b"),), None),
    ("马赫曾德尔 / MZM", (_rx(r"\b(?:Mach[- ]Zehnder|MZMs?|Mach[- ]Zehnder\s+modulators?)\b"),), None),
    ("激光器 / DFB / VCSEL", (_rx(r"\b(?:lasers?|DFB|VCSELs?|vertical[- ]cavity\s+surface[- ]emitting)\b"),), None),
    ("光电探测器 / PD / APD", (_rx(r"\b(?:photodetectors?|photodiodes?|UTC[- ]?PD|SPADs?|APDs?)\b"),), None),
    ("光频梳 / Microcomb", (_rx(r"\b(?:optical\s+frequency\s+combs?|frequency\s+combs?|microcombs?|micro[- ]combs?)\b"),), None),
    ("光计算 / 光神经网络", (_rx(r"\b(?:optical\s+comput(?:ing|ation)|photonic\s+comput(?:ing|ation)|optical\s+neural\s+networks?|photonic\s+neural\s+networks?)\b"),), None),
    ("光纤放大器 / EDFA / SOA", (_rx(r"\b(?:erbium[- ]doped\s+fiber\s+amplifiers?|EDFAs?|semiconductor\s+optical\s+amplifiers?|SOAs?)\b"),), _rx(r"\bsafe\s+operating\s+area\b")),
    ("光纤传感 / 光栅", (_rx(r"\b(?:fiber[- ]optic\s+sensors?|optical\s+fiber\s+sensing|fiber\s+bragg\s+gratings?|FBGs?)\b"),), None),
    ("量子光子 / 单光子", (_rx(r"\b(?:quantum\s+photonics?|single[- ]photon\s+(?:sources?|detectors?|devices?|emitters?)|photon[- ]pair\s+sources?)\b"),), None),
)


def extract_subtags(title: str, doc_type: str, pack: str = "ic") -> List[str]:
    if doc_type in NON_TECHNICAL_DOC_TYPES:
        return []
    s = normalize_for_match(title)
    if not s:
        return []
    hits: List[str] = []
    rule_set = SUBTAG_RULES + (OPTICAL_SUBTAG_RULES if pack in {"optics_core", "optics_broad"} else ())
    for label, pos_list, neg in rule_set:
        if pack in {"optics_core", "optics_broad"} and label == "光电探测器 / PD / APD":
            # Generic PD is accepted only beside optical detector language, never phase detectors.
            if re.search(r"\bPD\b", s) and not re.search(r"\b(?:photodetectors?|photodiodes?|UTC[- ]?PD|SPADs?|APDs?)\b", s, re.I):
                continue
        if any(p.search(s) for p in pos_list):
            if label == "基准源 / Bandgap" and re.search(r"\b(?:electromagnetic|photonic|wide|acoustic|optical)[- ]*bandgap\b", s, re.I) and not re.search(r"\breferences?\b", s, re.I):
                continue
            if label == "微波滤波器 / 双工器" and re.search(r"\bmultiplexers?\b", s, re.I) and re.search(r"\b(?:digital|logic|adder|fpga|boolean|arithmetic|fir|dsp|cordic|transform)\b", s, re.I):
                continue
            if label == "GaN / SiC / 高压" and re.search(r"\bbcd adders?\b", s, re.I):
                continue
            if neg is not None and neg.search(s):
                if label == "低温 / 量子" and re.search(
                    r"\b(?:cryo|qubit|quantum\s+(?:comput|control|readout|processor|dot|bit)|superconducting|trapped-?ion|millikelvin)\b", s, re.I
                ):
                    hits.append(label)
                elif label == "Buck / Boost / DC-DC" and re.search(
                    r"\b(?:buck|dc[\-/]dc|dc-to-dc|step-?down|step-?up|flyback|sepic|fivr|ivr|switching\s+(?:converter|regulator)|battery\s+charger|supply\s+modulator|pfc)\b", s, re.I
                ):
                    hits.append(label)
                elif label == "SC / 混合转换器" and re.search(
                    r"\b(?:switched[\-\s]?capacitor\s+(?:dc[\-/]dc|power|voltage\s+)?(?:converter|regulator)|scvr|flying[\-\s]?capacitor|dickson|fibonacci|hybrid\s+(?:buck|boost|dc[\-/]dc|converter|regulator))\b", s, re.I
                ):
                    hits.append(label)
                elif label == "DRAM / HBM" and re.search(r"\b(?:drams?|sdrams?|edrams?|ddr[2345]|lpddr|gddr)\b", s, re.I):
                    hits.append(label)
                elif label == "安全 / 加密 / PUF" and re.search(r"\b(?:pufs?|trngs?|aes|rsa|sha|pqc|crypto|side-?channel|hardware\s+security|encryption)\b", s, re.I):
                    hits.append(label)
                continue

            if label == "低温 / 量子":
                has_strong = re.search(
                    r"\b(?:cryo[\-\s]?cmos|cryogenic|4\.2[\-\s]?k|10[\-\s]?mk|100[\-\s]?mk|millikelvin|sub-?kelvin|quantum|qubits?|transmon|superconducting|rsfq|sfq|josephson|trapped[\-\s]?ion|dilution\s+refrigerator|nv[\-\s]?center)\b", s, re.I
                )
                if not has_strong:
                    if not re.search(r"(?:\bat\s+[34]\s*K\b|[34]\s*K[\-\s]?(?:to|-|–)\s*\d+\s*K\b|\b300\s*K\b|\b77\s*K\b|\b[34]\s*K\s+(?:cmos|operat|temp|environment|stage|lna|vco|pll|adc|dac|sram|dram|mux|driver|controller|receiver|amplifier|reference|oscillator|bandgap))", s):
                        continue
            if label == "Buck / Boost / DC-DC":
                has_non_boost = re.search(
                    r"\b(?:buck|flyback|sepic|cuk|llc|forward\s+converter|step-?down|step-?up|dc[\-/]dc|dc-to-dc|fivr|ivr|integrated\s+voltage\s+regulator|switching\s+(?:voltage\s+)?(?:regulator|converter)|pwm\s+(?:dc-?dc|converter|regulator)|pfm\s+(?:dc-?dc|converter|regulator)|hysteretic\s+(?:buck|converter|regulator)|(?:12|24|48)\s*v-?to-|inductive\s+(?:dc-?dc|converter)|envelope[- ]tracking\s+(?:supply|modulator|converter)|supply\s+modulator|battery\s+charger|power\s+factor\s+correction|\bpfc\b)\b", s, re.I
                )
                if not has_non_boost:
                    if not re.search(
                        r"\b(?:boost\s+(?:dc[\-/]dc|power|voltage|switched|hybrid|resonant|sc|charge|led|solar|energy|mppt|inductive|single-inductor|dual|multi|current|pfm|pwm|dcm|ccm|synchronous)?\s*(?:converters?|regulators?|chargers?|drivers?|stages?|harvesters?|rectifiers?|inverters?)|(?:dc[\-/]dc|synchronous|inductive|hybrid|single-inductor|hysteretic|pwm|pfm|cold-?start|self-?starting|voltage|power|energy-?harvesting)\s+boost|buck[\-\s]?boost|boost[\-\s]?buck)\b", s, re.I
                    ):
                        continue
            if label == "运放 / 缓冲器":
                if re.search(r"\botas?\b", s, re.I) and not re.search(
                    r"\b(?:op-?amps?|opamps?|operational\s+(?:amplifiers?|transconductance)|instrumentation\s+amplifiers?|in-?amps?|chopper|auto-?zero|ring\s+amplifiers?|ringamps?|current-?sense\s+amplifiers?|programmable-?gain|pgas?|variable-?gain|unity-?gain\s+buffers?|reference\s+buffers?|input\s+buffers?|analog\s+buffers?|rail-?to-?rail|class-?ab|miller[- ]compensated|cmfb|gm-?c|ota-?c|ota-?stack|single-?ota|inverter-?based\s+ota|ring\s+ota|folded-?cascode|current\s+conveyors?|ccii)\b", s, re.I
                ):
                    if re.search(r"\b(?:over-?the-?air|phased[\-\s]?array|beam[\-\s]?(?:train|form|steer|track|pattern)|antenna|eirp|chirp|null-?steering|testbed)\b", s, re.I):
                        continue
            if label == "光互连 / Photonics":
                if not pos_list[0].search(s):
                    if re.search(
                        r"\b(?:mixer-?first|passive\s+mixer|saw-?less|direct-?conversion|5g-?nr|wimax|lo\s+generator|rf\s+receiver|rf\s+current|ultrasound|mems|nanopore|nanodevice|current\s+sens|current\s+measurement|dram\s+i/?o|dram\s+interface|point-to-point\s+dram|bio|neural|eeg|ecg|oob-?iip3|iip3|blocker-?filtering)\b", s, re.I
                    ):
                        continue
                    if not re.search(
                        r"(?:\b(?:optic\w*|photon\w*|laser|fiber|vcsel|lightwave|photodiode|apd|spad|epon|gpon|pon|sonet|sdh|gigabit\s+ethernet|oc-?\d+|stm-?\d+|coherent|wdm|msm-?tia|gb/s|gbps|gbaud|gbit/s)\b|(?<![0-9.])(?:[1-9]\d|\d{3})(?:\.\d+)?\s*-?\s*ghz\b)", s, re.I
                    ):
                        continue
            if label == "DRAM / HBM":
                if not re.search(r"\b(?:drams?|sdrams?|edrams?|ddr[12345]\b|lpddr|gddr|hbm\d?[e]?\b|high[\-\s]?bandwidth\s+memory|rdram|2t0c)\b", s, re.I):
                    if re.search(r"\b(?:nand|nor|flash|sram|pram|rram|mram|nvm)\b", s, re.I):
                        continue
            if label == "Chiplet / 3D-IC / 封装":
                if re.search(r"\b(?:sip|aip|bow|f2f)\b", s, re.I) and not re.search(
                    r"\b(?:chiplets?|3[\-\s]?d[\-\s]?ic|3dic|2\.5[\-\s]?d|3[\-\s]?d[\-\s]?(?:integration|integrated|stack|packaging|interconnect|wafer|hybrid\s+bonding|heterogeneous|die)|three[\-\s]?dimensional\s+(?:integration|stacked|ic)|tsvs?|ntsv|through[\-\s]?silicon|interposers?|hybrid\s+bonding|wafer[\-\s]?to[\-\s]?wafer|wafer[\-\s]?on[\-\s]?wafer|die[\-\s]?to[\-\s]?wafer|chip[\-\s]?on[\-\s]?wafer|face[\-\s]?to[\-\s]?face|co-?packaged|multi[\-\s]?die|multi[\-\s]?chiplet|heterogeneous\s+integration|system[\-\s]?in[\-\s]?package|wafer[\-\s]?level\s+packaging|fan[\-\s]?out|cowos|emib|foveros|ucie|bunch\s+of\s+wires|backside\s+power|backside\s+pdn|bspdn|buried\s+power|micro[\-\s]?bumps?|flip[\-\s]?chip|antenna[\-\s]?in[\-\s]?package|on[\-\s]?package)\b", s, re.I
                ):
                    if not re.search(r"\b(?:SiP|AiP|BoW|F2F)\b", s):
                        continue
            hits.append(label)
    return hits


# ---------------------------------------------------------------------------
# Institution Normalization (`norm_aff`) — strict, never merges distinct orgs
# ---------------------------------------------------------------------------

_AFF_RULES: Sequence[Tuple[str, re.Pattern]] = (
    ("未获取", _rx(r"^(?:未获取|unknown|n/?a|-)$")),
    ("无署名（编辑部）", _rx(r"^无署名（编辑部）$")),

    # --- Greater China / Singapore ---
    ("NTHU (Taiwan)", _rx(r"\bnational\s+tsing\s+hua\s+univ|\bnthu\b")),
    ("Tsinghua University", _rx(r"\btsinghua\s+univ|\btsinghua\b|\bbeijing\s+national\s+research\s+center\s+for\s+information\s+science")),
    ("NTUST (Taiwan Tech)", _rx(r"\bnational\s+taiwan\s+univ\w*\s+of\s+science\s+and\s+tech|\bntust\b|\btaiwan\s+tech\b")),
    ("NTU (Taiwan)", _rx(r"\bnational\s+taiwan\s+univ")),
    ("NTU (Singapore)", _rx(r"\bnanyang\s+technolog\w*\s+univ")),
    ("NYCU / NCTU", _rx(r"\bnational\s+yang[\-\s]?ming\s+chiao\s+tung|\bnational\s+chiao\s+tung\s+univ|\bnycu\b|\bnctu\b")),
    ("NCKU", _rx(r"\bnational\s+cheng\s+kung\s+univ|\bncku\b")),
    ("CCU (Taiwan)", _rx(r"\bnational\s+chung\s+cheng\s+univ")),
    ("NCU (Taiwan)", _rx(r"\bnational\s+central\s+univ")),
    ("NSYSU", _rx(r"\bnational\s+sun\s+yat-?sen\s+univ")),
    ("NTUT (Taipei Tech)", _rx(r"\bnational\s+taipei\s+univ\w*\s+of\s+tech")),
    ("UESTC", _rx(r"\buniv\w*\s+of\s+electronic\s+science\s+and\s+tech\w*\s+of\s+china|\buestc\b")),
    ("USTC", _rx(r"\buniv\w*\s+of\s+science\s+and\s+tech\w*\s+of\s+china|\bustc\b")),
    ("SUSTech", _rx(r"\bsouthern\s+univ\w*\s+of\s+science\s+and\s+tech|\bsustech\b")),
    ("HUST", _rx(r"\bhuazhong\s+univ\w*\s+of\s+science\s+and\s+tech|\bhust\b|\bwuhan\s+national\s+laboratory\s+for\s+optoelectronics\b")),
    ("HKUST (Guangzhou)", _rx(r"\bhong\s+kong\s+univ\w*\s+of\s+science\s+and\s+tech\w*\s*\(?\s*guangzhou")),
    ("HKUST", _rx(r"\bhong\s+kong\s+univ\w*\s+of\s+science\s+and\s+tech|\bhkust\b")),
    ("CUHK-Shenzhen", _rx(r"\bchinese\s+univ\w*\s+of\s+hong\s+kong,?\s*shenzhen|\bcuhk[\-\s]sz\b")),
    ("CUHK", _rx(r"\bchinese\s+univ\w*\s+of\s+hong\s+kong|\bcuhk\b")),
    ("CityU Hong Kong", _rx(r"\bcity\s+univ\w*\s+of\s+hong\s+kong")),
    ("PolyU Hong Kong", _rx(r"\bhong\s+kong\s+polytechnic\s+univ")),
    ("University of Hong Kong", _rx(r"\b(?:the\s+)?univ\w*\s+of\s+hong\s+kong\b")),
    ("University of Macau", _rx(r"\buniv\w*\s+of\s+maca[uo]\b|\bum\s+hetao\s+ic\s+research\s+institute\b")),
    ("Peking University", _rx(r"\bpeking\s+univ")),
    ("Fudan University", _rx(r"\bfudan\s+univ")),
    ("Shanghai Jiao Tong University", _rx(r"\bshanghai\s+jiao\s*tong\s+univ|\bsjtu\b")),
    ("Xi'an Jiaotong University", _rx(r"\bxi'?an\s+jiao\s*tong\s+univ|\bxjtu\b")),
    ("Zhejiang University", _rx(r"\bzhejiang\s+univ")),
    ("Southeast University", _rx(r"\bsoutheast\s+univ|\bstate\s+key\s+laboratory\s+of\s+millimeter\s+waves\b")),
    ("Xidian University", _rx(r"\bxidian\s+univ")),
    ("Tianjin University", _rx(r"\btianjin\s+univ")),
    ("South China University of Technology", _rx(r"\bsouth\s+china\s+univ\w*\s+of\s+tech")),
    ("Tongji University", _rx(r"\btongji\s+univ")),
    ("Sun Yat-sen University", _rx(r"\bsun\s+yat-?sen\s+univ")),
    ("NUAA", _rx(r"\bnanjing\s+univ\w*\s+of\s+aeronautics\s+and\s+astronautics|\bnuaa\b")),
    ("Nanjing University of Posts and Telecommunications", _rx(r"\bnanjing\s+univ\w*\s+of\s+posts")),
    ("Nanjing University of Science and Technology", _rx(r"\bnanjing\s+univ\w*\s+of\s+science")),
    ("Nanjing University", _rx(r"\bnanjing\s+univ\b|\bnanjing\s+university\b")),
    ("ShanghaiTech University", _rx(r"\bshanghaitech\s+univ")),
    ("Beijing Institute of Technology", _rx(r"\bbeijing\s+inst\w*\s+of\s+tech")),
    ("Beihang University", _rx(r"\bbeihang\s+univ")),
    ("BUPT", _rx(r"\bbeijing\s+univ\w*\s+of\s+posts\s+and\s+telecomm|\bbupt\b")),
    ("Harbin Institute of Technology", _rx(r"\bharbin\s+inst\w*\s+of\s+tech")),
    ("Northwestern Polytechnical University", _rx(r"\bnorthwestern\s+polytechnical\s+univ")),
    ("Dalian University of Technology", _rx(r"\bdalian\s+univ\w*\s+of\s+tech")),
    ("Wuhan University", _rx(r"\bwuhan\s+univ\b|\bwuhan\s+university\b")),
    ("Sichuan University", _rx(r"\bsichuan\s+univ")),
    ("Chongqing University", _rx(r"\bchongqing\s+univ")),
    ("Xiamen University", _rx(r"\bxiamen\s+univ")),
    ("Shandong University", _rx(r"\bshandong\s+univ")),
    ("Central South University", _rx(r"\bcentral\s+south\s+univ")),
    ("East China Normal University", _rx(r"\beast\s+china\s+normal\s+univ")),
    ("Hunan University", _rx(r"\bhunan\s+univ")),
    ("Shenzhen University", _rx(r"\bshenzhen\s+univ")),
    ("Hangzhou Dianzi University", _rx(r"\bhangzhou\s+dianzi\s+univ")),
    ("National University of Defense Technology", _rx(r"\bnational\s+univ\w*\s+of\s+defense\s+tech")),
    ("Chinese Academy of Sciences", _rx(r"\bchinese\s+academy\s+of\s+sciences|\bimecas\b")),
    ("NUS", _rx(r"\bnational\s+univ\w*\s+of\s+singapore|\bnus\b")),

    # --- Korea ---
    ("KAIST", _rx(r"\bkorea\s+advanced\s+inst\w*\s+of\s+science|\bkaist\b")),
    ("SeoulTech", _rx(r"\bseoul\s+national\s+univ\w*\s+of\s+science\s+and\s+tech")),
    ("Seoul National University", _rx(r"\bseoul\s+national\s+univ|\bsnu\b")),
    ("POSTECH", _rx(r"\bpohang\s+univ\w*\s+of\s+science|\bpostech\b")),
    ("Korea University", _rx(r"\bkorea\s+univ")),
    ("Yonsei University", _rx(r"\byonsei\s+univ")),
    ("UNIST", _rx(r"\bulsan\s+national\s+inst\w*\s+of\s+science|\bunist\b")),
    ("Hanyang University", _rx(r"\bhanyang\s+univ|\bhanyaru;\s*univ")),
    ("Sungkyunkwan University", _rx(r"\bsungkyunkwan\s+univ|\bskku\b")),
    ("Sogang University", _rx(r"\bsogang\s+univ")),
    ("DGIST", _rx(r"\bdaegu\s+gyeongbuk\s+inst\w*|\bdgist\b")),
    ("GIST", _rx(r"\bgwangju\s+inst\w*\s+of\s+science|\bgist\b")),
    ("Kwangwoon University", _rx(r"\bkwangwoon\s+univ")),
    ("Inha University", _rx(r"\binha\s+univ")),
    ("Kyung Hee University", _rx(r"\bkyung\s+hee\s+univ")),
    ("Chung-Ang University", _rx(r"\bchung-?ang\s+univ")),
    ("ETRI", _rx(r"\belectronics\s+and\s+telecommunications\s+research\s+inst|\betri\b")),
    ("ICU (Korea)", _rx(r"\binformation\s+and\s+communications\s+univ")),

    # --- Japan ---
    ("University of Tokyo", _rx(r"\b(?:the\s+)?univ\w*\s+of\s+tokyo\b")),
    ("Tokyo Tech / Science Tokyo", _rx(r"\btokyo\s+inst\w*\s+of\s+tech|\binstitute\s+of\s+science\s+tokyo\b|\btokyo\s+tech\b")),
    ("Osaka University", _rx(r"\b(?:the\s+)?univ\w*\s+of\s+osaka\b|\bosaka\s+univ")),
    ("Keio University", _rx(r"\bkeio\s+univ")),
    ("Kyoto University", _rx(r"\bkyoto\s+univ")),
    ("Tohoku University", _rx(r"\btohoku\s+univ")),
    ("Kobe University", _rx(r"\bkobe\s+univ")),
    ("Shizuoka University", _rx(r"\bshizuoka\s+univ")),
    ("Hiroshima University", _rx(r"\bhiroshima\s+univ")),
    ("Waseda University", _rx(r"\bwaseda\s+univ")),
    ("Chuo University", _rx(r"\bchuo\s+univ")),
    ("Hokkaido University", _rx(r"\bhokkaido\s+univ")),
    ("Nagoya University", _rx(r"\bnagoya\s+univ")),
    ("Kyushu University", _rx(r"\bkyushu\s+univ")),
    ("NAIST", _rx(r"\bnara\s+inst\w*\s+of\s+science")),
    ("AIST", _rx(r"\bnational\s+inst\w*\s+of\s+advanced\s+industrial\s+science|\baist\b")),
    ("Soongsil University", _rx(r"\bsoongsil\s+univ")),
    ("Chungnam National University", _rx(r"\bchungnam\s+national\s+univ")),
    ("Nantong University", _rx(r"\bnantong\s+univ")),
    ("Guangdong University of Technology", _rx(r"\bguangdong\s+univ\w*\s+of\s+tech")),
    ("NDL / TSRI (Taiwan)", _rx(r"\bnational\s+nano\s+device\s+lab|\btaiwan\s+semiconductor\s+research\s+inst")),
    ("NICT (Japan)", _rx(r"\bnational\s+inst\w*\s+of\s+information\s+and\s+communications\s+tech")),
    ("Selete", _rx(r"\bsemiconductor\s+leading\s+edge\s+tech")),
    ("STARC", _rx(r"\bsemiconductor\s+technology\s+academic\s+research\s+center|\bstarc\b")),

    # --- US / Canada ---
    ("MIT", _rx(r"\bmassachusetts\s+inst\w*\s+of\s+tech|\bmit\b")),
    ("Stanford University", _rx(r"\bstanford\b")),
    ("UC Berkeley", _rx(r"\buniv\w*\s+of\s+california,?\s+(?:at\s+)?berkeley|\buc\s+berkeley\b|\bucb\b")),
    ("UCLA", _rx(r"\buniv\w*\s+of\s+california,?\s+(?:at\s+)?los\s+angeles|\bucla\b")),
    ("UC San Diego", _rx(r"\buniv\w*\s+of\s+california,?\s+(?:at\s+)?san\s+diego|\buc\s+san\s+diego\b|\bucsd\b")),
    ("UC Irvine", _rx(r"\buniv\w*\s+of\s+california,?\s+(?:at\s+)?irvine|\buc\s+irvine\b|\buci\b")),
    ("UC Davis", _rx(r"\buniv\w*\s+of\s+california,?\s+(?:at\s+)?davis|\buc\s+davis\b|\bucd\b")),
    ("UC Santa Barbara", _rx(r"\buniv\w*\s+of\s+california,?\s+(?:at\s+)?santa\s+barbara|\buc\s+santa\s+barbara\b|\bucsb\b")),
    ("UC Santa Cruz", _rx(r"\buniv\w*\s+of\s+california,?\s+(?:at\s+)?santa\s+cruz|\buc\s+santa\s+cruz\b|\bucsc\b")),
    ("UC Riverside", _rx(r"\buniv\w*\s+of\s+california,?\s+(?:at\s+)?riverside|\buc\s+riverside\b|\bucr\b")),
    ("University of California", _rx(r"\buniv\w*\s+of\s+california(?:\s+system)?$")),
    ("Caltech", _rx(r"\bcalifornia\s+inst\w*\s+of\s+tech|\bcaltech\b")),
    ("University of Michigan", _rx(r"\buniv\w*\s+of\s+michigan\b|\bu\.?\s*michigan\b")),
    ("Michigan State University", _rx(r"\bmichigan\s+state\s+univ")),
    ("Georgia Tech", _rx(r"\bgeorgia\s+inst\w*\s+of\s+tech|\bgeorgia\s+tech\b")),
    ("Columbia University", _rx(r"\bcolumbia\s+univ")),
    ("Cornell University", _rx(r"\bcornell\s+univ|\bcornell$")),
    ("Princeton University", _rx(r"\bprinceton\s+univ|\bprinceton$")),
    ("Harvard University", _rx(r"\bharvard\s+univ|\bharvard$")),
    ("Yale University", _rx(r"\byale\s+univ")),
    ("University of Pennsylvania", _rx(r"\buniv\w*\s+of\s+pennsylvania\b|\bupenn\b")),
    ("Penn State University", _rx(r"\bpennsylvania\s+state\s+univ|\bpenn\s+state\b")),
    ("Carnegie Mellon University", _rx(r"\bcarnegie\s+mellon\s+univ|\bcmu\b")),
    ("Oregon State University", _rx(r"\boregon\s+state\s+univ")),
    ("UIUC", _rx(r"\buniv\w*\s+of\s+illinois\b.*urbana|\buiuc\b")),
    ("Illinois Institute of Technology", _rx(r"\billinois\s+inst\w*\s+of\s+tech")),
    ("UT Austin", _rx(r"\buniv\w*\s+of\s+texas\s+(?:at\s+)?austin|\but\s+austin\b")),
    ("UT Dallas", _rx(r"\buniv\w*\s+of\s+texas\s+(?:at\s+)?dallas|\but\s+dallas\b")),
    ("Texas A&M University", _rx(r"\btexas\s+a\s*&\s*m\s+univ|\btamu\b")),
    ("Texas Tech University", _rx(r"\btexas\s+tech\s+univ")),
    ("Rice University", _rx(r"\brice\s+univ")),
    ("University of Minnesota", _rx(r"\buniv\w*\s+of\s+minnesota\b")),
    ("University of Southern California", _rx(r"\buniv\w*\s+of\s+southern\s+california|\busc\b")),
    ("Purdue University", _rx(r"\bpurdue\s+univ")),
    ("University of Washington", _rx(r"\buniv\w*\s+of\s+washington\b|\bu\.?\s*washington\b")),
    ("Washington State University", _rx(r"\bwashington\s+state\s+univ")),
    ("University of Florida", _rx(r"\buniv\w*\s+of\s+florida\b")),
    ("University of Central Florida", _rx(r"\buniv\w*\s+of\s+central\s+florida\b")),
    ("Arizona State University", _rx(r"\barizona\s+state\s+univ")),
    ("University of Virginia", _rx(r"\buniv\w*\s+of\s+virginia\b")),
    ("Virginia Tech", _rx(r"\bvirginia\s+(?:tech|polytechnic)")),
    ("Iowa State University", _rx(r"\biowa\s+state\s+univ")),
    ("Auburn University", _rx(r"\bauburn\s+univ")),
    ("Northwestern University", _rx(r"\bnorthwestern\s+univ")),
    ("NC State University", _rx(r"\bnorth\s+carolina\s+state\s+univ|\bnc\s+state\b")),
    ("Case Western Reserve University", _rx(r"\bcase\s+western\s+reserve\s+univ")),
    ("Dartmouth College", _rx(r"\bdartmouth\s+college")),
    ("RPI", _rx(r"\brensselaer\s+polytechnic\s+inst")),
    ("University of Utah", _rx(r"\buniv\w*\s+of\s+utah\b")),
    ("Ohio State University", _rx(r"\bohio\s+state\s+univ")),
    ("Johns Hopkins University", _rx(r"\bjohns\s+hopkins\s+univ")),
    ("Boston University", _rx(r"\bboston\s+univ")),
    ("Northeastern University", _rx(r"\bnortheastern\s+univ")),
    ("University of Rochester", _rx(r"\buniv\w*\s+of\s+rochester\b")),
    ("UMass Amherst", _rx(r"\buniv\w*\s+of\s+massachusetts\s+amherst")),
    ("NYU Abu Dhabi", _rx(r"\bnew\s+york\s+univ\w*\s+abu\s+dhabi")),
    ("New York University", _rx(r"\bnew\s+york\s+univ|\bnyu\b")),
    ("University of Hawaiʻi at Mānoa", _rx(r"\buniv\w*\s+of\s+hawai")),
    ("University of Colorado Colorado Springs", _rx(r"\buniv\w*\s+of\s+colorado\s+colorado\s+springs")),
    ("University of Colorado Boulder", _rx(r"\buniv\w*\s+of\s+colorado(?:,?\s+(?:at\s+)?boulder|\s+boulder)")),
    ("University of Notre Dame", _rx(r"\buniv\w*\s+of\s+notre\s+dame")),
    ("University of Maryland", _rx(r"\buniv\w*\s+of\s+maryland\b")),
    ("University of Wisconsin–Madison", _rx(r"\buniv\w*\s+of\s+wisconsin")),
    ("NIST", _rx(r"\bnational\s+inst\w*\s+of\s+standards\s+and\s+tech|\bnist\b")),
    ("Naval Research Laboratory (NRL)", _rx(r"\bnaval\s+research\s+lab")),
    ("Air Force Research Laboratory (AFRL)", _rx(r"\bair\s+force\s+research\s+lab")),
    ("SUNY Buffalo", _rx(r"\buniv\w*\s+at\s+buffalo\b")),
    ("Rutgers University", _rx(r"\brutgers\b")),
    ("INRS (Canada)", _rx(r"\binstitut\s+national\s+de\s+la\s+recherche\s+scientifique\b")),
    ("University of Toronto", _rx(r"\buniv\w*\s+of\s+toronto\b|\bu\.?\s*toronto\b")),
    ("University of Waterloo", _rx(r"\buniv\w*\s+of\s+waterloo\b|\bu\.?\s*waterloo\b")),
    ("UBC", _rx(r"\buniv\w*\s+of\s+british\s+columbia\b")),
    ("McGill University", _rx(r"\bmcgill\s+univ")),
    ("Carleton University", _rx(r"\bcarleton\s+univ")),
    ("University of Alberta", _rx(r"\buniv\w*\s+of\s+alberta\b")),
    ("York University", _rx(r"\byork\s+univ")),
    ("University of Calgary", _rx(r"\buniv\w*\s+of\s+calgary\b")),
    ("Polytechnique Montréal", _rx(r"\bpolytechnique\s+montr")),
    ("McMaster University", _rx(r"\bmcmaster\s+univ")),
    ("Concordia University", _rx(r"\bconcordia\s+univ")),

    # --- Europe / UK / India / Middle East ---
    ("TU Delft", _rx(r"\bdelft\s+univ\w*\s+of\s+tech|\btu\s+delft\b")),
    ("University of Twente", _rx(r"\buniv\w*\s+of\s+twente\b|\bu\.?\s*twente\b")),
    ("TU Eindhoven", _rx(r"\beindhoven\s+univ\w*\s+of\s+tech|\btu/?e\b")),
    ("EPFL", _rx(r"\bepfl\b|[eé]cole\s+polytechnique\s+f[eé]d[eé]rale\s+de\s+lausanne|swiss\s+federal\s+inst\w*\s+of\s+tech\w*,?\s+lausanne")),
    ("ETH Zurich", _rx(r"\beth\s+z[uü]rich\b|\bethz\b|swiss\s+federal\s+inst\w*\s+of\s+tech\w*,?\s+z[uü]rich")),
    ("University of Zurich", _rx(r"\buniv\w*\s+of\s+z[uü]rich\b")),
    ("CSEM", _rx(r"\bswiss\s+center\s+for\s+electronics\s+and\s+microtech|\bcsem\b")),
    ("KU Leuven", _rx(r"\bk\.?\s*u\.?\s*leuven\b|\bkatholieke\s+univ\w*\s+leuven\b")),
    ("UCLouvain", _rx(r"\buclouvain\b|\buniv\w*\s+catholique\s+de\s+louvain\b")),
    ("VUB (Brussels)", _rx(r"\bvrije\s+univ\w*\s+brussel\b")),
    ("Ghent University", _rx(r"\bghent\s+univ")),
    ("imec", _rx(r"\bimec\b|\binter[\-\s]+univ\w*\s+micro[\-\s]*electronics\s+cent")),
    ("CEA / CEA-LETI", _rx(r"\bcea[\-,\s]+(?:leti|list)\b|commissariat\s+[àa]\s+l['’][eé]nergie\s+atomique")),
    ("CNRS", _rx(r"\bcentre\s+national\s+de\s+la\s+recherche\s+scientifique|\bcnrs\b")),
    ("University of Pavia", _rx(r"\buniv\w*\s+of\s+pavia\b|\buniv\w*\s+di\s+pavia\b")),
    ("Politecnico di Milano", _rx(r"\bpolitecnico\s+di\s+milano\b")),
    ("Politecnico di Torino", _rx(r"\bpolit[ec]cnico\s+di\s+torino\b")),
    ("University of Bologna", _rx(r"\buniv\w*\s+of\s+bologna\b|\buniv\w*\s+di\s+bologna\b")),
    ("University of Padua", _rx(r"\buniv\w*\s+of\s+pad[ou]a\b|\buniv\w*\s+di\s+padova\b")),
    ("University of Catania", _rx(r"\buniv\w*\s+of\s+catania\b")),
    ("University of Pisa", _rx(r"\buniv\w*\s+of\s+pisa\b")),
    ("University of Modena and Reggio Emilia", _rx(r"\buniv\w*\s+of\s+modena")),
    ("University of Naples Federico II", _rx(r"\buniv\w*\s+of\s+naples")),
    ("University of Salento", _rx(r"\buniv\w*\s+of\s+salento\b")),
    ("University of Parma", _rx(r"\buniv\w*\s+of\s+parma\b")),
    ("FBK", _rx(r"\bfondazione\s+bruno\s+kessler\b")),
    ("TU Munich", _rx(r"\btechnical\s+univ\w*\s+of\s+munich|\btechnische\s+univ\w*\s+m[uü]nchen")),
    ("TU Dresden", _rx(r"\btechnische?\s+univ\w*\s+(?:of\s+)?dresden")),
    ("TU Berlin", _rx(r"\btechnische?\s+univ\w*\s+(?:of\s+)?berlin")),
    ("TU Darmstadt", _rx(r"\btechnische?\s+univ\w*\s+(?:of\s+)?darmstadt")),
    ("KIT (Karlsruhe)", _rx(r"\bkarlsruhe\s+inst\w*\s+of\s+tech")),
    ("FAU Erlangen-Nuremberg", _rx(r"\bfriedrich-?alexander-?univ|\berlangen-?n[uü]rnberg")),
    ("RWTH Aachen", _rx(r"\brwth\s+aachen")),
    ("University of Freiburg", _rx(r"\buniv\w*\s+of\s+freiburg")),
    ("Ulm University", _rx(r"\buniversit[aä]t\s+ulm\b|\bulm\s+univ")),
    ("University of Stuttgart", _rx(r"\buniv\w*\s+of\s+stuttgart")),
    ("University of Wuppertal", _rx(r"\buniv\w*\s+of\s+wuppertal")),
    ("Ruhr University Bochum", _rx(r"\bruhr[\-\s]univ\w*\s+bochum")),
    ("Leibniz University Hannover", _rx(r"\bleibniz\s+univ\w*\s+hannover")),
    ("Reutlingen University", _rx(r"\breutlingen\s+univ")),
    ("IHP Microelectronics", _rx(r"\bleibniz\s+inst\w*\s+for\s+high\s+performance\s+microelectronics|\bihp\b")),
    ("Fraunhofer", _rx(r"\bfraunhofer\b")),
    ("TU Wien", _rx(r"\btu\s+wien\b|\bvienna\s+univ\w*\s+of\s+tech|\buniv\w*\s+of\s+tech\w*,?\s+vienna\b")),
    ("VTT Finland", _rx(r"\bvtt\s+technical\s+research\s+cent")),
    ("CTTC", _rx(r"\bcentre\s+tecnol[oò]gic\s+de\s+telecomunicacions\s+de\s+catalunya\b")),
    ("IMSE-CNM (Sevilla)", _rx(r"\binstituto\s+de\s+microelectr[oó]nica\s+de\s+sevilla\b|\binstitute\s+of\s+microelectronics\s+of\s+seville\b")),
    ("INESC-ID", _rx(r"\binstituto\s+de\s+engenharia\s+de\s+sistemas\s+e\s+computadores\b")),
    ("IEMN (France)", _rx(r"\binstitut\s+d'electronique,\s+de\s+micro[eé]lectronique\s+et\s+de\s+nanotechnologie\b")),
    ("Technion", _rx(r"\btechnion\b")),
    ("Aalto University", _rx(r"\baalto\s+univ|\bhelsinki\s+univ\w*\s+of\s+tech")),
    ("University of Oulu", _rx(r"\buniv\w*\s+of\s+oulu\b")),
    ("Lund University", _rx(r"\blund\s+univ")),
    ("Linköping University", _rx(r"\blink[oö]ping\s+univ")),
    ("Chalmers University of Technology", _rx(r"\bchalmers\s+univ")),
    ("KTH Royal Institute of Technology", _rx(r"\bkth\s+royal\s+inst")),
    ("DTU (Denmark)", _rx(r"\btechnical\s+univ\w*\s+of\s+denmark\b")),
    ("University College Dublin", _rx(r"\buniv\w*\s+college\s+dublin\b")),
    ("University of Edinburgh", _rx(r"\buniv\w*\s+of\s+edinburgh\b")),
    ("Imperial College London", _rx(r"\bimperial\s+college\s+london\b")),
    ("University College London", _rx(r"\buniv\w*\s+college\s+london\b")),
    ("University of Southampton", _rx(r"\buniv\w*\s+of\s+southampton\b")),
    ("University of Cambridge", _rx(r"\buniv\w*\s+of\s+cambridge\b")),
    ("University of Bristol", _rx(r"\buniv\w*\s+of\s+bristol\b")),
    ("University of Birmingham", _rx(r"\buniv\w*\s+of\s+birmingham\b")),
    ("University of Manchester", _rx(r"\buniv\w*\s+of\s+manchester\b")),
    ("University of Glasgow", _rx(r"\buniv\w*\s+of\s+glasgow\b")),
    ("UPC (Barcelona)", _rx(r"\buniversitat\s+polit[eè]cnica\s+de\s+catalunya|\bpolytechnic\s+univ\w*\s+of\s+catalonia")),
    ("UAB (Barcelona)", _rx(r"\buniversitat\s+aut[oò]noma\s+de\s+barcelona")),
    ("UPV (Valencia)", _rx(r"\buniversitat\s+polit[eè]cnica\s+de\s+val[eè]ncia")),
    ("Universidad Carlos III de Madrid", _rx(r"\bcarlos\s+iii\s+de\s+madrid")),
    ("Universidad Politécnica de Madrid", _rx(r"\bpolit[eé]cnica\s+de\s+madrid")),
    ("KAUST", _rx(r"\bking\s+abdullah\s+univ\w*\s+of\s+science|\bkaust\b")),
    ("IIT Madras", _rx(r"\bindian\s+inst\w*\s+of\s+tech\w*\s+madras|\biit\s+madras\b")),
    ("IIT Kanpur", _rx(r"\bindian\s+inst\w*\s+of\s+tech\w*\s+kanpur|\biit\s+kanpur\b")),
    ("IIT Delhi", _rx(r"\bindian\s+inst\w*\s+of\s+tech\w*\s+delhi|\biit\s+delhi\b")),
    ("IIT Bombay", _rx(r"\bindian\s+inst\w*\s+of\s+tech\w*\s+bombay|\biit\s+bombay\b")),
    ("IIT Kharagpur", _rx(r"\bindian\s+inst\w*\s+of\s+tech\w*\s+kharagpur|\biit\s+kharagpur\b")),
    ("IISc Bangalore", _rx(r"\bindian\s+inst\w*\s+of\s+science")),
    ("A*STAR", _rx(r"\bagency\s+for\s+science,\s*technology\s+and\s+research|\ba\*star\b|\binstitute\s+of\s+microelectronics,\s*singapore\b")),
    ("ITRI", _rx(r"\bindustrial\s+technology\s+research\s+institute|\bitri\b")),
    ("Sharif University of Technology", _rx(r"\bsharif\s+univ")),
    ("Masdar Institute", _rx(r"\bmasdar\s+inst")),

    # --- Semiconductor & Tech Companies ---
    ("Intel", _rx(r"\bintel(?:\s+(?:corp|labs|research|microelectronics|corporation))?\b")),
    ("IBM", _rx(r"\bibm\b|\binternational\s+business\s+machines\b")),
    ("Samsung", _rx(r"\bsamsung\b")),
    ("TSMC", _rx(r"\btaiwan\s+semiconductor\s+manufacturing|\btsmc\b")),
    ("Texas Instruments", _rx(r"\btexas\s+instruments\b")),
    ("Analog Devices", _rx(r"\banalog\s+devices\b")),
    ("Broadcom", _rx(r"\bbroadcom\b")),
    ("MediaTek", _rx(r"\bmediatek\b")),
    ("Qualcomm", _rx(r"\bqualcomm\b")),
    ("NVIDIA", _rx(r"\bnvidia\b")),
    ("AMD", _rx(r"\badvanced\s+micro\s+devices\b|\bamd\b")),
    ("Apple", _rx(r"\bapple(?:\s+inc)?\b")),
    ("Google", _rx(r"\bgoogle\b")),
    ("Meta", _rx(r"\bmeta\b|\bfacebook\b")),
    ("Microsoft", _rx(r"\bmicrosoft\b")),
    ("Huawei / HiSilicon", _rx(r"\bhuawei\b|\bhisilicon\b")),
    ("STMicroelectronics", _rx(r"\bstmicroelectronics\b|\bst-?microelectronics\b")),
    ("Infineon", _rx(r"\binfineon\b")),
    ("NXP", _rx(r"\bnxp\b")),
    ("Philips", _rx(r"\bphilips\b")),
    ("Robert Bosch", _rx(r"\brobert\s+bosch\b|\bbosch\s+(?:gmbh|sensortec|research|corp)\b|^bosch$")),
    ("Toshiba", _rx(r"\btoshiba\b")),
    ("KIOXIA", _rx(r"\bkioxia\b")),
    ("Renesas", _rx(r"\brenesas\b")),
    ("Sony", _rx(r"\bsony\b")),
    ("Hitachi", _rx(r"\bhitachi\b")),
    ("NEC", _rx(r"\bnec\b")),
    ("Fujitsu", _rx(r"\bfujitsu\b")),
    ("NTT", _rx(r"\bntt\b|\bnippon\s+telegraph\s+and\s+telephone\b")),
    ("Panasonic", _rx(r"\bpanasonic\b|\bmatsushita\s+elec")),
    ("Mitsubishi Electric", _rx(r"\bmitsubishi\s+electric\b")),
    ("Sharp", _rx(r"\bsharp(?:\s+corp|\s+corporation|,|$)")),
    ("Canon", _rx(r"\bcanon\b")),
    ("SK Hynix", _rx(r"\bsk\s+hynix\b|\bhynix\s+semiconductor\b")),
    ("Micron", _rx(r"\bmicron(?:\s+tech|\s*\(|,|$)")),
    ("Marvell", _rx(r"\bmarvell\b")),
    ("Rambus", _rx(r"\brambus\b")),
    ("Xilinx", _rx(r"\bxilinx\b")),
    ("Altera", _rx(r"\baltera\b")),
    ("Arm", _rx(r"\barm(?:\s+(?:ltd|limited|inc|holdings|research|\()|,|$)")),
    ("GlobalFoundries", _rx(r"\bglobalfoundries\b")),
    ("Silicon Labs", _rx(r"\bsilicon\s+lab(?:s|oratories)\b")),
    ("Maxim Integrated", _rx(r"\bmaxim\s+integrated\b|^maxim,")),
    ("National Semiconductor", _rx(r"\bnational\s+semiconductor\b")),
    ("Freescale", _rx(r"\bfreescale\b")),
    ("Motorola", _rx(r"\bmotorola\b")),
    ("Skyworks", _rx(r"\bskyworks\b")),
    ("Qorvo", _rx(r"\bqorvo\b")),
    ("Keysight", _rx(r"\bkeysight\b")),
    ("Rohde & Schwarz", _rx(r"\brohde\s*&\s*schwarz\b")),
    ("Conexant", _rx(r"\bconexant\b")),
    ("Cypress", _rx(r"\bcypress\s+(?:semiconductor|microsyst)")),
    ("Agilent", _rx(r"\bagilent\b")),
    ("HP / Hewlett-Packard", _rx(r"\bhewlett[\-\s]packard\b|\bhp\s+labs\b")),
    ("Cadence", _rx(r"\bcadence\b")),
    ("Synopsys", _rx(r"\bsynopsys\b")),
    ("Oracle", _rx(r"\boracle\b")),
    ("Sun Microsystems", _rx(r"\bsun\s+microsystems\b")),
    ("Ericsson", _rx(r"\bericsson\b")),
    ("Nokia", _rx(r"\bnokia\b")),
    ("Alcatel-Lucent / Bell Labs", _rx(r"\bbell\s+lab(?:s|oratories)\b|\blucent\s+tech|\balcatel-?lucent\b")),
    ("Agere Systems", _rx(r"\bagere\s+systems\b")),
    ("Atheros", _rx(r"\batheros\b")),
    ("ON Semiconductor", _rx(r"\bon\s+semiconductor\b|\bonsemi\b")),
    ("Atmel", _rx(r"\batmel\b")),
    ("Inphi", _rx(r"\binphi\b")),
    ("MaxLinear", _rx(r"\bmaxlinear\b")),
    ("Cisco", _rx(r"\bcisco\b")),
    ("Cirrus Logic", _rx(r"\bcirrus\s+logic\b")),
    ("Northrop Grumman", _rx(r"\bnorthrop\s+grumman\b")),
    ("Raytheon", _rx(r"\braytheon\b")),
    ("Lockheed Martin", _rx(r"\blockheed\s+martin\b")),
    ("BAE Systems", _rx(r"\bbae\s+systems\b")),
    ("HRL Laboratories", _rx(r"\bhrl\s+lab")),
    ("Medtronic", _rx(r"\bmedtronic\b")),
    ("Alfred Mann Foundation", _rx(r"\balfred\s+mann\s+foundation\b")),
    ("Semiconductor Energy Laboratory", _rx(r"\bsemiconductor\s+energy\s+lab")),
    ("SanDisk", _rx(r"\bsandisk\b")),
    ("Western Digital", _rx(r"\bwestern\s+digital\b")),
    ("Sanyo Electric", _rx(r"\bsanyo\s+electric\b")),
    ("LSI Logic", _rx(r"\blsi\s+logic\b")),
    ("Nortel", _rx(r"\bnortel\b")),
    ("Macronix", _rx(r"\bmacronix\b")),
    ("Winbond", _rx(r"\bwinbond\b")),
    ("Elpida Memory", _rx(r"\belpida\s+memory\b")),
    ("Toyota", _rx(r"\btoyota\b")),
    ("Denso", _rx(r"\bdenso\b")),
    ("Infineon / Siemens", _rx(r"\bsiemens\b")),
)

_TRAILING_COUNTRY_RE = re.compile(
    r"\s*\((?:USA|United States|Japan|Germany|France|Italy|Netherlands|The Netherlands|Belgium|"
    r"Switzerland|South Korea|Korea|Taiwan|China|Singapore|United Kingdom|UK|Canada|Ireland|"
    r"Austria|Sweden|Finland|Norway|Denmark|Spain|Israel|India|Australia|Hong Kong|Macau|"
    r"Brazil|Poland|Portugal|Greece|Russia|Czechia|Hungary|Malaysia|New Zealand)\)\s*$",
    re.I,
)


_IEEE_AFF_ABBREVS = (
    (re.compile(r"\bNat\.", re.I), "National"),
    (re.compile(r"\bUniv\.", re.I), "University"),
    (re.compile(r"\bInst\.", re.I), "Institute"),
    (re.compile(r"\bTechnol\.", re.I), "Technology"),
    (re.compile(r"\bSci\.", re.I), "Science"),
    (re.compile(r"\bElectron\.", re.I), "Electronic"),
    (re.compile(r"\bAdv\.", re.I), "Advanced"),
    (re.compile(r"\bPolytech\.", re.I), "Polytechnic"),
    (re.compile(r"\bFed\.", re.I), "Federal"),
    (re.compile(r"\bSemicond\.", re.I), "Semiconductor"),
    (re.compile(r"\bMicroelectron\.", re.I), "Microelectronics"),
    (re.compile(r"\bCommun\.", re.I), "Communications"),
    (re.compile(r"\s*&\s*"), " and "),
)

_IIT_GENERIC_RE = re.compile(
    r"\bindian\s+inst\w*\s+of\s+tech\w*\s+([a-z][a-z\-]+)\b", re.I
)


def _prep_aff_match(text: str) -> str:
    s = text.replace("\u2019", "'").replace("\u2018", "'").replace("\u2013", "-").replace("\u2014", "-")
    for pat, repl in _IEEE_AFF_ABBREVS:
        s = pat.sub(repl, s)
    return s


def normalize_affiliation(raw_aff: str) -> str:
    if not raw_aff:
        return "未获取"
    clean = html.unescape(str(raw_aff)).strip()
    if not clean:
        return "未获取"
    if clean.lower().startswith("hanyaru; university"):
        return "Hanyang University"
    primary = clean.split(";", 1)[0].strip() or clean
    primary_match = _prep_aff_match(primary)

    for canon, rx in _AFF_RULES:
        if canon == "Infineon / Siemens":
            if rx.search(primary_match):
                return "Siemens"
            continue
        if rx.search(primary_match):
            return canon

    m_iit = _IIT_GENERIC_RE.search(primary_match)
    if m_iit:
        return f"IIT {m_iit.group(1).title()}"

    if ";" in clean and len(primary) < 40 and re.search(
        r"^(?:dept|department|school|lab|laboratory|center|centre|institute\s+of\s+microelectronics)\b",
        primary,
        re.I,
    ):
        clean_match = _prep_aff_match(clean)
        for canon, rx in _AFF_RULES:
            if canon == "Infineon / Siemens":
                continue
            if rx.search(clean_match):
                return canon

    fallback = _TRAILING_COUNTRY_RE.sub("", primary).strip().replace("\u2019", "'").replace("\u2018", "'")
    if "," in fallback and len(fallback) > 40:
        for seg in fallback.split(","):
            seg_s = seg.strip()
            if re.search(r"\b(?:university|universit[aä]t|universit[eé]|universidad|polytechnic|institute\s+of\s+tech)\b", seg_s, re.I) and not re.match(r"^(?:dept|department|school|faculty|college|laboratory|lab|key\s+lab|state\s+key|center|centre)\b", seg_s, re.I):
                return seg_s
    return fallback if fallback else primary


# ---------------------------------------------------------------------------
# Canonical JSONL Loader
# ---------------------------------------------------------------------------

def load_canonical_records(
    input_dir: Path,
    reclassify_fn=None,
) -> Tuple[List[dict], List[dict], List[dict]]:
    records: List[dict] = []
    source_meta: List[dict] = []
    active_venue_specs: List[dict] = []
    seen_dois = set()
    seen_articles = set()

    for spec in VENUE_SPECS:
        path = input_dir / f"{spec['slug']}.jsonl"
        if not path.exists():
            continue
        first_record = len(records)
        source_meta.append({
            "venue": spec["code"],
            "slug": spec["slug"],
            "file": path.name,
            "bytes": path.stat().st_size,
        })
        with path.open("r", encoding="utf-8") as f:
            for line_no, line in enumerate(f, 1):
                line = line.strip()
                if not line:
                    continue
                r = json.loads(line)
                venue = spec["code"]
                year = int(r["year"])
                if not (YEAR_MIN <= year <= YEAR_MAX):
                    raise ValueError(f"Year out of range in {path.name}:{line_no}: {year}")
                title = str(r.get("title") or "").strip()
                if "&#" in title:
                    title = html.unescape(title)
                if not title:
                    raise ValueError(f"Empty title in {path.name}:{line_no}")
                doi = str(r.get("doi") or "").strip()
                if not doi:
                    raise ValueError(f"Empty DOI in {path.name}:{line_no}")
                dk = doi.lower()
                if dk in seen_dois:
                    raise ValueError(f"Duplicate DOI across corpus in {path.name}:{line_no}: {doi}")
                seen_dois.add(dk)

                doc_type = str(r.get("doc_type") or "正式论文").strip()
                section = str(r.get("section") or "annual").strip()
                vol_type = str(r.get("vol_type") or "").strip()
                pages = str(r.get("pages") or "").strip()
                is_ea = 1 if r.get("is_ea") else 0
                arnumber = str(r.get("arnumber") or "").strip()
                if r["venue"] != venue or (arnumber and arnumber in seen_articles):
                    raise ValueError(f"Wrong venue or duplicate article {arnumber} in {path.name}:{line_no}")
                url = r.get("url", "")
                if section == "agenda":
                    if (not doi.startswith(f"agenda:{venue.lower()}:{year}:") or not r.get("agenda_slot")
                            or not url.startswith("https://") or arnumber or pages or is_ea
                            or any(r.get(k) for k in ("volume","issue","publication_number","is_number","publication_date"))):
                        raise ValueError(f"Invalid programme entry in {path.name}:{line_no}")
                elif arnumber:
                    seen_articles.add(arnumber)
                    if not arnumber.isdigit() or not (doi.startswith("10.") or doi == "ieee:" + arnumber):
                        raise ValueError(f"Invalid IEEE article number in {path.name}:{line_no}")
                elif not (re.fullmatch(r"10\.\d{4,9}/\S+", doi, re.ASCII)
                          or (doi.startswith("epfl:") and url == "https://graphsearch.epfl.ch/en/publication/" + doi[5:])
                          or (doi.startswith("openalex:W") and url == "https://openalex.org/" + doi[9:])):
                    raise ValueError(f"Missing bibliographic link in {path.name}:{line_no}")
                # A PP / 99 entry is not a final volume and issue. ISSCC also uses
                # TUTORIAL in the source volume column and Vol. 1 within some page ranges.
                volume = str(r["volume"] or "").strip()
                issue = str(r["issue"] or "").strip()
                page_vol = re.search(r"\s+vol\.\s*(\d+)$", pages, re.I)
                if not volume.isdigit():
                    volume = page_vol.group(1) if page_vol else ""
                publication = (
                    "" if is_ea else volume,
                    "" if is_ea or issue == "99" else issue,
                    str(r["publication_number"] or "").strip(),
                    str(r["is_number"] or "").strip(),
                    str(r["publication_date"] or "").strip(),
                )
                authors = str(r.get("authors") or "").strip()
                # Numeric entities contain semicolons. Decode before splitting the author list.
                if "&#" in authors:
                    authors = html.unescape(authors)
                aff = str(r.get("aff") or "").strip() or "未获取"
                if "&#" in aff:
                    aff = html.unescape(aff)
                topic = str(r.get("topic") or "").strip()
                if doc_type in NON_TECHNICAL_DOC_TYPES:
                    topic = "编辑部/索引/更正/评论"
                elif reclassify_fn is not None and not r.get("topic_reviewed"):
                    topic = reclassify_fn(title, doc_type, spec.get("pack", "ic"))
                if topic not in CANONICAL_TOPICS:
                    raise ValueError(f"Non-canonical topic {topic!r} in {path.name}:{line_no}")

                norm_aff = normalize_affiliation(aff)
                subtags = extract_subtags(title, doc_type, spec.get("pack", "ic"))
                procs = extract_process(title, doc_type, spec.get("pack", "ic"))
                for labels, key in ((subtags, "subtags"), (procs, "process")):
                    for tag, include in r.get("reviewed_" + key, {}).items():
                        if include and tag not in labels:
                            labels.append(tag)
                        elif not include and tag in labels:
                            labels.remove(tag)

                records.append({
                    "venue": venue,
                    "slug": spec["slug"],
                    "year": year,
                    "section": section,
                    "vol_type": vol_type,
                    "doc_type": doc_type,
                    "pages": pages,
                    "is_ea": is_ea,
                    "title": title,
                    "authors": authors,
                    "aff": aff,
                    "norm_aff": norm_aff,
                    "topic": topic,
                    "subtags": subtags,
                    "process": procs,
                    "doi": doi,
                    "arnumber": arnumber,
                    "publication": publication,
                    "related": r.get("related"),
                    "sourceUrl": url if not arnumber else "",
                    "agendaSlot": r.get("agenda_slot"),
                    "candidateAff": r.get("candidate_aff"),
                })
        if len(records) > first_record:
            active_venue_specs.append(spec)
        else:
            source_meta.pop()

    if not records:
        raise RuntimeError(f"No canonical JSONL files found in {input_dir}")

    # Deterministic order: year desc, venue registry rank, section (annual before tutorial), original index
    sec_rank = {"annual": 0, "tutorial": 1, "agenda": 2}
    indexed = list(enumerate(records))
    indexed.sort(
        key=lambda pair: (
            -pair[1]["year"],
            VENUE_RANK.get(pair[1]["venue"], 999),
            sec_rank.get(pair[1]["section"], 9),
            pair[0],
        )
    )
    records = [r for _, r in indexed]
    return records, source_meta, active_venue_specs


# ---------------------------------------------------------------------------
# Sharded DB Serialization
# ---------------------------------------------------------------------------

def _intern_by_freq(values: Sequence[str], fixed_order: Optional[Sequence[str]] = None) -> Tuple[List[str], Dict[str, int]]:
    if fixed_order is not None:
        pool = list(fixed_order)
        idx = {v: i for i, v in enumerate(pool)}
        for v in values:
            if v not in idx:
                idx[v] = len(pool)
                pool.append(v)
        return pool, idx
    cnt = Counter(values)
    pool = [v for v, _ in sorted(cnt.items(), key=lambda kv: (-kv[1], kv[0]))]
    idx = {v: i for i, v in enumerate(pool)}
    return pool, idx


def _escape_js_json(obj: object) -> str:
    payload = json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
    return payload.replace("</", "<\\/").replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")


def _build_shard_payload(
    shard_id: str,
    venue_code: str,
    shard_rows: List[dict],
    v_idx: Dict[str, int],
    s_idx: Dict[str, int],
    vt_idx: Dict[str, int],
    dt_idx: Dict[str, int],
    tp_idx: Dict[str, int],
    st_idx: Dict[str, int],
    pr_idx: Dict[str, int],
) -> bytes:
    raw_affs, af_idx = _intern_by_freq([r["aff"] for r in shard_rows])
    norm_affs, na_idx = _intern_by_freq([r["norm_aff"] for r in shard_rows])

    doi_split = []
    for r in shard_rows:
        d = r["doi"]
        if d.startswith("ieee:"):
            doi_split.append(("ieee:", d[5:]))
        elif "." in d:
            pref, suf = d.rsplit(".", 1)
            doi_split.append((pref + ".", suf))
        else:
            doi_split.append(("", d))
    doi_prefixes, dp_idx = _intern_by_freq([p for p, _ in doi_split])

    all_au = []
    for r in shard_rows:
        if r["authors"]:
            all_au.extend([a.strip() for a in r["authors"].split(";") if a.strip()])
    author_pool, au_idx = _intern_by_freq(all_au)
    publication_pool = list(dict.fromkeys(r["publication"] for r in shard_rows))
    pub_idx = {item: n for n, item in enumerate(publication_pool)}

    rows = []
    for r, (dp, ds) in zip(shard_rows, doi_split):
        au_ids = [au_idx[a.strip()] for a in r["authors"].split(";") if a.strip()] if r["authors"] else []
        rows.append([
            v_idx[r["venue"]],
            r["year"] - YEAR_MIN,
            s_idx[r["section"]],
            vt_idx[r["vol_type"]],
            dt_idx[r["doc_type"]],
            r["pages"],
            r["is_ea"],
            r["title"],
            au_ids,
            af_idx[r["aff"]],
            na_idx[r["norm_aff"]],
            tp_idx[r["topic"]],
            [st_idx[x] for x in r["subtags"]],
            [pr_idx[x] for x in r["process"]],
            dp_idx[dp],
            ds,
            r["arnumber"],
            pub_idx[r["publication"]],
        ])

    shard_obj = {
        "id": shard_id,
        "venue": venue_code,
        "authorsInterned": True,
        "rawAffs": raw_affs,
        "normAffs": norm_affs,
        "doiPrefixes": doi_prefixes,
        "authorPool": author_pool,
        "publicationPool": publication_pool,
        "rows": rows,
    }
    js_text = (
        f"/* Auto-generated shard {shard_id} ({venue_code}, {len(rows):,} rows) */\n"
        f"(function(g){{g.__PAPERS_SHARDS=g.__PAPERS_SHARDS||{{}};g.__PAPERS_SHARDS[{json.dumps(shard_id)}]="
        f"{_escape_js_json(shard_obj)};}})(window);\n"
    )
    return js_text.encode("utf-8")


def shard_parts(slug, rows, encode, target_bytes=SPLIT_TARGET_BYTES):
    """Partition descending rows using whole years. Configured windows keep their names."""
    windows = SHARD_YEAR_BUCKETS.get(slug)
    if windows:
        if any(lo > hi or (i and lo <= windows[i - 1][1]) for i, (lo, hi) in enumerate(windows)):
            raise ValueError(f"Overlapping or invalid frozen windows for {slug}")
        parts = [(lo, hi, [r for r in rows if lo <= r["year"] <= hi]) for lo, hi in windows]
        if sum(len(part) for _, _, part in parts) != len(rows):
            raise ValueError(f"Frozen windows do not cover all years for {slug}")
        parts = [(lo, hi, part) for lo, hi, part in reversed(parts) if part]
    else:
        full = encode(slug, rows)
        if len(full) <= target_bytes:
            return [(slug, rows, full)]

        def split(part, size):
            lo, hi = part[-1]["year"], part[0]["year"]
            if lo == hi or size <= target_bytes:
                return [(lo, hi, part)]
            mid = (lo + hi) // 2
            cut = next(i for i, row in enumerate(part) if row["year"] <= mid)
            result = []
            for sub in (part[:cut], part[cut:]):
                size = len(encode(f"{slug}_{sub[-1]['year']}_{sub[0]['year']}", sub))
                result.extend(split(sub, size))
            return result

        parts = split(rows, len(full))
    result = []
    for lo, hi, part in parts:
        sid = slug if len(parts) == 1 else f"{slug}_{lo}_{hi}"
        result.append((sid, part, encode(sid, part)))
    return result


def build_and_write_shards(
    records: List[dict],
    source_meta: List[dict],
    active_specs: List[dict],
    out_dir: Path,
) -> Tuple[dict, List[Tuple[str, int, int]]]:
    venues_order = [s["code"] for s in active_specs]
    venues, v_idx = _intern_by_freq([r["venue"] for r in records], venues_order)
    sections, s_idx = _intern_by_freq([r["section"] for r in records], ("annual", "tutorial"))
    topics, tp_idx = _intern_by_freq([r["topic"] for r in records], CANONICAL_TOPICS)
    vol_types, vt_idx = _intern_by_freq([r["vol_type"] for r in records])
    doc_types, dt_idx = _intern_by_freq([r["doc_type"] for r in records])

    all_st = [st for r in records for st in r["subtags"]]
    subtag_pool, st_idx = _intern_by_freq(all_st)

    all_pr = [pr for r in records for pr in r["process"]]
    proc_pool, pr_idx = _intern_by_freq(all_pr)

    # Group records by venue slug
    by_slug: Dict[str, List[dict]] = defaultdict(list)
    for r in records:
        by_slug[r["slug"]].append(r)

    venues_dir = out_dir / "venues"
    venues_dir.mkdir(parents=True, exist_ok=True)

    shard_entries = []
    written_files = set()
    shard_summary: List[Tuple[str, int, int]] = []

    for spec in sorted(active_specs, key=lambda x: x["priority"]):
        slug = spec["slug"]
        code = spec["code"]
        v_rows = by_slug.get(slug, [])
        if not v_rows:
            continue

        def encode(sid, part):
            return _build_shard_payload(sid, code, part, v_idx, s_idx, vt_idx, dt_idx, tp_idx, st_idx, pr_idx)

        for sid, sub_rows, sb in shard_parts(slug, v_rows, encode):
            if len(sb) > MAX_SHARD_BYTES:
                raise RuntimeError(
                    f"Shard {sid} size {len(sb):,} B exceeds hard ceiling {MAX_SHARD_BYTES:,} B!"
                )
            fpath = venues_dir / f"{sid}.js"
            fpath.write_bytes(sb)
            written_files.add(fpath.name)
            rel_path = f"data/venues/{sid}.js"
            shard_entries.append({
                "id": sid,
                "venue": code,
                "pack": spec.get("pack", "ic"),
                "yearRange": [sub_rows[-1]["year"], sub_rows[0]["year"]],
                "file": rel_path,
                "count": len(sub_rows),
                "bytes": len(sb),
                "priority": spec["priority"],
            })
            shard_summary.append((rel_path, len(sub_rows), len(sb)))

    # Clean up stale shard files in data/venues/
    for old in venues_dir.glob("*.js"):
        if old.name not in written_files:
            old.unlink()

    # Build lightweight manifest summary
    by_venue_meta = {}
    venue_meta_out = []
    venue_aliases = json.loads(SEARCH_RULES.read_text(encoding="utf-8"))["venueAliases"]
    for spec in active_specs:
        code = spec["code"]
        v_rows = by_slug.get(spec["slug"], [])
        yrs = [r["year"] for r in v_rows]
        annual_c = sum(1 for r in v_rows if r["section"] == "annual")
        tut_c = sum(1 for r in v_rows if r["section"] == "tutorial")
        ea_c = sum(r["is_ea"] for r in v_rows)
        tech_c = sum(1 for r in v_rows if r["section"] != "agenda" and r["doc_type"] not in NON_TECHNICAL_DOC_TYPES)
        by_venue_meta[code] = {
            "annual": annual_c,
            "agenda": len(v_rows) - annual_c - tut_c,
            "tutorial": tut_c,
            "total": len(v_rows),
            "earlyAccess": ea_c,
            "technical": tech_c,
            "omittedYears": spec["omittedYears"],
        }
        venue_meta_out.append({
            "code": code,
            "slug": spec["slug"],
            "pack": spec.get("pack", "ic"),
            "group": spec["group"],
            "label": spec["label"],
            "abbr": spec["abbr"],
            "fullName": spec["fullName"],
            "color": spec["color"],
            "aliases": venue_aliases.get(code, [code.lower()]),
            "doiPrefixes": sorted(set(spec.get("doiPrefixes", ())) | {
                match[0].lower() for r in v_rows
                if (match := re.match(r"10\.\d{4,9}/[A-Za-z][A-Za-z0-9_-]*\.", r["doi"]))
            }),
            "yearRange": [min(yrs), max(yrs)] if yrs else [YEAR_MIN, YEAR_MAX],
            "omittedYears": spec["omittedYears"],
            "note": spec["note"],
        })

    manifest = {
        "schemaVersion": "3.0",
        "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "packs": PACKS,
        "fields": [
            "v", "y", "s", "vt", "dt", "pg", "ea",
            "t", "au", "af", "na", "tp", "st", "pr", "dp", "ds", "arnumber", "publicationId",
        ],
        "publicationFields": ["volume", "issue", "publication_number", "is_number", "publication_date"],
        "related": {r["doi"]: r["related"] for r in records if r["related"]},
        "externalRecords": {r["doi"]: r["sourceUrl"] for r in records if r["sourceUrl"]},
        "agendaSlots": {r["doi"]: r["agendaSlot"] for r in records if r["agendaSlot"]},
        "candidateAffiliations": {r["doi"]: r["candidateAff"] for r in records if r["candidateAff"]},
        "venueMeta": venue_meta_out,
        "venues": venues,
        "sections": sections,
        "volTypes": vol_types,
        "docTypes": doc_types,
        "topics": topics,
        "subtags": subtag_pool,
        "procs": proc_pool,
        "meta": {
            "total": len(records),
            "annualTotal": sum(1 for r in records if r["section"] == "annual"),
            "tutorialTotal": sum(1 for r in records if r["section"] == "tutorial"),
            "earlyAccessTotal": sum(r["is_ea"] for r in records),
            "technicalTotal": sum(v["technical"] for v in by_venue_meta.values()),
            "agendaTotal": sum(v["agenda"] for v in by_venue_meta.values()),
            "publicationTotal": sum(v["annual"] + v["tutorial"] for v in by_venue_meta.values()),
            "yearMin": YEAR_MIN,
            "yearMax": YEAR_MAX,
            "yearBase": YEAR_MIN,
            "byVenue": by_venue_meta,
            "nonTechnicalDocTypes": sorted(NON_TECHNICAL_DOC_TYPES),
            "sources": source_meta,
        },
        "shards": shard_entries,
    }

    manifest_js = (
        f"/* Auto-generated manifest — IEEE IC & Microwave Paper Index (2000–2026, {len(records):,} rows across {len(active_specs)} venues) */\n"
        f"window.PAPERS_MANIFEST={_escape_js_json(manifest)};\n"
    ).encode("utf-8")

    manifest_path = out_dir / "manifest.js"
    manifest_path.write_bytes(manifest_js)
    return manifest, shard_summary


def generate_audit(records: List[dict], manifest: dict, shard_summary: List[Tuple[str, int, int]]) -> str:
    lines: List[str] = []
    lines.append("=== IEEE IC & Microwave Paper Index Audit ===")
    m = manifest["meta"]
    lines.append(
        f"Total records: {m['total']:,} | Programme: {m['agendaTotal']:,} | Technical: {m['technicalTotal']:,} | "
        f"Tutorials: {m['tutorialTotal']:,} | Early Access: {m['earlyAccessTotal']:,}"
    )
    lines.append(f"Venues ({len(manifest['venues'])}): {', '.join(manifest['venues'])}")
    lines.append(f"Topics ({len(manifest['topics'])}) | Subtags ({len(manifest['subtags'])}) | Procs ({len(manifest['procs'])})")
    lines.append("")

    lines.append("=== PER-VENUE BREAKDOWN ===")
    by_v_other = Counter()
    by_v_noaff = Counter()
    by_v_tech = Counter()
    for r in records:
        if r["topic"] == "其他/待归类":
            by_v_other[r["venue"]] += 1
        if r["section"] != "agenda" and r["doc_type"] not in NON_TECHNICAL_DOC_TYPES:
            by_v_tech[r["venue"]] += 1
            if r["norm_aff"] in ("未获取", "无署名（编辑部）", ""):
                by_v_noaff[r["venue"]] += 1

    for code in manifest["venues"]:
        bv = m["byVenue"][code]
        tot = bv["total"]
        oth = by_v_other[code]
        t_tot = by_v_tech[code]
        noaff = by_v_noaff[code]
        aff_pct = 100.0 * (t_tot - noaff) / t_tot if t_tot else 0.0
        lines.append(
            f"  {code:8s}: total={tot:6,} (tech={t_tot:6,}, tut={bv['tutorial']:3d}, ea={bv['earlyAccess']:3d}) | "
            f"other={oth:4d} ({100*oth/tot:4.1f}%) | tech_aff={aff_pct:5.1f}%"
        )
    lines.append("")

    lines.append("=== SHARD FILES ===")
    total_b = 0
    for rel, cnt, sz in shard_summary:
        total_b += sz
        lines.append(f"  {rel:30s}: {cnt:6,} rows | {sz:9,} B ({sz/1048576:.2f} MiB)")
    lines.append(f"  TOTAL SHARDS: {len(shard_summary)} files | {total_b:,} B ({total_b/1048576:.2f} MiB)")
    lines.append("")

    lines.append("=== TOPICS DISTRIBUTION ===")
    tp_cnt = Counter(r["topic"] for r in records)
    for t in CANONICAL_TOPICS:
        c = tp_cnt[t]
        lines.append(f"  {c:6,} ({100*c/len(records):4.1f}%)  {t}")
    lines.append("")

    lines.append("=== TOP 40 NORMALIZED AFFILIATIONS ===")
    na_cnt = Counter(r["norm_aff"] for r in records if r["norm_aff"] not in ("未获取", "无署名（编辑部）"))
    for name, c in na_cnt.most_common(40):
        lines.append(f"  {c:5,}  {name}")
    lines.append("")

    return "\n".join(lines) + "\n"


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")

    parser = argparse.ArgumentParser(description="Build sharded offline JS database from canonical JSONL files.")
    parser.add_argument("--input-dir", type=Path, default=DEFAULT_INPUT_DIR, help="Directory containing canonical *.jsonl files")
    parser.add_argument("--out-dir", type=Path, default=DEFAULT_OUT_DIR, help="Output data directory (writes manifest.js and venues/*.js)")
    parser.add_argument("--reclassify", action="store_true", help="Re-run unified 17-category topic_classifier_v2 across all venues")
    parser.add_argument("--audit", action="store_true", help="Print audit summary to stdout")
    parser.add_argument("--audit-out", type=Path, default=None, help="Write audit summary to file")
    args = parser.parse_args()

    reclassify_fn = None
    if args.reclassify:
        from topic_classifier_v2 import classify_title
        reclassify_fn = classify_title

    records, source_meta, active_specs = load_canonical_records(args.input_dir, reclassify_fn=reclassify_fn)
    manifest, shard_summary = build_and_write_shards(records, source_meta, active_specs, args.out_dir)

    tot_bytes = sum(sz for _, _, sz in shard_summary)
    print(
        f"Wrote {args.out_dir / 'manifest.js'} + {len(shard_summary)} shard(s)\n"
        f"  venues={len(active_specs)} | rows={len(records):,} | total_shards={tot_bytes/1048576:.2f} MiB | "
        f"subtags={len(manifest['subtags'])} | procs={len(manifest['procs'])}"
    )
    for rel, cnt, sz in shard_summary:
        print(f"    {rel:28s} {cnt:6,} rows  ({sz/1048576:.2f} MiB)")

    if args.audit or args.audit_out is not None:
        report = generate_audit(records, manifest, shard_summary)
        if args.audit_out is not None:
            args.audit_out.parent.mkdir(parents=True, exist_ok=True)
            args.audit_out.write_text(report, encoding="utf-8", newline="\n")
            print(f"Wrote audit report to {args.audit_out}")
        if args.audit:
            print(report)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
