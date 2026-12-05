#!/usr/bin/env python3
"""Build offline dataset `papers_data.js` for the IEEE Paper Explorer dashboard.

Covers ISSCC / CICC / JSSC (2000–2026) from the strictly READ-ONLY verified workbooks:
  - ISSCC 2000-2026论文总览_核验修订版.xlsx  (5,787 annual + 229 tutorial = 6,016)
  - CICC2000-2026论文总览_核验修订版.xlsx   (3,521 annual +  68 tutorial = 3,589)
  - JSSC 2000-2026论文总览_核验修订版.xlsx   (8,318 annual, incl. 128 Early Access in 2026)
  Grand total: 17,923 records.

Never modifies any `.xlsx` source file. Writes UTF-8 LF `papers_data.js` assigning
`window.PAPERS_DB = ...;` so local `file://` double-click opening and GitHub Pages
static hosting work identically without CORS issues.

Usage:
  python scripts/build_data.py --input-dir ./workbooks --output ./data/papers_data.js
  python scripts/build_data.py --audit
  python scripts/build_data.py --audit-out path/to/audit.txt
"""

from __future__ import annotations

import argparse
from collections import Counter, defaultdict
from datetime import datetime, timezone
import hashlib
import html
import json
from pathlib import Path
import re
import sys
import unicodedata
from typing import Dict, List, Optional, Sequence, Tuple

import openpyxl

# ---------------------------------------------------------------------------
# Paths & Expected Exact Counts
# ---------------------------------------------------------------------------

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_INPUT_DIR = REPO_ROOT / "workbooks"
DEFAULT_OUT = REPO_ROOT / "data" / "papers_data.js"

WORKBOOK_FILENAMES = (
    ("ISSCC", "ISSCC 2000-2026论文总览_核验修订版.xlsx"),
    ("CICC", "CICC2000-2026论文总览_核验修订版.xlsx"),
    ("JSSC", "JSSC 2000-2026论文总览_核验修订版.xlsx"),
)

EXPECTED_COUNTS = {
    ("ISSCC", "annual"): 5787,
    ("ISSCC", "tutorial"): 229,
    ("CICC", "annual"): 3521,
    ("CICC", "tutorial"): 68,
    ("JSSC", "annual"): 8318,
}
EXPECTED_TOTAL = 17923
EXPECTED_EA = 128
MAX_SINGLE_FILE_BYTES = int(4.5 * 1024 * 1024)  # 4,718,592 bytes (4.5 MiB)

YEAR_MIN = 2000
YEAR_MAX = 2026
YEARS = list(range(YEAR_MIN, YEAR_MAX + 1))

CANONICAL_TOPICS = (
    "ADC/DAC与数据转换",
    "PLL/DLL与时钟/频率合成",
    "高速IO/SerDes与收发链路",
    "存储器",
    "RF射频/功放/混频器",
    "滤波器",
    "电源管理/电压转换",
    "处理器/DSP/数字逻辑",
    "图像传感器/成像",
    "模拟电路基础",
    "传感器/MEMS/生物医疗",
    "器件/工艺/建模/可靠性",
    "编辑部/索引/更正/评论",
    "其他/待归类",
)

NON_TECHNICAL_DOC_TYPES = frozenset({
    "社论与导言",
    "更正与勘误",
    "评论与回复",
    "撤稿声明(Notice of Violation)",
})

# Upstream IEEE non-person author array artifacts (excluded only from topAuthors stats;
# verbatim `authors` field in every record is untouched).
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
    """Return case-preserved normalized title for regex matching (preserves GaN/SiC case)."""
    if not title:
        return ""
    s = html.unescape(str(title))
    s = unicodedata.normalize("NFKC", s)
    s = _HTML_TAG_RE.sub(" ", s)
    # Fix inline TeX micron notation e.g. ".18\mu\mathrm{m}$" -> "0.18um", "0.35-μhboxm" -> "0.35-um"
    s = _TEX_MU_M_RE.sub("um", s)
    s = re.sub(r"[uμµ]hboxm\b", "um", s)
    s = re.sub(r"(?<![0-9])\.(\d+)\s*(?:[uμµ]m)\b", r"0.\1um", s)
    s = _DASH_RE.sub("-", s)
    # Strip leading ISSCC session paper number like "14.1 " or "24.10 "
    s = re.sub(r"^\s*\d{1,2}\.\d{1,2}\s+(?=[A-Za-z0-9\"'(])", "", s)
    # Preserve Greek delta/sigma as ASCII words while keeping case elsewhere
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
# Process Node & Technology Family Extraction (strict, zero optical-wavelength leaks)
# ---------------------------------------------------------------------------

# Canonical silicon process node allowlist (in nanometers).
# Optical wavelengths (400-1600nm, e.g. 635/700/830/850/905/940/1000/1310/1400/1550nm)
# are completely absent from this allowlist AND additionally blocked by context rules.
_NM_NODE_ALLOWLIST = {
    2, 3, 4, 5, 6, 7, 8, 10, 12, 14, 15, 16, 18, 19, 20, 22, 24, 28,
    30, 32, 34, 40, 45, 50, 55, 56, 65, 70, 80, 90, 110, 120, 130, 150, 180, 250, 350,
}

# Only map canonical µm process nodes to unified nm labels.
_UM_TO_NM = {
    "0.1": 100,
    "0.10": 100,
    "0.11": 110,
    "0.12": 120,
    "0.13": 130,
    "0.14": 140,
    "0.15": 150,
    "0.153": 150,
    "0.16": 160,
    "0.18": 180,
    "0.2": 200,
    "0.20": 200,
    "0.22": 220,
    "0.24": 240,
    "0.25": 250,
    "0.3": 300,
    "0.30": 300,
    "0.35": 350,
    "0.4": 400,
    "0.40": 400,
    "0.5": 500,
    "0.50": 500,
    "0.6": 600,
    "0.60": 600,
    "0.8": 800,
    "0.80": 800,
}

# Canonical display bucket mapping (collapse rare memory-only intermediate nodes only
# if desired; here we emit the clean exact nodes requested + common IEEE nodes >= 3 hits).
_PRIMARY_NM_NODES = {
    2, 3, 4, 5, 6, 7, 8, 10, 12, 14, 16, 20, 22, 28, 32, 40, 45, 55, 65, 90,
    110, 120, 130, 150, 180, 250, 350, 500, 600, 800,
}

_NM_TOKEN_RE = re.compile(r"(?<![A-Za-z0-9.])(\d+(?:\.\d+)?)\s*-?\s*nm\b", re.I)
_UM_TOKEN_RE = re.compile(r"(?<![A-Za-z0-9.])(0\.\d+)\s*-?\s*[uμµ]m\b", re.I)

# Negative trailing context: optical wavelengths, displacement/resolution, pixel pitch, area, etc.
_NON_NODE_AFTER_RE = re.compile(
    r"^\s*-?\s*(?:"
    r"wavelengths?|spectral|optical\s+(?:band|range|window|spectrum)|band\b|laser|leds?|light|"
    r"resolutions?|precisions?|accurac(?:y|ies)|rms|errors?|noise|jitter|shifts?|drifts?|"
    r"pitches?|pixels?|thick(?:ness)?|spacings?|steps?|diameters?|radi(?:us|i)|gaps?|widths?|"
    r"displacements?|range\b|deflections?|cells?\s+area|²|\^2|2\b|x\s*\d|×\s*\d|unit\s+pixels?|"
    r"full-?depth|trench|sub-?pixels?|backside|micro-?bumps?|bumps?|pads?|vias?|lines?\s+width|"
    r"bond|pitch-?matched|concentration|molar"
    r")",
    re.I,
)
_OPTICAL_BEFORE_RE = re.compile(
    r"(?:wavelength|spectral|at|from|of|\d+\s*/\s*)\s*$",
    re.I,
)
_UM_PROCESS_CTX_RE = re.compile(
    r"\b(?:cmos|bicmos|bcd|bcdmos|soi|fd-?soi|sige|gaas|inp|gan|hemt|hbt|dhbt|mosfet|process|"
    r"technology|technologies|foundry|digital\s+process|standard|bulk|triple-?well|high-?voltage|"
    r"hv|epi|flash|sram|dram|fram|mram|pram|rram|reram|nand|nor|sti|nvm|rom|embedded|logic|"
    r"copper|cu|metal|dpdm|poly|dm|dmos|ldmos|jfet|fet|tft)\b",
    re.I,
)

# Technology families (ordered cleanly; case-sensitive where required!)
_PROC_FAMILY_RULES: Sequence[Tuple[str, re.Pattern, Optional[re.Pattern]]] = (
    ("FinFET", re.compile(r"\bfinfets?\b", re.I), None),
    ("GAA", re.compile(r"\b(?:GAA|GAAFETs?|GAA-NS|gate-all-around|nanosheets?)\b", re.I), None),
    (
        "FD-SOI",
        re.compile(r"\b(?:fd-?soi|utbb[\-\s]?soi|etsoi|fully[- ]depleted\s+(?:extremely\s+thin\s+)?soi)\b", re.I),
        None,
    ),
    (
        "SOI",
        re.compile(r"\b(?:pd-?soi|soi|silicon-on-insulator|gan-on-soi|rf-?soi|sos\s+cmos|silicon-on-sapphire)\b", re.I),
        None,
    ),
    ("BCD", re.compile(r"\b(?:bcd|bcdmos|bipolar-cmos-dmos)\b", re.I), None),
    # Case-sensitive GaN (excludes all-caps GAN neural-network accelerators!)
    (
        "GaN",
        re.compile(r"\b(?:GaN|AlGaN|InGaN)(?:[-/](?:on[-/])?(?:Si|SiC|SOI|HEMTs?|FETs?|ICs?))?\b"),
        re.compile(r"\bgenerative\s+adversarial\b", re.I),
    ),
    # Case-sensitive SiC (excludes all-caps SIC = Self-Interference Cancellation!)
    (
        "SiC",
        re.compile(r"\b(?:(?:\dH-)?SiC|silicon\s+carbide)\b"),
        re.compile(r"\bself-?interference\s+cancellation\b", re.I),
    ),
    ("SiGe", re.compile(r"\bSiGe\b"), None),
    ("BiCMOS", re.compile(r"\bbicmos\b", re.I), None),
    ("GaAs", re.compile(r"\b(?:GaAs|InGaAs|AlGaAs)\b"), None),
    ("InP", re.compile(r"\bInP\b"), None),
    ("LDMOS / HV", re.compile(r"\b(?:ldmos|hv-?cmos|high-?voltage\s+cmos|dmos)\b", re.I), None),
    ("CMOS", re.compile(r"\b(?:cmos|rf-?cmos|rfcmos|cryo-?cmos|hv-?cmos|bcdmos)\b", re.I), None),
)


def extract_process(title: str, doc_type: str) -> List[str]:
    """Extract canonical silicon process nodes and technology families from title."""
    if doc_type in NON_TECHNICAL_DOC_TYPES:
        return []
    s = normalize_for_match(title)
    if not s:
        return []

    found_nodes: List[int] = []
    seen_nodes = set()

    # 1. Explicit nm tokens
    for m in _NM_TOKEN_RE.finditer(s):
        num_str = m.group(1)
        if "." in num_str:
            continue  # reject 0.6nm resolution, 0.18nm IEEE typo, etc.
        val = int(num_str)
        if val not in _PRIMARY_NM_NODES:
            continue
        after = s[m.end(): m.end() + 40]
        before = s[max(0, m.start() - 32): m.start()]
        if _NON_NODE_AFTER_RE.search(after):
            continue
        if _OPTICAL_BEFORE_RE.search(before):
            # Allow "at 28nm" only if process keyword follows, reject "at 600/700nm"
            if re.search(r"\d+\s*/\s*$", before) or re.search(r"wavelength|spectral", before, re.I):
                continue
        # Reject wavelength ranges like "500-to-830nm" (and 500nm alone in optical context)
        if val >= 500 and re.search(r"\b(?:optical|wavelength|spectrometer|fluorescence|photodiode|ppg|laser|led|photon)\b", s, re.I):
            continue
        # Reject sub-50nm displacement/resolution in sensor titles without process keyword nearby
        if re.search(r"\b(?:wavelength|displacement|surface\s+roughness)\b", s[max(0, m.start() - 30): m.end() + 30], re.I):
            continue
        if val not in seen_nodes:
            seen_nodes.add(val)
            found_nodes.append(val)

    # 2. Explicit 0.x µm tokens mapped to canonical nm (e.g. 0.13µm -> 130nm, 0.18µm -> 180nm)
    for m in _UM_TOKEN_RE.finditer(s):
        raw_num = m.group(1)
        val = _UM_TO_NM.get(raw_num)
        if val is None or val not in _PRIMARY_NM_NODES:
            continue
        after = s[m.end(): m.end() + 40]
        if _NON_NODE_AFTER_RE.search(after):
            continue
        # For >= 0.4µm (e.g. 0.5µm, 0.6µm, 0.8µm), require a process context word within title
        # so image-sensor sub-micron pixel sizes (e.g. "0.5µm-pitch") never leak!
        if val >= 400:
            local = s[max(0, m.start() - 25): m.end() + 45]
            if re.search(r"\b(?:pixel|pitch|photodiode|trench|diode|cell\s+size|mpixel|megapixel)\b", local, re.I):
                continue
            if not _UM_PROCESS_CTX_RE.search(local):
                continue
        if val not in seen_nodes:
            seen_nodes.add(val)
            found_nodes.append(val)

    # Sort numeric nodes ascending (e.g. 3nm before 6nm)
    out = [f"{n}nm" for n in sorted(found_nodes)]

    # 3. Technology family keywords
    has_fdsoi = False
    for label, rx, neg_rx in _PROC_FAMILY_RULES:
        if label == "SOI" and has_fdsoi:
            # Avoid emitting redundant generic SOI when FD-SOI is explicitly present
            # unless a second distinct non-FD SOI appears (e.g. GaN-on-SOI)
            if not re.search(r"\b(?:pd-?soi|gan-on-soi|rf-?soi)\b", s, re.I):
                continue
        if rx.search(s):
            if neg_rx is not None and neg_rx.search(s):
                continue
            if label == "CMOS":
                # Keep CMOS when explicitly present (not already implied only via bcdmos)
                if not re.search(r"\b(?:cmos|rf-?cmos|rfcmos|cryo-?cmos|hv-?cmos)\b", s, re.I):
                    continue
            if label == "FD-SOI":
                has_fdsoi = True
            out.append(label)

    return out


# ---------------------------------------------------------------------------
# Fine-grained IC Sub-tags (41 canonical tags, word-boundary-safe, audited)
# ---------------------------------------------------------------------------

def _rx(pattern: str, flags: int = re.I) -> re.Pattern:
    return re.compile(pattern, flags)


# Tuple: (label, positive_patterns, optional_negative_pattern)
SUBTAG_RULES: Sequence[Tuple[str, Sequence[re.Pattern], Optional[re.Pattern]]] = (
    # --- Power Management / Analog / WPT ---
    (
        "WPT / 无线供电",
        (
            _rx(r"\bwireless\s+power(?!\s+amplifier)(?:\s+(?:transfer|transmission|delivery|receiver|transmitter|rx|tx|link|and\s+data|charging|harvesting|supply|system|ic|soc))?\b"),
            _rx(r"\b(?:wpt|ipt|inductive\s+power(?:\s+(?:transfer|link|delivery|receiver|transmission))?|resonant\s+wireless\s+power|wireless\s+charging|wireless\s+battery\s+charg\w*|inductive\s+(?:charging|telemetry|link\s+power)|capacitive\s+power\s+transfer|acoustic\s+power\s+transfer|ultrasonic\s+power\s+(?:transfer|delivery|receiver|link)|wireless\s+power\s+and\s+data|simultaneous\s+wireless\s+information\s+and\s+power|swipt|qi[- ]compliant)\b"),
            _rx(r"\bremotely[- ]powered\b|\bwirelessly[- ]powered\b|\binductively[- ]powered\b|\bultrasonically[- ]powered\b"),
        ),
        None,
    ),
    (
        "Rectifier / 整流器",
        (
            _rx(r"\b(?:rectifiers?|rectifying|rectification|ac[\-/]dc\s+(?:converters?|power)|ac-to-dc|sshi|sshc|s-?sshi|p-?sshi|sece|bias-?flip|flipping-?capacitor\s+rectifier|regulating\s+rectifier|active\s+rectifier|synchronous\s+rectifier|reconfigurable\s+resonant\s+regulating|r3\s+rectifier|voltage\s+doubler\s+rectifier)\b"),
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
            _rx(r"\b(?:op-?amps?|opamps?|operational\s+amplifiers?|otas?|operational\s+transconductance\s+amplifiers?|instrumentation\s+amplifiers?|in-?amps?|ias?\s+with\s+chopper|chopper(?:-stabilized)?\s+(?:amplifiers?|op-?amps?|otas?|instrumentation)|auto-?zero(?:ing)?\s+(?:amplifiers?|op-?amps?)|ring\s+amplifiers?|ringamps?|current-?sense\s+amplifiers?|programmable-?gain\s+amplifiers?|pgas?|variable-?gain\s+amplifiers?|unity-?gain\s+buffers?|reference\s+buffers?|input\s+buffers?|analog\s+buffers?|rail-?to-?rail\s+(?:op-?amps?|amplifiers?|buffers?)|class-?ab\s+(?:op-?amps?|otas?|buffers?|amplifiers?)|miller[- ]compensated)\b"),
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
            _rx(r"\b(?:vcos?|dcos?|ncos?|qvcos?|rtwos?|oscillators?|crystal\s+oscillators?|xo\b|tcxo|vcxo|mems\s+oscillators?|lc-?vco|ring-?vco|ring\s+oscillators?|relaxation\s+oscillators?|harmonic\s+oscillators?|colpitts|class-[cf]\s+(?:vco|oscillator)|vco-?based|rc\s+timers?|wake-?up\s+timers?|injection-?locked\s+(?:oscillator|ring|frequency\s+(?:divider|multiplier)))\b"),
        ),
        None,
    ),
    # --- Wireline / High-Speed IO / Optical ---
    (
        "SerDes / 高速链路",
        (
            _rx(r"\b(?:serdes|wireline|backplane|serial[\-\s]+links?|high[\-\s]?speed\s+(?:i/?o|links?|serial|transceivers?|receivers?|transmitters?|interconnects?)|cdrs?|clock[\-\s]+and[\-\s]+data[\-\s]+recovery|clock-?data\s+recovery|serializers?|deserializers?|die-?to-?die|d2d|ucie|chip-?to-?chip|pcie|pci\s+express|ethernet|10gbase|100gbe|200gbe|400gbe|800gbe|usb\s*[234]|hdmi|displayport|sata|mipi|lvds|sonet|sdh|ddr[2345]?\s+(?:phy|interface|i/?o|rx|tx|transceiver|receiver)|lpddr[3456]?x?\s+(?:phy|interface|i/?o)|gddr[34567]?\s+(?:phy|interface|i/?o)|hbm\d?[e]?\s+(?:phy|interface|i/?o|dq)|xgs-?pon|gpon|prbs|baud-?rate)\b"),
        ),
        None,
    ),
    (
        "PAM4 / 均衡",
        (
            _rx(r"\b(?:pam[\-\s]?[3468]|4-?pam|8-?pam|nrz|duobinary|discrete\s+multitone|dmt\s+(?:wireline|transceiver|receiver|transmitter|link)|ffe\b|dfe\b|ctle\b|mlse\b|feed[\-\s]?forward\s+equaliz\w*|decision[\-\s]?feedback\s+equaliz\w*|continuous[\-\s]?time\s+linear\s+equaliz\w*|linear\s+equaliz\w*|adaptive\s+equaliz\w*|equalizers?|equalization|pre-?emphasis|de-?emphasis)\b"),
        ),
        None,
    ),
    (
        "光互连 / Photonics",
        (
            _rx(r"\b(?:optical\s+(?:receivers?|transmitters?|transceivers?|links?|interconnects?|engines?|routers?|networks?|modulators?|communication|coherent|front-?ends?|transponders?|fiber|wireless)|silicon\s+photonics|siph\b|photonic(?:s)?(?:\s+(?:interposers?|links?|transceivers?|routers?|switches?|i/?o|ics?|integrated|dac|adc|computing|processors?|accelerator))?|co-?packaged\s+optics|cpo\b|electro-?optical|opto-?electronic\w*|fiber-?optic\w*|vcsel\w*|mach-?zehnder|mzm\b|microring\s+modulator|mrm\b|ring-?resonator|tfln|laser\s+drivers?|photoreceivers?|lightwave|wdm\b|dwdm\b|pam-?4\s+optical|coherent\s+optical|epon\b|gpon\b|xgs-?pon\b|burst-?mode\s+tia)\b"),
            # Include TIA only when optical / multi-Gb/s / >=10-GHz high-speed link context applies
            _rx(r"\b(?:transimpedance\s+amplifiers?|tias?)\b"),
        ),
        None,
    ),
    # --- RF / mmWave / THz / Wireless ---
    (
        "PA 功放",
        (
            _rx(r"\b(?:power\s+amplifiers?|rf\s+pas?|mm-?wave\s+pas?|cmos\s+pas?|sige\s+pas?|gan\s+pas?|gaas\s+pas?|inp\s+pas?|digital\s+pas?|dpas?|scpas?|sfcpas?|switched[\-\s]?capacitor\s+pas?|doherty(?:\s+pa|\s+power|\s+transmitter|\s+amplifier)?|outphasing|chireix|class-?(?:e|f|f-1|j|e/f|ab|d-1|g|h)\s+(?:rf\s+|mm-?wave\s+|cmos\s+|gan\s+|sige\s+|doherty\s+|polar\s+|digital\s+|switching\s+|linear\s+)?(?:pas?|power\s+amplifiers?)|load-?modulated\s+(?:pa|power\s+amplifier|balanced)|envelope[- ]tracking\s+(?:pa|power\s+amplifier)|dpd\b|digital\s+pre-?distortion|watt-?class\s+pa)\b"),
            _rx(r"\bPAs?\b(?=\s+(?:in|for|with|using|at|delivering|achieving|with|,|$))", 0),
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
            _rx(r"\b(?:mixers?|mixer[\-\s]?first|down[\-\s]?converters?|up[\-\s]?converters?|n[\-\s]?path\s+(?:filter|receiver|mixer|front-?end)|rf\s+(?:transceivers?|receivers?|transmitters?|front[\-\s]?ends?|ics?)|rfics?|wireless\s+(?:transceivers?|receivers?|transmitters?)|direct[\-\s]?conversion\s+(?:receivers?|transceivers?|transmitters?)|superheterodyne|low[\-\s]?if\s+(?:receivers?|transceivers?)|zero[\-\s]?if|polar\s+(?:transmitters?|modulators?)|cartesian\s+(?:transmitters?|modulators?)|full[\-\s]?duplex\s+(?:transceivers?|receivers?|radios?|front-?ends?)|self[\-\s]?interference\s+cancellation|wake[\-\s]?up\s+(?:receivers?|radios?)|wurx\b|super[\-\s]?regenerative|backscatter(?:ing)?|software[\-\s]?defined\s+radios?|saw[\-\s]?less|baluns?|duplexers?|circulators?|t/r\s+switch(?:es)?)\b"),
        ),
        None,
    ),
    (
        "毫米波 / mmWave",
        (
            _rx(r"\b(?:mm[\-\s]?wave|millimeter[\-\s]?wave|millimetre[\-\s]?wave|ka[\-\s]?band|q[\-\s]?band|v[\-\s]?band|e[\-\s]?band|w[\-\s]?band|60[\-\s]?ghz|28[\-\s]?ghz|39[\-\s]?ghz|77[\-\s]?ghz|79[\-\s]?ghz|94[\-\s]?ghz|24[\-\s]?ghz)\b"),
            # Explicit numeric frequency 24-109 GHz (excluding Gb/s, etc.)
            _rx(r"(?<![0-9.])(?:2[4-9]|[3-9]\d|10\d)(?:\.\d+)?\s*-?\s*ghz\b"),
        ),
        None,
    ),
    (
        "太赫兹 / Sub-THz",
        (
            _rx(r"\b(?:sub[\-\s]?thz|thz|terahertz|d[\-\s]?band|g[\-\s]?band|j[\-\s]?band|h[\-\s]?band)\b"),
            # Explicit numeric frequency >= 110 GHz (e.g. 120-GHz, 140GHz, 240GHz, 300 GHz)
            _rx(r"(?<![0-9.])(?:1[1-9]\d|[2-9]\d\d)(?:\.\d+)?\s*-?\s*ghz\b"),
        ),
        _rx(r"\bthz/s\b"),
    ),
    (
        "相控阵 / 波束成形",
        (
            _rx(r"\b(?:phased[\-\s]?arrays?|beam[\-\s]?form(?:er|ers|ing)|beam[\-\s]?steer(?:ing|able)|phase[\-\s]?shifters?|true[\-\s]?time[\-\s]?delay|ttd\b|butler\s+matrix|mimo\s+(?:array|beamform|transceiver|receiver|transmitter|phased)|massive\s+mimo|spatial\s+notch|angle-?of-?arrival|aoa\b|reflectarrays?|metasurface|radiator\s+arrays?|active\s+antenna\s+arrays?)\b"),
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
    # --- Memory & Computing ---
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
            _rx(r"\b(?:drams?|sdrams?|edrams?|ddr[12345]\b|lpddr[123456]?x?\b|gddr[234567]?x?\b|hbm\d?[e]?\b|high[\-\s]?bandwidth\s+memory|1t1c\s+dram|gain[\-\s]?cell\s+(?:edram|embedded\s+dram|memory)|3d[\-\s]?stacked\s+dram|mobile\s+dram|graphics\s+dram|rambus\s+dram|rdram|ddr\s+(?:phy|memory|controller|receiver|transmitter|interface|dll|i/?o))\b"),
        ),
        _rx(r"\bhbm\s+esd\b|\bhuman[\-\s]body[\-\s]model\b"),
    ),
    (
        "NVM / RRAM / MRAM / Flash",
        (
            _rx(r"\b(?:nvms?|non[\-\s]?volatile\s+memor(?:y|ies)|rrams?|rerams?|resistive\s+ram|mrams?|stt[\-\s]?mrams?|sot[\-\s]?mrams?|magnetoresistive\s+ram|pcms?\s+(?:memory|macro|array|chip)|pcrams?|prams?|phase[\-\s]?change\s+(?:memory|ram)|frams?|ferams?|ferroelectric\s+(?:ram|memory|fet)|fefets?|nand\s+flash|nor\s+flash|3-?d\s+nand|v-?nand|tlc\s+nand|qlc\s+nand|mlc\s+(?:nand|flash)|flash\s+memor(?:y|ies)|eeproms?|eproms?|otp[\-\s]?(?:rom|memory|macro)|mtp\s+(?:memory|nvm)|efuses?|anti-?fuse|memrist\w*|spin-?transfer\s+torque|mtj\b|solid-?state\s+drives?|ssds?)\b"),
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
            _rx(r"\b(?:neural\s+(?:networks?|processing\s+units?|processors?|accelerators?|engines?|inference|training)|deep\s+(?:learning|neural)|machine\s+learning|npus?|tpus?|cnns?\b|dnns?\b|gnns?\b|rnns?\b|snns?\b|bnn\b|spiking\s+neural|transformers?\s+(?:accelerator|processor|inference|engine|decoder)|llm(?:s)?\b|large\s+language\s+model|diffusion\s+(?:model\s+)?(?:accelerator|processor)|generative\s+ai|ai\s+(?:accelerator|processor|chip|engine|inference|training|edge|compute|core|soc|workloads?|applications?|supercycle)|neuromorphic|systolic\s+array|tensor\s+(?:core|processor|accelerator)|mac\s+array|gaussian\s+splatting|nerf\b|point-?cloud|vision\s+transformer|vit\b|attention\s+accelerator|keyword[\-\s]spotting|speech\s+recognition|object\s+detection|gan\s+accelerator|reinforcement\s+learning|hyperdimensional\s+computing|ising\s+(?:machine|chip|solver|processor)|annealing\s+processor|in-?sensor\s+computing|in-?pixel\s+computing)\b"),
            _rx(r"\bAI[- ](?:enabled|assisted|driven|based|optimized|accelerator|processor|inference)\b", 0),
        ),
        None,
    ),
    (
        "CPU / RISC-V / DSP",
        (
            _rx(r"\b(?:cpus?|microprocessors?|multiprocessors?|risc[\-\s]?v|risc\b|x86\b|arm\s+(?:core|processor|cpu|cortex)|cortex-?[amrx]\d+|superscalar|out-?of-?order|vliw\b|simd\b|dsps?|digital\s+signal\s+processors?|microcontrollers?|mcus?|gpus?|graphics\s+processors?|dpus?|fpgas?|cgras?|coarse-?grained\s+reconfigurable|multi-?core\s+(?:processor|cpu|soc|dsp)|many-?core|\d+-core\s+(?:processor|cpu|soc|risc|server|x86|arm|dsp|accelerator)|network[\-\s]on[\-\s]chips?|nocs?|server\s+processors?|mobile\s+(?:processors?|socs?)|baseband\s+processors?|video\s+(?:decoders?|encoders?|codecs?|processors?)|hevc|h\.?26[45]|av1\b|ldpc\s+decod\w*|polar\s+(?:code\s+)?decod\w*|viterbi|turbo\s+decod\w*|fft\s+processor)\b"),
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
    # --- Specialty Process / Emerging ---
    (
        "GaN / SiC / 高压",
        (
            _rx(r"\b(?:GaN|AlGaN|(?:\dH-)?SiC|silicon\s+carbide)\b", 0),
            _rx(r"\b(?:bcd|bcdmos|bipolar-cmos-dmos|ldmos|hv[\-\s]?cmos|igbt|high[\-\s]?voltage\s+(?:cmos|driver|gate\s+driver|converter|regulator|buck|boost|switch|level[\-\s]?shifter|pulser|stimulator|amplifier|interface|isolated|charge\s+pump|transmitter|power)|isolated\s+(?:gate\s+driver|dc-?dc|power|converter)|galvanic\s+isolation|digital\s+isolator|gate\s+drivers?|half[\-\s]?bridge\s+(?:gan|sic|driver|power\s+stage)|48[\-\s]?v\s+(?:to|bus|dc|buck|hybrid|converter|automotive)|600[\-\s]?v|650[\-\s]?v|1200[\-\s]?v|100[\-\s]?v|200[\-\s]?v|400[\-\s]?v|ac\s+mains|offline\s+(?:flyback|converter|led|ac-dc)|cmti\b|common-?mode\s+transient\s+immunity)\b"),
        ),
        _rx(r"\b(?:generative\s+adversarial|self-?interference\s+cancellation)\b"),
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
            _rx(r"\b(?:chiplets?|3[\-\s]?d[\-\s]?ic|3dic\b|2\.5[\-\s]?d\b|3[\-\s]?d[\-\s]?(?:integration|integrated|stack(?:ed|ing)|packaging|interconnect|wafer|hybrid\s+bonding|heterogeneous|die[\-\s]stack)|three[\-\s]?dimensional\s+(?:integration|stacked|ic)|tsvs?\b|through[\-\s]?silicon\s+(?:via|interconnect)|silicon\s+interposers?|organic\s+interposers?|interposer|hybrid\s+bonding|wafer[\-\s]?to[\-\s]?wafer|die[\-\s]?to[\-\s]?wafer|face[\-\s]?to[\-\s]?face|f2f\b|co-?packaged|multi[\-\s]?die|multi[\-\s]?chiplet|heterogeneous\s+integration|system[\-\s]?in[\-\s]?package|sip\b|wafer[\-\s]?level\s+packaging|fan[\-\s]?out|cowos|emib|foveros|ucie\b|bunch\s+of\s+wires|bow\b|backside\s+power\s+delivery|bspdn|micro[\-\s]?bumps?|flip[\-\s]?chip|antenna[\-\s]?in[\-\s]?package|aip\b|on[\-\s]?package)\b"),
        ),
        _rx(r"\b(?:3d\s+(?:nand|v-?nand|camera|imaging|image|depth|ranging|lidar|radar|tof|vision|graphics|rendering|audio|sound|surgical|ultrasound|slam|point\s+cloud|printing|printed|gesture|tracking|reconstruction|magnetic|hall|pose))\b"),
    ),
)

# Careful: in "Chiplet / 3D-IC / 封装", a paper titled "A 3D-Stacked CMOS Image Sensor for 3D Depth Imaging"
# shouldn't be suppressed just because it says "3D Depth" elsewhere! So only block if no explicit
# packaging/stacking keyword matched. We handle that cleanly by simply NOT triggering on bare "3D",
# only on explicit "3D-IC / 3D-stacked / 3D integration / 3D packaging / TSV / chiplet / interposer".
# Let's override its negative regex to None because positive regex is already strict!
SUBTAG_RULES = tuple(
    (lbl, pos, None if lbl == "Chiplet / 3D-IC / 封装" else neg)
    for lbl, pos, neg in SUBTAG_RULES
)


def extract_subtags(title: str, doc_type: str) -> List[str]:
    """Return list of matched fine-grained IC sub-tags for a technical paper title."""
    if doc_type in NON_TECHNICAL_DOC_TYPES:
        return []
    s = normalize_for_match(title)
    if not s:
        return []
    hits: List[str] = []
    for label, pos_list, neg in SUBTAG_RULES:
        if any(p.search(s) for p in pos_list):
            if neg is not None and neg.search(s):
                # Special check for 低温/量子: "4K video" shouldn't block if "cryo" or "qubit" is also in title
                if label == "低温 / 量子" and re.search(
                    r"\b(?:cryo|qubit|quantum\s+(?:comput|control|readout|processor|dot|bit)|superconducting|trapped-?ion|millikelvin)\b",
                    s,
                    re.I,
                ):
                    hits.append(label)
                # Special check for Buck/Boost/DC-DC: "gain-boosted" shouldn't block if "buck" or "dc-dc" is also in title
                elif label == "Buck / Boost / DC-DC" and re.search(
                    r"\b(?:buck|dc[\-/]dc|dc-to-dc|step-?down|step-?up|flyback|sepic|fivr|ivr|switching\s+(?:converter|regulator)|battery\s+charger|supply\s+modulator|pfc)\b",
                    s,
                    re.I,
                ):
                    hits.append(label)
                # Special check for SC / 混合转换器: "charge-pump PLL" shouldn't block explicit "switched-capacitor converter"
                elif label == "SC / 混合转换器" and re.search(
                    r"\b(?:switched[\-\s]?capacitor\s+(?:dc[\-/]dc|power|voltage\s+)?(?:converter|regulator)|scvr|flying[\-\s]?capacitor|dickson|fibonacci|hybrid\s+(?:buck|boost|dc[\-/]dc|converter|regulator))\b",
                    s,
                    re.I,
                ):
                    hits.append(label)
                # Special check for DRAM / HBM: "HBM ESD" shouldn't block "DRAM"
                elif label == "DRAM / HBM" and re.search(r"\b(?:drams?|sdrams?|edrams?|ddr[2345]|lpddr|gddr)\b", s, re.I):
                    hits.append(label)
                # Special check for 安全 / 加密 / PUF:
                elif label == "安全 / 加密 / PUF" and re.search(r"\b(?:pufs?|trngs?|aes|rsa|sha|pqc|crypto|side-?channel|hardware\s+security|encryption)\b", s, re.I):
                    hits.append(label)
                continue
            # Special disambiguation for `4K` / `3K` in 低温/量子: require temperature context (4K CMOS/operation/cryo/etc., not "4K-point" / "4K MAC" / "4K SRAM" / "4K display")
            if label == "低温 / 量子":
                has_strong = re.search(
                    r"\b(?:cryo[\-\s]?cmos|cryogenic|4\.2[\-\s]?k|10[\-\s]?mk|100[\-\s]?mk|millikelvin|sub-?kelvin|quantum|qubits?|transmon|superconducting|rsfq|sfq|josephson|trapped[\-\s]?ion|dilution\s+refrigerator|nv[\-\s]?center)\b",
                    s,
                    re.I,
                )
                if not has_strong:
                    # Only matched bare 3K/4K — require temperature context like "at 4K", "4K-to-300K", "4 K operation"
                    if not re.search(r"(?:\bat\s+[34]\s*K\b|[34]\s*K[\-\s]?(?:to|-|–)\s*\d+\s*K\b|\b300\s*K\b|\b77\s*K\b|\b[34]\s*K\s+(?:cmos|operat|temp|environment|stage|lna|vco|pll|adc|dac|sram|dram|mux|driver|controller|receiver|amplifier|reference|oscillator|bandgap))", s):
                        continue
            # Special disambiguation for `boost` alone in Buck / Boost / DC-DC
            if label == "Buck / Boost / DC-DC":
                has_non_boost = re.search(
                    r"\b(?:buck|flyback|sepic|cuk|llc|forward\s+converter|step-?down|step-?up|dc[\-/]dc|dc-to-dc|fivr|ivr|integrated\s+voltage\s+regulator|switching\s+(?:voltage\s+)?(?:regulator|converter)|pwm\s+(?:dc-?dc|converter|regulator)|pfm\s+(?:dc-?dc|converter|regulator)|hysteretic\s+(?:buck|converter|regulator)|(?:12|24|48)\s*v-?to-|inductive\s+(?:dc-?dc|converter)|envelope[- ]tracking\s+(?:supply|modulator|converter)|supply\s+modulator|battery\s+charger|power\s+factor\s+correction|\bpfc\b)\b",
                    s,
                    re.I,
                )
                if not has_non_boost:
                    # Only matched `boost` — require power-converter context around `boost`
                    if not re.search(
                        r"\b(?:boost\s+(?:dc[\-/]dc|power|voltage|switched|hybrid|resonant|sc|charge|led|solar|energy|mppt|inductive|single-inductor|dual|multi|current|pfm|pwm|dcm|ccm|synchronous)?\s*(?:converters?|regulators?|chargers?|drivers?|stages?|harvesters?|rectifiers?|inverters?)|(?:dc[\-/]dc|synchronous|inductive|hybrid|single-inductor|hysteretic|pwm|pfm|cold-?start|self-?starting|voltage|power|energy-?harvesting)\s+boost|buck[\-\s]?boost|boost[\-\s]?buck)\b",
                        s,
                        re.I,
                    ):
                        continue
            # Disambiguate OTA = Over-The-Air (RF/beamforming) vs Operational Transconductance Amplifier
            if label == "运放 / 缓冲器":
                if re.search(r"\botas?\b", s, re.I) and not re.search(
                    r"\b(?:op-?amps?|opamps?|operational\s+(?:amplifiers?|transconductance)|instrumentation\s+amplifiers?|in-?amps?|chopper|auto-?zero|ring\s+amplifiers?|ringamps?|current-?sense\s+amplifiers?|programmable-?gain|pgas?|variable-?gain|unity-?gain\s+buffers?|reference\s+buffers?|input\s+buffers?|analog\s+buffers?|rail-?to-?rail|class-?ab|miller[- ]compensated|cmfb|gm-?c|ota-?c|ota-?stack|single-?ota|inverter-?based\s+ota|ring\s+ota|folded-?cascode)\b",
                    s,
                    re.I,
                ):
                    if re.search(r"\b(?:over-?the-?air|phased[\-\s]?array|beam[\-\s]?(?:train|form|steer|track|pattern)|antenna|eirp|chirp|null-?steering|testbed)\b", s, re.I):
                        continue
            # Disambiguate TIA in 光互连 / Photonics (exclude RF mixer-first / MEMS / ultrasound / nanopore TIAs)
            if label == "光互连 / Photonics":
                if not pos_list[0].search(s):
                    # Matched only via bare TIA / transimpedance amplifier rule
                    if re.search(
                        r"\b(?:mixer-?first|passive\s+mixer|saw-?less|direct-?conversion|5g-?nr|wimax|lo\s+generator|rf\s+receiver|rf\s+current|ultrasound|mems|nanopore|nanodevice|current\s+sens|current\s+measurement|dram\s+i/?o|dram\s+interface|point-to-point\s+dram|bio|neural|eeg|ecg|oob-?iip3|iip3|blocker-?filtering)\b",
                        s,
                        re.I,
                    ):
                        continue
                    if not re.search(
                        r"(?:\b(?:optic\w*|photon\w*|laser|fiber|vcsel|lightwave|photodiode|apd|spad|epon|gpon|pon|sonet|sdh|gigabit\s+ethernet|oc-?\d+|stm-?\d+|coherent|wdm|msm-?tia|gb/s|gbps|gbaud|gbit/s)\b|(?<![0-9.])(?:[1-9]\d|\d{3})(?:\.\d+)?\s*-?\s*ghz\b)",
                        s,
                        re.I,
                    ):
                        continue
            # Disambiguate bare "DDR interface" inside NAND/NOR Flash or SRAM titles
            if label == "DRAM / HBM":
                if not re.search(r"\b(?:drams?|sdrams?|edrams?|ddr[12345]\b|lpddr|gddr|hbm\d?[e]?\b|high[\-\s]?bandwidth\s+memory|rdram)\b", s, re.I):
                    if re.search(r"\b(?:nand|nor|flash|sram|pram|rram|mram|nvm)\b", s, re.I):
                        continue
            # Disambiguate `bow` / `sip` / `aip` in Chiplet / 3D-IC / 封装
            if label == "Chiplet / 3D-IC / 封装":
                if re.search(r"\b(?:sip|aip|bow|f2f)\b", s, re.I) and not re.search(
                    r"\b(?:chiplets?|3[\-\s]?d[\-\s]?ic|3dic|2\.5[\-\s]?d|3[\-\s]?d[\-\s]?(?:integration|integrated|stack|packaging|interconnect|wafer|hybrid\s+bonding|heterogeneous|die)|three[\-\s]?dimensional\s+(?:integration|stacked|ic)|tsvs?|through[\-\s]?silicon|interposers?|hybrid\s+bonding|wafer[\-\s]?to[\-\s]?wafer|die[\-\s]?to[\-\s]?wafer|face[\-\s]?to[\-\s]?face|co-?packaged|multi[\-\s]?die|multi[\-\s]?chiplet|heterogeneous\s+integration|system[\-\s]?in[\-\s]?package|wafer[\-\s]?level\s+packaging|fan[\-\s]?out|cowos|emib|foveros|ucie|bunch\s+of\s+wires|backside\s+power|bspdn|micro[\-\s]?bumps?|flip[\-\s]?chip|antenna[\-\s]?in[\-\s]?package|on[\-\s]?package)\b",
                    s,
                    re.I,
                ):
                    # Require exact uppercase SiP / AiP / BoW / F2F
                    if not re.search(r"\b(?:SiP|AiP|BoW|F2F)\b", s):
                        continue
            hits.append(label)
    return hits


# ---------------------------------------------------------------------------
# Institution Normalization (`norm_aff`) — strict, never merges distinct orgs
# ---------------------------------------------------------------------------

# Ordered from most specific to more general so e.g.:
# - "National Tsing Hua University" matches BEFORE "Tsinghua University"
# - "National Taiwan University of Science and Technology" matches BEFORE "National Taiwan University"
# - "University of Electronic Science and Technology of China" matches BEFORE "USTC"
# - "Hong Kong University of Science and Technology" matches BEFORE generic Hong Kong
# - "Chinese University of Hong Kong, Shenzhen" matches cleanly before CUHK (or verify)
# - "UCLA" / "UC Berkeley" / "UC San Diego" match BEFORE generic "University of California"
# - "UT Austin" / "UT Dallas" / "Texas A&M" / "Texas Tech" match cleanly without hitting "Texas Instruments"
# - "Analog Power Devices" is NOT merged into "Analog Devices"
# - "Hertogenbosch" is NOT merged into "Robert Bosch"
# - "University of Parma" is NOT merged into "Arm"
# - "EPFL" is NOT merged into "ETH Zurich"

_AFF_RULES: Sequence[Tuple[str, re.Pattern]] = (
    # Special markers
    ("未获取", _rx(r"^(?:未获取|unknown|n/?a|-)$")),
    ("无署名（编辑部）", _rx(r"^无署名（编辑部）$")),

    # --- Specific Universities (order-sensitive pairs first!) ---
    ("NTHU (Taiwan)", _rx(r"\bnational\s+tsing\s+hua\s+univ|\bnthu\b")),
    ("Tsinghua University", _rx(r"\btsinghua\s+univ|\btsinghua\b")),
    ("NTUST (Taiwan Tech)", _rx(r"\bnational\s+taiwan\s+univ\w*\s+of\s+science\s+and\s+tech|\bntust\b|\btaiwan\s+tech\b")),
    ("NTU (Taiwan)", _rx(r"\bnational\s+taiwan\s+univ")),
    ("NTU (Singapore)", _rx(r"\bnanyang\s+technolog\w*\s+univ")),
    ("NYCU / NCTU", _rx(r"\bnational\s+yang[\-\s]?ming\s+chiao\s+tung|\bnational\s+chiao\s+tung\s+univ|\bnycu\b|\bnctu\b")),
    ("NCKU", _rx(r"\bnational\s+cheng\s+kung\s+univ|\bncku\b")),
    ("CCU (Taiwan)", _rx(r"\bnational\s+chung\s+cheng\s+univ")),
    ("NCU (Taiwan)", _rx(r"\bnational\s+central\s+univ")),
    ("NSYSU", _rx(r"\bnational\s+sun\s+yat-?sen\s+univ")),
    ("UESTC", _rx(r"\buniv\w*\s+of\s+electronic\s+science\s+and\s+tech\w*\s+of\s+china|\buestc\b")),
    ("USTC", _rx(r"\buniv\w*\s+of\s+science\s+and\s+tech\w*\s+of\s+china|\bustc\b")),
    ("SUSTech", _rx(r"\bsouthern\s+univ\w*\s+of\s+science\s+and\s+tech|\bsustech\b")),
    ("HUST", _rx(r"\bhuazhong\s+univ\w*\s+of\s+science\s+and\s+tech|\bhust\b")),
    ("HKUST (Guangzhou)", _rx(r"\bhong\s+kong\s+univ\w*\s+of\s+science\s+and\s+tech\w*\s*\(?\s*guangzhou")),
    ("HKUST", _rx(r"\bhong\s+kong\s+univ\w*\s+of\s+science\s+and\s+tech|\bhkust\b")),
    ("CUHK-Shenzhen", _rx(r"\bchinese\s+univ\w*\s+of\s+hong\s+kong,?\s*shenzhen|\bcuhk[\-\s]sz\b")),
    ("CUHK", _rx(r"\bchinese\s+univ\w*\s+of\s+hong\s+kong|\bcuhk\b")),
    ("CityU Hong Kong", _rx(r"\bcity\s+univ\w*\s+of\s+hong\s+kong")),
    ("PolyU Hong Kong", _rx(r"\bhong\s+kong\s+polytechnic\s+univ")),
    ("University of Hong Kong", _rx(r"\b(?:the\s+)?univ\w*\s+of\s+hong\s+kong\b")),
    ("University of Macau", _rx(r"\buniv\w*\s+of\s+maca[uo]\b")),
    ("Peking University", _rx(r"\bpeking\s+univ")),
    ("Fudan University", _rx(r"\bfudan\s+univ")),
    ("Shanghai Jiao Tong University", _rx(r"\bshanghai\s+jiao\s*tong\s+univ|\bsjtu\b")),
    ("Xi'an Jiaotong University", _rx(r"\bxi'?an\s+jiao\s*tong\s+univ|\bxjtu\b")),
    ("Zhejiang University", _rx(r"\bzhejiang\s+univ")),
    ("Southeast University", _rx(r"\bsoutheast\s+univ")),
    ("Xidian University", _rx(r"\bxidian\s+univ")),
    ("Tianjin University", _rx(r"\btianjin\s+univ")),
    ("South China University of Technology", _rx(r"\bsouth\s+china\s+univ\w*\s+of\s+tech")),
    ("Tongji University", _rx(r"\btongji\s+univ")),
    ("Sun Yat-sen University", _rx(r"\bsun\s+yat-?sen\s+univ")),
    ("Nanjing University of Posts and Telecommunications", _rx(r"\bnanjing\s+univ\w*\s+of\s+posts")),
    ("Nanjing University of Science and Technology", _rx(r"\bnanjing\s+univ\w*\s+of\s+science")),
    ("Nanjing University", _rx(r"\bnanjing\s+univ\b|\bnanjing\s+university\b")),
    ("ShanghaiTech University", _rx(r"\bshanghaitech\s+univ")),
    ("Beijing Institute of Technology", _rx(r"\bbeijing\s+inst\w*\s+of\s+tech")),
    ("Beihang University", _rx(r"\bbeihang\s+univ")),
    ("Harbin Institute of Technology", _rx(r"\bharbin\s+inst\w*\s+of\s+tech")),
    ("East China Normal University", _rx(r"\beast\s+china\s+normal\s+univ")),
    ("Hunan University", _rx(r"\bhunan\s+univ")),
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
    ("NAIST", _rx(r"\bnara\s+inst\w*\s+of\s+science")),
    ("AIST", _rx(r"\bnational\s+inst\w*\s+of\s+advanced\s+industrial\s+science|\baist\b")),
    ("STARC", _rx(r"\bsemiconductor\s+technology\s+academic\s+research\s+center|\bstarc\b")),

    # --- US / Canada Universities ---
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

    # --- Europe / UK / India / Middle East Universities & Research Institutes ---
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
    ("imec", _rx(r"\bimec\b")),
    ("CEA / CEA-LETI", _rx(r"\bcea[\-,\s]+(?:leti|list)\b|commissariat\s+[àa]\s+l['’][eé]nergie\s+atomique")),
    ("CNRS", _rx(r"\bcentre\s+national\s+de\s+la\s+recherche\s+scientifique|\bcnrs\b")),
    ("University of Pavia", _rx(r"\buniv\w*\s+of\s+pavia\b|\buniv\w*\s+di\s+pavia\b")),
    ("Politecnico di Milano", _rx(r"\bpolitecnico\s+di\s+milano\b")),
    ("Politecnico di Torino", _rx(r"\bpolit[ec]cnico\s+di\s+torino\b")),
    ("University of Bologna", _rx(r"\buniv\w*\s+of\s+bologna\b")),
    ("University of Padua", _rx(r"\buniv\w*\s+of\s+pad[ou]a\b")),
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
    ("TU Wien", _rx(r"\btu\s+wien\b|\bvienna\s+univ\w*\s+of\s+tech")),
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
    ("IIT Madras", _rx(r"\bindian\s+inst\w*\s+of\s+tech\w*\s+madras|\biit\s+madras\b")),
    ("IIT Kanpur", _rx(r"\bindian\s+inst\w*\s+of\s+tech\w*\s+kanpur|\biit\s+kanpur\b")),
    ("IIT Delhi", _rx(r"\bindian\s+inst\w*\s+of\s+tech\w*\s+delhi|\biit\s+delhi\b")),
    ("IIT Bombay", _rx(r"\bindian\s+inst\w*\s+of\s+tech\w*\s+bombay|\biit\s+bombay\b")),
    ("IISc Bangalore", _rx(r"\bindian\s+inst\w*\s+of\s+science")),
    ("A*STAR", _rx(r"\bagency\s+for\s+science,\s*technology\s+and\s+research|\ba\*star\b")),
    ("ITRI", _rx(r"\bindustrial\s+technology\s+research\s+institute|\bitri\b")),
    ("Sharif University of Technology", _rx(r"\bsharif\s+univ")),
    ("Masdar Institute", _rx(r"\bmasdar\s+inst")),

    # --- Major Semiconductor & Tech Companies ---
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


def normalize_affiliation(raw_aff: str) -> str:
    """Normalize primary first-author institution without merging distinct entities."""
    if not raw_aff:
        return "未获取"
    # Unescape HTML entities FIRST so "&#x0026;" is not split on ";"!
    clean = html.unescape(str(raw_aff)).strip()
    if not clean:
        return "未获取"
    # Fix typo "Hanyaru; University" before splitting multi-affiliation strings on ";"
    if clean.lower().startswith("hanyaru; university"):
        return "Hanyang University"
    # Take primary (first) affiliation when separated by ";"
    primary = clean.split(";", 1)[0].strip()
    if not primary:
        primary = clean

    # Match against primary affiliation first
    for canon, rx in _AFF_RULES:
        if canon == "Infineon / Siemens":
            # Keep Siemens separate from Infineon unless Infineon matched earlier
            if rx.search(primary):
                return "Siemens"
            continue
        if rx.search(primary):
            return canon

    # If primary was a generic bare dept/lab string and a second part existed after ";", check clean
    if ";" in clean and len(primary) < 40 and re.search(
        r"^(?:dept|department|school|lab|laboratory|center|centre|institute\s+of\s+microelectronics)\b",
        primary,
        re.I,
    ):
        for canon, rx in _AFF_RULES:
            if canon == "Infineon / Siemens":
                continue
            if rx.search(clean):
                return canon

    # Fallback: strip trailing "(Country)" suffix (e.g. "Canon (Japan)" -> "Canon")
    fallback = _TRAILING_COUNTRY_RE.sub("", primary).strip()
    return fallback if fallback else primary


# ---------------------------------------------------------------------------
# Workbook Reader (Strictly Read-Only, Dynamic Column Resolution)
# ---------------------------------------------------------------------------

def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def _cell_str(v: object) -> str:
    if v is None:
        return ""
    return str(v).strip()


def load_all_records(input_dir: Path = DEFAULT_INPUT_DIR) -> Tuple[List[dict], List[dict]]:
    records: List[dict] = []
    source_meta: List[dict] = []
    skipped_notes: List[Tuple[str, str, str]] = []

    for venue, filename in WORKBOOK_FILENAMES:
        path = input_dir / filename
        if not path.exists():
            raise FileNotFoundError(f"Missing workbook: {path}")
        source_meta.append({
            "venue": venue,
            "file": path.name,
            "bytes": path.stat().st_size,
            "sha256": sha256_file(path),
        })
        wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
        try:
            for sheet_name in wb.sheetnames:
                is_annual = bool(re.fullmatch(rf"{venue} \d{{4}}", sheet_name))
                is_tutorial = sheet_name == "Tutorial与Short Course"
                if not (is_annual or is_tutorial):
                    continue

                ws = wb[sheet_name]
                row_iter = ws.iter_rows(values_only=True)
                _banner = next(row_iter, None)
                header_raw = next(row_iter, None)
                if header_raw is None:
                    raise ValueError(f"Missing header row in {venue}/{sheet_name}")
                header = [_cell_str(x) for x in header_raw]
                col = {h: i for i, h in enumerate(header) if h}

                required = ("序号", "页码", "论文标题", "作者", "第一作者机构", "主题分类", "DOI")
                if is_tutorial:
                    required = required + ("年份", "卷/类型")
                for req in required:
                    if req not in col:
                        raise ValueError(f"Missing column {req!r} in {venue}/{sheet_name}: {header}")

                sheet_year = int(sheet_name.split()[-1]) if is_annual else None

                for ridx, r in enumerate(row_iter, start=3):
                    if all(v is None or str(v).strip() == "" for v in r):
                        continue

                    seq = r[col["序号"]]
                    # Explicitly exclude the single informational note row in CICC 2016
                    if sheet_name == "CICC 2016":
                        note_text = _cell_str(seq)
                        if "未举办" in note_text and _cell_str(r[col["DOI"]]) == "":
                            skipped_notes.append((venue, sheet_name, note_text))
                            continue
                        raise ValueError(f"Unexpected row in CICC 2016 r{ridx}: {r}")

                    if not isinstance(seq, (int, float)):
                        raise ValueError(
                            f"Non-numeric 序号 in {venue}/{sheet_name} r{ridx}: {r!r}"
                        )

                    year = sheet_year if is_annual else int(r[col["年份"]])
                    if not (YEAR_MIN <= year <= YEAR_MAX):
                        raise ValueError(f"Year out of range in {venue}/{sheet_name} r{ridx}: {year}")

                    section = "annual" if is_annual else "tutorial"
                    vol_type = _cell_str(r[col["卷/类型"]]) if "卷/类型" in col else ""
                    raw_doc_type = _cell_str(r[col["文献类型"]]) if "文献类型" in col else ""
                    pages = _cell_str(r[col["页码"]])
                    title = _cell_str(r[col["论文标题"]])
                    authors = _cell_str(r[col["作者"]])
                    aff = _cell_str(r[col["第一作者机构"]])
                    topic = _cell_str(r[col["主题分类"]])
                    doi = _cell_str(r[col["DOI"]])

                    if not title:
                        raise ValueError(f"Empty title in {venue}/{sheet_name} r{ridx}")
                    if topic not in CANONICAL_TOPICS:
                        raise ValueError(f"Non-canonical topic {topic!r} in {venue}/{sheet_name} r{ridx}")

                    # Derive clean doc_type when source workbook sheet has no 文献类型 column
                    if raw_doc_type:
                        doc_type = raw_doc_type
                    elif is_tutorial:
                        doc_type = "Tutorial / Short Course"
                    elif venue == "CICC" and title.startswith("Notice of Violation of IEEE Publication Principles"):
                        doc_type = "撤稿声明(Notice of Violation)"
                    else:
                        doc_type = "正式论文"

                    is_ea = 1 if (venue == "JSSC" and pages.lower().startswith("early access")) else 0
                    norm_aff = normalize_affiliation(aff)
                    subtags = extract_subtags(title, doc_type)
                    procs = extract_process(title, doc_type)

                    records.append({
                        "venue": venue,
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
                    })
        finally:
            wb.close()

    # Exact assertions
    assert len(skipped_notes) == 1, f"Expected exactly 1 CICC 2016 note row, got {len(skipped_notes)}"
    counts = Counter((r["venue"], r["section"]) for r in records)
    for k, exp in EXPECTED_COUNTS.items():
        got = counts.get(k, 0)
        assert got == exp, f"Count mismatch for {k}: expected {exp}, got {got}"
    assert len(records) == EXPECTED_TOTAL, f"Total mismatch: expected {EXPECTED_TOTAL}, got {len(records)}"

    ea_count = sum(r["is_ea"] for r in records)
    assert ea_count == EXPECTED_EA, f"Early Access mismatch: expected {EXPECTED_EA}, got {ea_count}"

    non_empty_dois = [r["doi"] for r in records if r["doi"]]
    lower_dois = [d.lower() for d in non_empty_dois]
    assert len(non_empty_dois) == EXPECTED_TOTAL, f"Found {EXPECTED_TOTAL - len(non_empty_dois)} empty DOIs"
    assert len(set(lower_dois)) == len(lower_dois), "Duplicate non-empty DOIs detected!"

    # Deterministic order: year desc, venue (ISSCC, CICC, JSSC), section (annual, tutorial), original order
    venue_rank = {"ISSCC": 0, "CICC": 1, "JSSC": 2}
    sec_rank = {"annual": 0, "tutorial": 1}
    records_indexed = list(enumerate(records))
    records_indexed.sort(key=lambda pair: (-pair[1]["year"], venue_rank[pair[1]["venue"]], sec_rank[pair[1]["section"]], pair[0]))
    records = [r for _, r in records_indexed]

    return records, source_meta


# ---------------------------------------------------------------------------
# String-Interned Compact DB Serialization & Precomputed Stats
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


def build_db(records: List[dict], source_meta: List[dict], intern_authors: bool = False) -> dict:
    venues, v_idx = _intern_by_freq([r["venue"] for r in records], ("ISSCC", "CICC", "JSSC"))
    sections, s_idx = _intern_by_freq([r["section"] for r in records], ("annual", "tutorial"))
    topics, tp_idx = _intern_by_freq([r["topic"] for r in records], CANONICAL_TOPICS)
    vol_types, vt_idx = _intern_by_freq([r["vol_type"] for r in records])
    doc_types, dt_idx = _intern_by_freq([r["doc_type"] for r in records])
    raw_affs, af_idx = _intern_by_freq([r["aff"] for r in records])
    norm_affs, na_idx = _intern_by_freq([r["norm_aff"] for r in records])

    # Keep canonical subtag order matching SUBTAG_RULES? Frequency order reduces JSON index digits,
    # while canonical order is logical in UI; let's check both — there are only 41 subtags so all indices
    # are 1-2 digits either way! Sort by frequency for compact payload & instant UI prominence.
    all_st = [st for r in records for st in r["subtags"]]
    subtag_pool, st_idx = _intern_by_freq(all_st)
    # Include any defined subtag with 0 hits just in case? Keep exact active list; verify all 41 hit > 0.

    all_pr = [pr for r in records for pr in r["process"]]
    proc_pool, pr_idx = _intern_by_freq(all_pr)

    # Split DOI at last dot into interned prefix + suffix (lossless exact reconstruction)
    doi_split = []
    for r in records:
        d = r["doi"]
        pref, suf = d.rsplit(".", 1)
        doi_split.append((pref + ".", suf))
    doi_prefixes, dp_idx = _intern_by_freq([p for p, _ in doi_split])

    author_pool: Optional[List[str]] = None
    au_idx: Dict[str, int] = {}
    if intern_authors:
        all_au = []
        for r in records:
            if r["authors"]:
                all_au.extend([a.strip() for a in r["authors"].split(";") if a.strip()])
        author_pool, au_idx = _intern_by_freq(all_au)

    # Build compact row arrays
    rows = []
    for r, (dp, ds) in zip(records, doi_split):
        au_val: object
        if intern_authors:
            au_val = [au_idx[a.strip()] for a in r["authors"].split(";") if a.strip()] if r["authors"] else []
        else:
            au_val = r["authors"]
        rows.append([
            v_idx[r["venue"]],
            r["year"] - YEAR_MIN,
            s_idx[r["section"]],
            vt_idx[r["vol_type"]],
            dt_idx[r["doc_type"]],
            r["pages"],
            r["is_ea"],
            r["title"],
            au_val,
            af_idx[r["aff"]],
            na_idx[r["norm_aff"]],
            tp_idx[r["topic"]],
            [st_idx[x] for x in r["subtags"]],
            [pr_idx[x] for x in r["process"]],
            dp_idx[dp],
            ds,
        ])

    # Precompute lightweight summary stats for instant chart rendering
    n_years = len(YEARS)
    by_venue_year = {v: [0] * n_years for v in venues}
    by_vs_year = {
        "ISSCC_annual": [0] * n_years,
        "ISSCC_tutorial": [0] * n_years,
        "CICC_annual": [0] * n_years,
        "CICC_tutorial": [0] * n_years,
        "JSSC_annual": [0] * n_years,
    }
    by_topic = [0] * len(topics)
    by_topic_year = [[0] * n_years for _ in topics]
    by_topic_venue = [[0, 0, 0] for _ in topics]
    by_doc_type = [0] * len(doc_types)
    by_subtag = [0] * len(subtag_pool)
    by_subtag_year = [[0] * n_years for _ in subtag_pool]
    by_proc = [0] * len(proc_pool)

    aff_venue_cnt: Dict[int, List[int]] = defaultdict(lambda: [0, 0, 0])
    author_venue_cnt: Dict[str, List[int]] = defaultdict(lambda: [0, 0, 0])

    for r in records:
        yi = r["year"] - YEAR_MIN
        vi = v_idx[r["venue"]]
        ti = tp_idx[r["topic"]]
        by_venue_year[r["venue"]][yi] += 1
        by_vs_year[f"{r['venue']}_{r['section']}"][yi] += 1
        by_topic[ti] += 1
        by_topic_year[ti][yi] += 1
        by_topic_venue[ti][vi] += 1
        by_doc_type[dt_idx[r["doc_type"]]] += 1

        for st in r["subtags"]:
            si = st_idx[st]
            by_subtag[si] += 1
            by_subtag_year[si][yi] += 1
        for pr in r["process"]:
            by_proc[pr_idx[pr]] += 1

        na = r["norm_aff"]
        if na not in ("未获取", "无署名（编辑部）"):
            aff_venue_cnt[na_idx[na]][vi] += 1

        # Top authors computed across all technical entries (exclude non-person IEEE artifacts)
        if r["authors"] and r["doc_type"] not in NON_TECHNICAL_DOC_TYPES:
            for a in r["authors"].split(";"):
                name = a.strip()
                if name and name not in NON_PERSON_AUTHORS:
                    author_venue_cnt[name][vi] += 1

    top_norm_affs = sorted(
        ([i, c[0] + c[1] + c[2], c[0], c[1], c[2]] for i, c in aff_venue_cnt.items()),
        key=lambda x: (-x[1], norm_affs[x[0]]),
    )[:80]

    top_authors = sorted(
        ([name, c[0] + c[1] + c[2], c[0], c[1], c[2]] for name, c in author_venue_cnt.items()),
        key=lambda x: (-x[1], x[0]),
    )[:80]

    db = {
        "schemaVersion": "1.0",
        "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "authorsInterned": intern_authors,
        "meta": {
            "total": len(records),
            "annualTotal": sum(1 for r in records if r["section"] == "annual"),
            "tutorialTotal": sum(1 for r in records if r["section"] == "tutorial"),
            "earlyAccessTotal": sum(r["is_ea"] for r in records),
            "technicalTotal": sum(1 for r in records if r["doc_type"] not in NON_TECHNICAL_DOC_TYPES),
            "yearMin": YEAR_MIN,
            "yearMax": YEAR_MAX,
            "yearBase": YEAR_MIN,
            "byVenue": {
                "ISSCC": {"annual": 5787, "tutorial": 229, "total": 6016},
                "CICC": {"annual": 3521, "tutorial": 68, "total": 3589, "omittedYears": [2016]},
                "JSSC": {"annual": 8318, "tutorial": 0, "total": 8318, "earlyAccess": 128},
            },
            "nonTechnicalDocTypes": sorted(NON_TECHNICAL_DOC_TYPES),
            "sources": source_meta,
        },
        "fields": [
            "v", "y", "s", "vt", "dt", "pg", "ea",
            "t", "au", "af", "na", "tp", "st", "pr", "dp", "ds",
        ],
        "venues": venues,
        "sections": sections,
        "volTypes": vol_types,
        "docTypes": doc_types,
        "topics": topics,
        "rawAffs": raw_affs,
        "normAffs": norm_affs,
        "subtags": subtag_pool,
        "procs": proc_pool,
        "doiPrefixes": doi_prefixes,
        "stats": {
            "years": YEARS,
            "byVenueYear": by_venue_year,
            "byVenueSectionYear": by_vs_year,
            "byTopic": by_topic,
            "byTopicYear": by_topic_year,
            "byTopicVenue": by_topic_venue,
            "byDocType": by_doc_type,
            "bySubtag": by_subtag,
            "bySubtagYear": by_subtag_year,
            "byProc": by_proc,
            "topNormAffs": top_norm_affs,
            "topAuthors": top_authors,
        },
        "rows": rows,
    }
    if intern_authors and author_pool is not None:
        db["authorPool"] = author_pool
    return db


def serialize_js(db: dict) -> bytes:
    payload = json.dumps(db, ensure_ascii=False, separators=(",", ":"))
    # Guard against script-breakout or JS line-separator edge cases
    payload = payload.replace("</", "<\\/").replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")
    text = (
        "/* Auto-generated by build_data.py — IEEE ISSCC/CICC/JSSC 2000-2026 Offline DB (17,923 rows) */\n"
        f"window.PAPERS_DB={payload};\n"
    )
    return text.encode("utf-8")


# ---------------------------------------------------------------------------
# Audit Report Generator
# ---------------------------------------------------------------------------

def generate_audit(records: List[dict], db: dict) -> str:
    lines: List[str] = []
    lines.append("=== IEEE Paper Explorer Data Enrichment Audit ===")
    lines.append(f"Total records: {len(records):,} | Technical: {db['meta']['technicalTotal']:,} | Early Access: {db['meta']['earlyAccessTotal']}")
    lines.append(f"Unique rawAffs: {len(db['rawAffs']):,} -> Unique normAffs: {len(db['normAffs']):,}")
    lines.append(f"Active subtags: {len(db['subtags'])} / {len(SUBTAG_RULES)} defined")
    lines.append(f"Active procs: {len(db['procs'])}")
    lines.append(f"Unique doiPrefixes: {len(db['doiPrefixes'])}")
    lines.append(f"Doc types: {list(zip(db['docTypes'], db['stats']['byDocType']))}")
    lines.append("")

    # Coverage
    tech = [r for r in records if r["doc_type"] not in NON_TECHNICAL_DOC_TYPES]
    with_st = sum(1 for r in tech if r["subtags"])
    with_pr = sum(1 for r in tech if r["process"])
    avg_st = sum(len(r["subtags"]) for r in tech) / len(tech)
    lines.append(f"Technical rows with >=1 subtag: {with_st:,} / {len(tech):,} ({100*with_st/len(tech):.1f}%), avg {avg_st:.2f} tags/paper")
    lines.append(f"Technical rows with >=1 process token: {with_pr:,} / {len(tech):,} ({100*with_pr/len(tech):.1f}%)")
    lines.append("")

    # Subtag counts + 4 sample titles each
    lines.append("=== SUBTAGS (count + sample titles) ===")
    st_samples: Dict[str, List[str]] = defaultdict(list)
    for r in records:
        for st in r["subtags"]:
            if len(st_samples[st]) < 4:
                st_samples[st].append(f"[{r['venue']} {r['year']}] {r['title'][:95]}")
    for st, cnt in zip(db["subtags"], db["stats"]["bySubtag"]):
        lines.append(f"  {cnt:5d}  {st}")
        for smp in st_samples[st]:
            lines.append(f"         - {smp}")
    missing_st = [lbl for lbl, _, _ in SUBTAG_RULES if lbl not in db["subtags"]]
    if missing_st:
        lines.append(f"  WARNING zero-hit subtags: {missing_st}")
    lines.append("")

    # Process counts + 3 sample titles each
    lines.append("=== PROCESS TOKENS (count + sample titles) ===")
    pr_samples: Dict[str, List[str]] = defaultdict(list)
    for r in records:
        for pr in r["process"]:
            if len(pr_samples[pr]) < 3:
                pr_samples[pr].append(f"[{r['venue']} {r['year']}] {r['title'][:95]}")
    for pr, cnt in zip(db["procs"], db["stats"]["byProc"]):
        lines.append(f"  {cnt:5d}  {pr}")
        for smp in pr_samples[pr]:
            lines.append(f"         - {smp}")
    lines.append("")

    # Check optical wavelength leak test
    lines.append("=== OPTICAL WAVELENGTH EXCLUSION CHECK ===")
    opt_re = re.compile(r"\b(?:400|500|600|635|700|780|800|830|850|905|940|980|1000|1064|1310|1400|1550)\s*-?\s*nm\b", re.I)
    opt_hits = [r for r in records if opt_re.search(r["title"])]
    lines.append(f"  Titles mentioning optical wavelength token: {len(opt_hits)}")
    for r in opt_hits:
        lines.append(f"    procs={r['process']} | {r['title'][:100]}")
    lines.append("")

    # Top 60 normalized affiliations + merged raw variants count + top raw variants
    lines.append("=== TOP 60 NORMALIZED AFFILIATIONS ===")
    na_variants: Dict[str, Counter] = defaultdict(Counter)
    for r in records:
        na_variants[r["norm_aff"]][r["aff"]] += 1
    for i, tot, ci, cc, cj in db["stats"]["topNormAffs"][:60]:
        name = db["normAffs"][i]
        vars_cnt = na_variants[name]
        top_v = ", ".join(f"{k!r}({v})" for k, v in vars_cnt.most_common(3))
        lines.append(f"  {tot:4d} (I:{ci:3d} C:{cc:3d} J:{cj:3d}) [{len(vars_cnt):2d} vars] {name}  <- {top_v}")
    lines.append("")

    # Top 30 authors
    lines.append("=== TOP 30 INDIVIDUAL AUTHORS (technical papers) ===")
    for name, tot, ci, cc, cj in db["stats"]["topAuthors"][:30]:
        lines.append(f"  {tot:4d} (I:{ci:3d} C:{cc:3d} J:{cj:3d})  {name}")
    lines.append("")

    # Verify delicate non-merge pairs
    lines.append("=== NON-MERGE & FALSE-POSITIVE SPOT CHECKS ===")
    for check_name in ("NTU (Taiwan)", "NTU (Singapore)", "NTUST (Taiwan Tech)", "Tsinghua University", "NTHU (Taiwan)", "USTC", "UESTC", "HKUST", "Robert Bosch", "Arm", "Analog Devices", "ETH Zurich", "EPFL", "KU Leuven", "UCLouvain"):
        vc = na_variants.get(check_name, Counter())
        lines.append(f"  {check_name:24s}: total={sum(vc.values()):4d}, vars={len(vc):2d}, samples={list(vc.keys())[:4]}")

    return "\n".join(lines) + "\n"


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")

    parser = argparse.ArgumentParser(description="Build offline papers_data.js from verified IEEE Excel workbooks.")
    parser.add_argument("--input-dir", type=Path, default=DEFAULT_INPUT_DIR, help="Directory containing verified IEEE .xlsx workbooks")
    parser.add_argument("--output", "--out", dest="out", type=Path, default=DEFAULT_OUT, help="Output JS file path")
    parser.add_argument("--intern-authors", action="store_true", help="Force author string pool interning")
    parser.add_argument("--no-intern-authors", action="store_true", help="Force verbatim author string per row")
    parser.add_argument("--audit", action="store_true", help="Print detailed enrichment audit to stdout")
    parser.add_argument("--audit-out", type=Path, default=None, help="Write detailed enrichment audit to file")
    args = parser.parse_args()

    records, source_meta = load_all_records(args.input_dir)

    # Prefer verbatim author strings if total payload is comfortably under 4.25 MiB;
    # otherwise auto-switch to frequency-sorted authorPool interning to stay well below 4.5 MiB.
    if args.intern_authors:
        db = build_db(records, source_meta, intern_authors=True)
        raw_bytes = serialize_js(db)
    elif args.no_intern_authors:
        db = build_db(records, source_meta, intern_authors=False)
        raw_bytes = serialize_js(db)
    else:
        db_str = build_db(records, source_meta, intern_authors=False)
        bytes_str = serialize_js(db_str)
        db_int = build_db(records, source_meta, intern_authors=True)
        bytes_int = serialize_js(db_int)
        print(
            f"Size comparison: direct-author={len(bytes_str):,} B ({len(bytes_str)/1048576:.3f} MiB) | "
            f"interned-author={len(bytes_int):,} B ({len(bytes_int)/1048576:.3f} MiB)"
        )
        if len(bytes_str) <= int(4.30 * 1024 * 1024):
            db, raw_bytes = db_str, bytes_str
        else:
            db, raw_bytes = db_int, bytes_int

    if len(raw_bytes) >= MAX_SINGLE_FILE_BYTES:
        raise RuntimeError(
            f"Output payload {len(raw_bytes):,} B exceeds 4.5 MiB limit ({MAX_SINGLE_FILE_BYTES:,} B)!"
        )

    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_bytes(raw_bytes)

    print(
        f"Wrote {args.out}\n"
        f"  rows={len(db['rows']):,} | size={len(raw_bytes):,} B ({len(raw_bytes)/1048576:.3f} MiB) | "
        f"authorsInterned={db['authorsInterned']} | "
        f"rawAffs={len(db['rawAffs']):,} -> normAffs={len(db['normAffs']):,} | "
        f"subtags={len(db['subtags'])} | procs={len(db['procs'])}"
    )

    if args.audit or args.audit_out is not None:
        report = generate_audit(records, db)
        if args.audit_out is not None:
            args.audit_out.parent.mkdir(parents=True, exist_ok=True)
            args.audit_out.write_text(report, encoding="utf-8", newline="\n")
            print(f"Wrote audit report to {args.audit_out}")
        if args.audit:
            print(report)

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
