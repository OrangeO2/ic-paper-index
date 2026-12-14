"""Upgraded 17-category topic classifier for IEEE IC, Microwave & CAS venues (2000-2026).

Architecture:
  Stage 0: Strict bibliographic Editorial / Index / Correction / Comment patterns.
  Pass 1 (head -> before_for -> full): 13 Hardware IC / RF / Microwave / Device buckets
          (guarantees hardware chips/circuits are NEVER hijacked by CAS control/algorithm words).
  Pass 2 (head -> before_for -> full): 2 CAS Theory & Algorithm buckets:
          - `控制/动力学与系统理论` (Control, Stability, Multi-Agent, Complex Networks, Nonlinear Dynamics, Circuit Theory)
          - `信号/图像与通信算法` (Signal, Image, Video, Speech, Radar, Comms & ML Algorithms)
  Pass 3 (full): Conservative context fallback rules.
"""

from __future__ import annotations

import re
import unicodedata
from typing import Tuple

CATEGORIES = (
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

FALLBACK_CATEGORY = "其他/待归类"

_SPL_MAP = {
    "/spl sigma/": " sigma ",
    "/spl delta/": " delta ",
    "/spl mu/": " u ",
    "/spl omega/": " ohm ",
    "/spl pi/": " pi ",
    "/spl phi/": " phi ",
    "/spl theta/": " theta ",
    "/spl alpha/": " alpha ",
    "/spl beta/": " beta ",
    "/spl gamma/": " gamma ",
    "/spl eta/": " eta ",
    "/spl lambda/": " lambda ",
    "/spl times/": " x ",
    "\\sigma": " sigma ",
    "\\delta": " delta ",
    "\\mu": " u ",
    "\\omega": " ohm ",
    "\\lambda": " lambda ",
    "\\times": " x ",
    "\\infty": " infinity ",
}

_HTML_TAG_RE = re.compile(
    r"</?(?:sub|sup|i|b|em|strong|span|br|p|div|font|small|big|u|tt|code|tex|math|mrow|mi|mo|mn|msub|msup|mfrac)\b[^>]*>",
    re.I,
)
_LATEX_WRAP_RE = re.compile(r"\\(?:text|mathrm|mathbf|mathit|mathsf|mathcal|operatorname)\s*\{([^{}]*)\}")


def normalize_title(title: str) -> str:
    if not title:
        return ""
    s = unicodedata.normalize("NFKC", str(title))
    s = s.replace("\u2019", "'").replace("\u2018", "'").replace("\u201c", '"').replace("\u201d", '"')
    s = _HTML_TAG_RE.sub(" ", s)
    s = re.sub(r"/tex\b|/formula\b", " ", s, flags=re.I)
    s = re.sub(r"/su[bp]\s+([^/]+)/", r"\1", s, flags=re.I)
    for _ in range(3):
        s2 = _LATEX_WRAP_RE.sub(r"\1", s)
        if s2 == s:
            break
        s = s2
    low = s.lower()
    for k, v in _SPL_MAP.items():
        if k in low:
            low = low.replace(k, v)
    low = low.replace("σδ", " sigma-delta ").replace("δσ", " delta-sigma ")
    low = low.replace("ςδ", " sigma-delta ").replace("δς", " delta-sigma ")
    low = low.replace("∑∆", " sigma-delta ").replace("∆∑", " delta-sigma ")
    low = low.replace("£delta", " sigma-delta ").replace("£δ", " sigma-delta ").replace("£∆", " sigma-delta ")
    low = low.replace("σ", " sigma ").replace("δ", " delta ").replace("∆", " delta ").replace("∑", " sigma ")
    low = low.replace("∞", " infinity ")
    low = re.sub(r"[‐‑‒–—―−]", "-", low)
    low = re.sub(r"^\s*\d{1,2}\.\d{1,2}\s*:?\s+(?=[a-z0-9\"'(])", "", low)
    low = low.replace("$", " ").replace("{", " ").replace("}", " ")
    low = re.sub(r"\s+", " ", low).strip()
    return low


def _split_clauses(norm_title: str) -> Tuple[str, str, str]:
    m_for = re.search(r"\s+\bfor\b\s+", norm_title)
    before_for = norm_title[: m_for.start()] if m_for else norm_title

    m_mod = re.search(
        r"\s+\b(?:for|with|using|featuring|employing|utilizing|incorporating|based\s+on|enabled\s+by|achieving)\b\s+|\s+\bin\s+(?:a|an|the)\s+",
        norm_title,
    )
    head = norm_title[: m_mod.start()] if m_mod else norm_title
    return head, before_for, norm_title


def _c(pattern: str) -> re.Pattern:
    return re.compile(pattern, re.I)


# ---------------------------------------------------------------------------
# Stage 0: Editorial / Index / Correction / Comment (strict bibliographic)
# ---------------------------------------------------------------------------
_EDITORIAL_PATTERNS = [
    _c(r"^(?:guest\s+)?editorial\b"),
    _c(r"^guest\s+editor(?:s'|'s|s)?\s+(?:introduction|note|preface|foreword|corner)\b"),
    _c(r"^editor(?:s'|'s|s)?\s+(?:note|letter|message|corner|introduction|in-chief)\b"),
    _c(r"^message\s+from\s+the\s+(?:incoming|outgoing|new|general|technical|program|symposium)?\s*(?:editor|chair)"),
    _c(r"^welcome\s+(?:to\s+|from\s+)?(?:the\s+)?(?:isscc|cicc|jssc|vlsi|rfic|esscirc|esserc|a-?sscc|tmtt|tcas|mwcl|mwtl|jmw|20\d\d|19\d\d|\d+(?:st|nd|rd|th))"),
    _c(r"^(?:cicc|isscc|vlsi|rfic|esscirc|esserc|a-?sscc)\s+(?:committee|program|officers)\b|^(?:steering\s+|organizing\s+|technical\s+program\s+)?committee$|subcommittee$"),
    _c(r"^\[?author(?:s'|'s|s)?\s+(?:reply|response|rejoinder)\b"),
    _c(r"^(?:retiring\s+)?associate\s+editors?(?:\s+retiring)?\b"),
    _c(r"^addition(?:s)?\s+to\b"),
    _c(r"^introducing\s+(?:our\s+|browzine|short\s+regular|the\s+new)"),
    _c(r"^(?:introduction|overview|foreword|preface)\s+(?:to|for)\s+(?:the\s+)?(?:[a-z0-9\-]+\s+)*(?:special\s+(?:bio-?)?(?:issue|section|cluster|mini-?special)|mini-?special\s+issue|19\d\d|20\d\d|\d+(?:st|nd|rd|th)\s+(?:annual|ieee|isscc|cicc|vlsi|rfic|ims|symposium|conference)|ieee\b|section\b|symposium\b|conference\b|meeting\b)"),
    _c(r"^(?:mini-?)?special\s+(?:issue|section)\s+on\b|^highlights\s+of\s+the\s+(?:ieee\s+)?(?:isscc|cicc|vlsi|rfic|esscirc|esserc|a-?sscc|ims)"),
    _c(r"^(?:foreword|preface|reflections|in\s+memoriam|obituary|memorial|special\s+event\s*:|tribute\s+to\b)\b"),
    _c(r"^new\s+(?:associate\s+|senior\s+|area\s+)?editors?\b"),
    _c(r"^(?:author|subject|title|cumulative|annual|conference|issue|volume)\s+index\b"),
    _c(r"^(?:table\s+of\s+contents|contents|front\s+cover|back\s+cover|cover\s+page|cover\s+image|title\s+page|copyright|blank\s+page|information\s+for\s+authors|instructions?\s+to\s+authors)\b"),
    _c(r"^(?:corrections?(?:(?:\s+and\s+comments?)?\s+(?:to|on|for)\b|\s*[:\"\'\u201c\u201d]|$)|(?:errat(?:a|um)|corrigend(?:a|um)|addend(?:a|um))(?:\s+(?:to|on|for)\b|[\s:\"\'\u201c\u201d]|$))"),
    _c(r"^(?:(?:comments?|reply|rejoinder|discussion)\s+(?:to|on|of)\b|response\s+(?:to|on)\b)"),
    _c(r"^(?:retraction|notice\s+of\s+(?:violation|retraction)|expression\s+of\s+concern)\b"),
    _c(r"^(?:best\s+paper\s+awards?|awards?\s+ceremony|society\s+awards?|fellow\s+awards?|mtt-?s\s+awards?|cas\s+society\s+awards?|ieee\s+(?:solid-state\s+circuits|microwave\s+theory|circuits\s+and\s+systems)\s+(?:society|awards?))\b"),
    _c(r"^(?:acknowledg(?:e)?ments?\s+to\s+reviewers|list\s+of\s+reviewers|reviewers\s+list|outstanding\s+reviewers)\b"),
    _c(r"^(?:plenary\s+session\s+overview|session\s+overview|conference\s+overview|committee\s+list|organizing\s+committee)\b"),
    _c(r"^\[(?:front\s+cover|back\s+cover|table\s+of\s+contents|copyright|author\s+index|subject\s+index|blank\s+page)\]$"),
    _c(r"^(?:women\s+in\s+microwaves|microwave\s+pioneers|microwaves\s+are\s+everywhere|breakthroughs\s+in\s+microwaves|on\s+the\s+shoulders\s+of\s+giants)\b"),
    _c(r"^patent\s+abstracts\b"),
]

# ---------------------------------------------------------------------------
# Pass 1: 13 Hardware IC / RF / Microwave / Device Buckets
# ---------------------------------------------------------------------------

# 1. Image Sensors / Imagers / LiDAR / Displays
_IMG_PRIMARY = [
    _c(r"\b(?:cmos\s+|digital\s+|active\s+|stacked\s+|event-?based\s+|swir\s+|nir\s+|ir\s+|x-?ray\s+)?(?:image|pixel)\s+sensors?\b"),
    _c(r"\b(?:cmos\s+|thz\s+|terahertz\s+|infrared\s+|ir\s+|swir\s+|x-ray\s+|range\s+|fluorescence(?:-lifetime)?\s+|time-of-flight\s+|tof\s+|dtof\s+|itof\s+|indirect\s+time-of-flight\s+|single-photon\s+|spad\s+|ccd\s+|vision\s+|3-?d\s+|microwave\s+|millimeter-?wave\s+|mm-?wave\s+)?imagers?\b"),
    _c(r"\b(?:dynamic\s+vision\s+sensors?|event[- ]based\s+vision\s+sensors?|active[- ]pixel\s+sensors?|vision\s+(?:sensors?|chips?)|pixel[- ]arrays?|in-pixel|pixel-?level|global\s+shutter|rolling\s+shutter|correlated\s+double\s+sampling|focal\s+plane\s+arrays?|\d+-?mpixel|megapixel\s+(?:cmos|sensor|imager|camera)|fps\s+cmos\s+sensor|image\s+capturing)\b"),
    _c(r"\b(?:lidar|(?:\w+-)?spads?\b|single-?photon\s+(?:sensors?|detectors?|receivers?|avalanche|diodes?)|laser\s+rangefinders?|range\s+camera|3-?d\s+camera|depth\s+camera|camera\s+(?:module|arrays?)|digital\s+still\s+camera|(?:terahertz|thz|microwave|millimeter-?wave|mm-?wave|sub-?thz|short-?range\s+sar|optical|fluorescence|extracellular)\s+imaging)\b"),
    _c(r"\b(?:micro-?oled|micro-?led|ledos|amoled|oled|tft-?lcd|amlcd|lcd|flat-panel)\s+(?:micro)?(?:display|displays|pixel|backplane|driver|drivers|source[- ]driver|column[- ]driver|panel|smart-?phones?)\b|\bmicrodisplays?\b|\bdisplay\s+(?:lsi|drivers?|controller|ic|backplane)\b"),
    _c(r"\b(?:source[- ]driver\s+ics?|column[- ]drivers?(?:\s+ics?|\s+for\s+(?:am)?lcd)|oled\s+displays?)\b"),
    _c(r"\bfingerprint\s+(?:sensors?|imagers?|identification|sensing)\b"),
    _c(r"\b(?:time-of-flight|tof|dtof|itof)\s+(?:\S+\s+){0,2}(?:sensors?|cameras?|ranging|rangefinder|pixels?|arrays?)\b"),
    _c(r"\b(?:ccd\b.*\bpixel|\bpixel\b.*\bccd|cmos\s+aps|\bcis\b(?=\s+(?:with|for|using|featuring|pixel|array|readout)))"),
]

# 2. Power Management / Voltage Conversion / Energy Harvesting / WPT / Power Electronics
_PMU_PRIMARY = [
    _c(r"\b(?:buck|boost|buck[\-\s]?boost|flyback|forward|cuk|ćuk|sepic|luo|llc|resonant|dickson|switched[\-\s]?capacitor|sc|switching|hybrid|multilevel|multi-?level|three-?level|two-?level|z-?source|quasi-?z-?source|flying-?capacitor|single-inductor|dual-inductor|bipolar-output|multi-?output|dual-?output|quad-?output|triple-?output|sido|simo|dido|sibo|ac[\-/]dc|dc[\-/]dc|dc[\-\s]to[\-\s]dc|ac[\-\s]to[\-\s]dc|dc[\-/]ac|step-?down|step-?up|power|\d+(?:\.\d+)?v?[\-\s]to[\-\s][\d\.]+v)\)?\s+(?:power\s+)?(?:converters?|regulators?|chargers?|rectifiers?|inverters?)\b"),
    _c(r"\b(?:ladder|llc|sic|gan|grid-?connected|three-?phase|single-?phase|bidirectional|isolated|resonant|switch[\-\s]tank)\s+(?:\S+\s+){0,2}(?:dc[\-/]dc\s+|ac[\-/]dc\s+|power\s+)?(?!analog[\-\s]to[\-\s]digital|digital[\-\s]to[\-\s]analog|time[\-\s]to[\-\s]digital|a/d|d/a|data\s+)(?:converters?|inverters?|rectifiers?)\b"),
    _c(r"\b(?:sido|simo|sibo|dido|buck[\-\s]?boost|dc[\-/]dc|dc[\-\s]to[\-\s]dc|ac[\-/]dc|ac[\-\s]to[\-\s]dc|scvr)\b"),
    _c(r"\bbuck\b"),
    _c(r"\b(?:ldos?|low-?drop-?out|low\s+dropout)\s*(?:linear\s+)?(?:regulators?)?\b"),
    _c(r"\b(?:pmics?|power[\-\s]+management(?:\s+ics?|\s+units?|\s+circuits?)?|switching\s+power\s+ics?|voltage[\-\s]+regulators?|integrated\s+voltage\s+regulators?|ivrs?|fivrs?|switching\s+regulators?|linear\s+regulators?|shunt\s+regulators?|bus\s+converters?|power[\-\s]+supply\s+(?:schemes?|networks?|modulator|regulator)|power[\-\s]+conversion[\-\s]+efficiency|supply\s+voltage\s+(?:adjustment|scaling|regulation)|droop\s+(?:mitigation|prediction|compensation)|space\s+vector\s+modulation)\b"),
    _c(r"\b(?:charge[\-\s]+pumps?|voltage\s+(?:doublers?|triplers?|multipliers?))\b"),
    _c(r"\b(?:active\s+rectifiers?|regulating\s+rectifiers?|synchronous\s+rectifiers?|sshi|sshc|flipping-capacitor\s+rectifiers?|bias-flip\s+rectifiers?|rectifiers?|rectennas?)\b"),
    _c(r"\b(?:energy[\-\s]+(?:harvest(?:ers?|ing)|scaveng(?:ers?|ing))|\bsece\b|wireless[\-\s]+power(?!\s+amplifier)(?:[\-\s]+(?:transfer|transmission|delivery|receiver|charger|charging|beaming|and\s+data))?|wireless[\-\s]+charg(?:er|ers|ing)|qi-?compliant|power[\-\s]+transfer|power[\-\s]+transmission|power[\-\s]+conversion|power[\-\s]+beaming|\bwpt\b|\bipt\b|inductive[\-\s]+power|power[\-\s]+delivery|mppt|maximum\s+power[\-\s]+point\s+track(?:er|ing))\b"),
    _c(r"\b(?:battery[\-\s]+(?:chargers?|management|monitoring|protection|balancing)|on-?cell\s+(?:monitoring|balancing)|\bbms\b|coulomb\s+counters?|led\s+(?:matrix\s+)?(?:drivers?|lamp\s+drivers?)|gate[\-\s]+drivers?|gan[\-\s]+drivers?|isolated\s+drivers?|power\s+stages?|supply\s+modulators?|envelope[\-\s]+tracking\s+(?:supply|modulator))\b"),
    _c(r"\b(?:power[- ]factor\s+correction|\bpfc\b|photovoltaic\s+inverters?|power\s+inverters?|motor\s+drives?|\bpmsm\b|\bbldc\b|secondary-?side\s+controller)\b"),
]

# 3. Sensors / MEMS / Biomedical
_SENSOR_PRIMARY = [
    _c(r"\b(?:temperature|thermal|humidity|gas|pressure|magnetic|hall(?:\s+effect)?|optical|piezo(?:electric|-?resistive)?|capacitive|resistive|vibration|chemical|stress|angle(?:\s+and\s+torque)?|torque|multi-?sensor|electrochemical|bio-?potential|biopotential|bio-?impedance|impedance|coriolis|inertial|displacement|strain|force|tactile|touch|biosensors?|immunosensors?|dna|glucose|ph|radiation|microresonant|microwave|dielectric|permittivity|microfluidic|moisture|liquid|bio|vital[\-\s]?sign|fluorescence|hydration|nanopore|flowmeter|respiration|structural\s+health\s+monitoring|bacterial|cellular|intraocular)\s+(?:\S+\s+){0,1}(?:sensors?|sensing|transducers?|interfaces?|readouts?|afes?|front[\-\s]?ends?|monitors?|acquisition)\b"),
    _c(r"\b(?:biosensors?|immunosensors?|biosensing|bio-?sensors?|isfets?|mems|nems|gyroscopes?|accelerometers?|magnetometers?|imus?|resonator\s+sensors?|cantilevers?|microelectrode\s+arrays?|microactuators?|sensor\s+nodes?|wireless\s+sensor(?:\s+nodes?|\s+interface|\s+transceiver|\s+readout)?|strain-?gauge|silicon\s+cochlea)\b"),
    _c(r"\b(?:neural\s+(?:recording|interface|probes?|implants?|stimulators?|stimulation|decoding|signal\s+processing\s+ic)|neuro-?stimulators?|neurostimulators?|neuromodulation|neuromodulators?|optogenetic\w*|bio-?potential\s+recording|stimulation\s+systems?|retinal\s+prosthes(?:is|es)|cochlear|hearing[- ]aids?|brain-?machine|brain-?computer|bci|bmi|pacemakers?|defibrillators?)\b"),
    _c(r"\b(?:ecg|eeg|emg|exg|ppg|spo2|plethysmogram\w*|photoplethysmograph\w*|biomedical|bioelectronic\w*|biochemical|biotechnology|biology-?to-?silicon|biosignal\w*|biochips?|implantable|ingestible|bio-?medical|cytometers?|lab-on-a-chip|microfluidic\w*|ultrasound|ultrasonic|cmut|pmut|impedance\s+tomography|impedance\s+myography|spectrometers?|nmr|mri\b|epr-?on-?a-?chip|magnetic\s+resonance|electronic\s+nose|nose-?on-?a-?chip|surgical|ablation|hyperthermia|dental\s+diagnosis|tissue(?:-equivalent)?\s+(?:characterization|phantoms?)|cell\s+vitality|nanopore|cardiorespiratory|heart\s+signals?|respiration\s+(?:harmonics|sensors?|monitoring)|pulse\s+wave\s+velocity|cerebral-?oxygen|whole-?cell)\b"),
    _c(r"\b(?:capacitance[\-\s]+to[\-\s]+digital|resistance[\-\s]+to[\-\s]+digital|temperature[\-\s]+to[\-\s]+digital|bridge[\-\s]+to[\-\s]+digital|time-delay[\-\s]+to[\-\s]+digital|light[\-\s]+to[\-\s]+digital|resistance\s+sensors?|current-sensing\s+front[\-\s]?ends?|sensor\s+interfaces?|sensor\s+readouts?|frontend\s+ic|read-?out\s+(?:ics?|circuits?|asic|front-?ends?)|event-?driven\s+readout|touch\s+controllers?|stimulators?|potentiostats?|wheatstone\s+bridge|autonulling\s+bridge|spectroscopy|dosimetry|sensing\s+of\s+life|electromagnetic\s+sensor|analog\s+circuits?\s+for\s+sensors?|interface\s+to\s+.*sensors?)\b"),
]

# 4. Data Converters (ADC / DAC / TDC)
_ADC_PRIMARY = [
    _c(r"\b(?:iadcs?|adcs?|dacs?|rfdacs?|rf-?dacs?|analog[\-\s]+to[\-\s]+digital|digital[\-\s]+to[\-\s]+analog|a/d[\-\s]+(?:converters?|conversion)|d/a[\-\s]+(?:converters?|conversion)|data\s+(?:converters?|conversion)|nyquist\s+converters?|time[\-\s]+to[\-\s]+digital\s+converters?|analog[\-\s]+to[\-\s]+time\s+converters?|voltage[\-\s]+to[\-\s]+time\s+converters?|current[\-\s]+to[\-\s]+digital\s+converters?|voltage[\-\s]+to[\-\s]+digital\s+converters?|frequency[\-\s]+to[\-\s]+digital\s+converters?|phase[\-\s]+to[\-\s]+digital\s+converters?|envelope[\-\s]+to[\-\s]+digital\s+converters?|pdm[\-\s]+to[\-\s]+pcm\s+conversion|tdcs?|vtcs?\b(?=\s+(?:for|with|in|using))|successive[- ]approximation\s+(?:converters?|a/d|d/a)|ct-?dsm|dt-?dsm|ct-?sdm|dt-?sdm|ns[\-\s]?sar|ci[\-\s]?sar|noise-shaping[\-\s]+sar)\b"),
    _c(r"\b(?:sar|pipelined|pipeline|flash|folding|interpolating|subranging|time-interleaved|zoom|incremental|noise-shaping|algorithmic|cyclic|slope|dual-slope|vco-?based|continuous-time|discrete-time)\s+(?:adcs?|dacs?|a/d|d/a|quantizers?|data\s+converters?)\b|\bpipelined-?sar\b|\bincremental\s+(?:delta[\-\s]?sigma|sigma[\-\s]?delta)\b"),
    _c(r"\b(?:vco-?based|bandpass|continuous-time|discrete-time|mash)\s+(?:sigma[\-\s]?delta|delta[\-\s]?sigma|dsm|sdm)\b"),
    _c(r"\b(?:sigma[\-\s]?delta|delta[\-\s]?sigma|dsm|sdm)\s+(?:modulators?|modulation|adcs?|iadcs?|dacs?|a/d|d/a|converters?|quantizers?)\b|\b(?:dsm|sdm)\b|\blevel[\-\s]?crossing\s+(?:adcs?|modulators?|samplers?|quantizers?)\b"),
    _c(r"\b(?:current-steering|r-2r|capacitor-array|charge-redistribution|idacs?|rdacs?|mdacs?|direct\s+digitization)\b"),
    _c(r"\b(?:quantizers?|sample[\-\s]+and[\-\s]+hold|track[\-\s]+and[\-\s]+hold|bootstrapped\s+(?:switch|switches|samplers?)|oscilloscopes?)\b"),
]

# 5. PLL / DLL / Clocks / Oscillators / Frequency Synthesis
_PLL_PRIMARY = [
    _c(r"\b(?:adplls?|dplls?|mdlls?|ssplls?|bbplls?|splls?|plls?|dlls?|flls?|phase[\-\s]+locked[\-\s]?loops?|delay[\-\s]+locked[\-\s]?loops?|frequency[\-\s]+locked[\-\s]?loops?|synchronous\s+mirror\s+delay|multiphase\s+locking)\b"),
    _c(r"\b(?:frequency\s+synthesizers?|synthesizers?|frequency\s+synthesis|direct\s+digital\s+(?:frequency\s+)?synthesizers?|dds\b|clock\s+(?:generators?|generation|multipliers?|distribution|networks?|recovery\s+plls?|trees?|deskew|timing\s+adjustment)|clocking\s+(?:architecture|scheme|circuit|network)|resonant\s+clock(?:ing)?|spread-?spectrum\s+clocks?|sscg|real-?time\s+clock|\brtc\b(?=\s+(?:using|with|for|in|achieving))|duty[\-\s]+cycle\s+(?:correct\w*|calibrat\w*|adjust\w*|control\w*))\b"),
    _c(r"\b(?:[qilrt]*vcos?|lc-?vcos?|ring-?vcos?|dcos?|ncos?|dros?|(?:lc|ring|crystal|mems|relaxation|harmonic|rc|colpitts|quadrature|multi-?core|rotary|push-?push|dielectric\s+resonator|optoelectronic|microwave|millimeter-?wave|mm-?wave|sub-?thz|thz|cmos|sige|gan|inp|gaas)\s+oscillators?|rc\s+timers?|xo|x0|tcxo|vcxo|injection-locked\s+(?:oscillators?|frequency|rings?|multipliers?|dividers?|phase\s+detector)|ilro|ilfd)\b"),
    _c(r"\b(?:frequency[\-\s]+(?:multipliers?|doublers?|triplers?|quadruplers?|halvers?|dividers?|references?|generators?|stabiliz\w*)|distributed\s+(?:doublers?|triplers?)|harmonic\s+generators?|programmable\s+dividers?|lo\s+(?:generators?|distribution)|prescalers?|phase\s+(?:interpolators?|detectors?)|digital-?to-?time\s+converters?|dtcs?|time\s+amplifiers?)\b"),
    _c(r"\bdelay[\-\s]+lines?\b"),
]

# 6. High-Speed IO / SerDes / Wireline / Optical & Photonic Links
_IO_PRIMARY = [
    _c(r"\b(?:serdes|wireline|backplane|serial\s+links?|on-chip\s+links?|low-swing\s+links?|data\s+links?|forwarded-clock\s+i/?o|source-synchronous|source\s+synchronous|high-?speed\s+i/?o|i/?os?\s+(?:links?|interfaces?|transceivers?|receivers?|transmitters?|buffers?|circuits?|phys?)|power\s+of\s+i/?os|tolerant\s+i/?o|bus\s+interfaces?|short-?reach\s+.*interfaces?|pin-?efficient\s+interfaces?|simultaneous\s+bidirectional|die-to-die|d2d|ucie|chip-to-chip|chiplet\s+(?:interconnects?|interfaces?|links?)|through-silicon\s+interconnects?|proximity\s+communication|inductive[\-\s]+coupling\s+(?:link|transceiver|interface|interconnect|communication)|wireless\s+superconnect|eye-opening\s+monitor|signal\s+integrity)\b"),
    _c(r"\b(?:cdrs?|clock\s+and\s+data\s+recovery|clock-?and-?data-?recovery|timing\s+recovery|crosspoint\s+switch(?:es)?)\b"),
    _c(r"\b(?:pam-?[234678n]|(?:4/2\s+)?pam\s+pre-?emphasis|pre-?emphasis\s+transmitters?|nrz|duobinary|discrete\s+multitone|dmt)\b(?:\s+(?:wireline|transceivers?|receivers?|transmitters?|links?|drivers?|serdes|phys?|i/?o|equaliz\w*|signaling))?"),
    _c(r"\b(?:ffe|dfe|ctle|feed-?forward\s+equaliz\w*|decision-?feedback\s+equaliz\w*|linear\s+equaliz\w*|equaliz(?:ers?|ing|ed|ation))\b"),
    _c(r"\b(?:optical\s+(?:\S+\s+){0,2}(?:receivers?|receicers?|transmitters?|transceivers?|links?|interconnects?|engines?|routers?|networks?|modulators?|wdm|switches?|communications?)|photonic\s+(?:interposers?|links?|transceivers?|routers?|switches?|i/?o|integrated\s+circuits?)|silicon\s+photonics|co-packaged\s+optics|cpo|fiber-?optic\w*|vcsel\w*|mach-zehnder|mzm|laser\s+drivers?|transimpedance\s+amplifiers?|tias?|photoreceivers?|photodetectors?|photodiodes?|microwave\s+photonic(?:s)?\s+(?:links?|receivers?|transmitters?|phase|delay|filter|beamform|radar))\b"),
    _c(r"\b(?:pcie|pci\s+express|ethernet|10gbase|100gbe|400gbe|800gbe|usb\s*[234]?|hdmi|displayport|sata|sonet|sdh|cpri|mipi|lvds|sfi-?5|hypertransport|infiniband|gpon|xgs-?pon|\bpon\b(?=\s|$)|burst-?mode\s+.*(?:transmitter|receiver))\b"),
    _c(r"\b(?:serializers?|deserializers?|(?:\d+:\d+\s+)?demultiplexers?\b.*gb/s|multiplexing\s+and\s+demultiplexing|line\s+drivers?|cable\s+drivers?|memory\s+interfaces?|(?:hbm\d?|ddr\d?|lpddr\d?x?|gddr\d?x?)\s+(?:phys?|interfaces?|i/?o|transceivers?|receivers?|transmitters?|links?)|prbs\s+generators?|high-speed\s+(?:transceivers?|links?|interfaces?))\b"),
    _c(r"(?:\d+(?:\.\d+)?)\s*[-]?\s*(?:gb/s|gbps|gbit/s|gbaud|tb/s)(?:/\w+|\b).*\b(?:transceivers?|receivers?|transmitters?|interfaces?|links?|drivers?|phys?|i/?o|interconnects?)\b"),
]

# 7. Filters (Analog, Digital, and RF/Microwave Filters / Diplexers / Multiplexers)
_FILTER_PRIMARY = [
    _c(r"\b(?:low-?pass|band-?pass|band-?stop|high-?pass|all-?pass|notch|dual-?band|tri-?band|quad-?band|multi-?band|wideband|ultra-?wideband|balanced|differential|channel[- ]selection|channel[- ]select|anti-?aliasing|polyphase|n-path|gm-?c|ota-?c|active-?rc|mosfet-?c|switched[\-\s]?capacitor|sc|continuous-time|discrete-time|fir|iir|cic\b|adaptive|matched|transversal|track(?:ing)?|biquad|elliptic|butterworth|chebyshev|passive|tunable|reconfigurable|absorptive|reflectionless|complex|harmonic-?rejection|preselect|auditory|post|waveguide|cavity|microstrip|coaxial|dielectric|siw|substrate\s+integrated\s+waveguide|planar|acoustic|saw|baw|fbar|mems|combline|interdigital|hairpin|coupled-?line|stub-?loaded|lumped-?element|microwave|rf)\s+(?:filters?|lpfs?|bpfs?|hpfs?|bsfs?|apfs?)\b"),
    _c(r"\b(?:diplexers?|triplexers?|quadruplexers?|multiplexers?(?=\s+(?:using|with|based|in|for|on|,|$))|filter\s+banks?|filtering\s+(?:antennas?|power\s+dividers?|couplers?|baluns?|switches?|attenuators?|amplifiers?|transformers?|crossovers?)|coupling\s+matrix|frequency[\-\s]selective\s+(?:limiters?|absorbers?)|attenuation\s+poles?|stopband\s+(?:characteristic|suppression|response|singlet)|all-?pass\s+networks?|\b(?:lpf|bpf|hpf|bsf)\b(?=\s+(?:for|with|using|in|based|achieving)))"),
    _c(r"(?<!color\s)(?<!kalman\s)(?<!particle\s)(?<!bayesian\s)(?<!wiener\s)(?<!spatial\s)(?<!command\s)(?<!zero-phase\s)\b(?:filters?|biquads?|digital\s+filtering|analog\s+filtering|spectral\s+factorization)\b(?!\s+(?:pll|for\s+pll))\b"),
]

# 8. Memory & Compute-in-Memory
_MEMORY_PRIMARY = [
    _c(r"\b(?:e?srams?|e?drams?|sdrams?|e?mrams?|stt-?mrams?|sot-?mrams?|rerams?|rrams?|pcrams?|epcms?|prams?|frams?|\w*ferams?(?:tm)?|fefets?|e?nvms?|non-?volatile\s+memor(?:y|ies)|e?flash|3-?d\s+nand|v-?nand|vnand|nand\s+flash|nor\s+flash|eeproms?|eproms?|roms?|otps?|mtps?|efuses?|tcams?|cams?|content-addressable\s+memor(?:y|ies)|gain-?cells?|register\s+files?|ferroelectric\s+ram|selector\s+only\s+memory|universal\s+selector|\bram\b|gddr\d?x?|lpddr\d?x?|hbm\d?|ddr[345]\b|phase[\-\s]?change\s+memor(?:y|ies)|embedded\s+pcm\b|magnetic\s+tunnel\s+junction|\bmtjs?\b|ovonic\s+threshold\s+switch\w*|\bots\s+selector)\b"),
    _c(r"\b(?:compute-?in-?memory|computing-?in-?memory|in-?memory\s+comput\w*|processing-?in-?memory|function-?in-?memory|cim|pim|imc|cimc|acim|dcim)\b"),
    _c(r"\b(?:memory\s+(?:macros?|arrays?|chips?|cells?|compilers?|controllers?|subsystems?)|embedded\s+memor(?:y|ies)|sense\s+amplifiers?|wordlines?|bitlines?|caches?\s+(?:macros?|arrays?|sram)|solid-state\s+drives?|ssds?|1t1c|2t0c|1s1r|1t1r|1t2r|3d\s+xpoint|ferroelectric\s+tunnel(?:ing)?\s+junction|ftj\b)\b"),
    _c(r"\bmemor(?:y|ies)\b(?!.*\b(?:reduced\s+(?:external\s+)?memory|memory\s+hierarchy|memory-adaptive|shape-memory|memory\s+effect|memory\s+polynomial)\b)"),
]

# 9. RF / Power Amplifier / Mixer / Wireless Transceivers / Radar (Active RF & Wireless Systems)
_RF_PRIMARY = [
    _c(r"\b(?:rfics?|mmics?|lnas?|lnvas?|lntas?|hpas?\b|low-?noise\s+(?:transconductance\s+)?amplifiers?|power\s+amplifiers?|doherty|outphasing|chireix|load-?modulated\s+balanced|lmba\b|linc\s+(?:transmitters?|architecture|pa)|digital\s+pas?|dpas?|scpas?|sfcpas?|switched[\-\s]?capacitor\s+pas?|digital\s+predistortion|digital\s+pre-?distortion|dpd\b|envelope[\-\s]+tracking\s+(?:pa|power\s+amplifier|transmitter)|mixers?|up-?converters?|down-?converters?|up[\-\s]down\s+converters?|up\s+and\s+down\s+converters?|frequency\s+converters?|t/r\s+switch(?:es)?|rf\s+switch(?:es)?|cmos\s+switch(?:es)?|antenna\s+switch(?:es)?|spdt\s+switch|sp[0-9]t\s+switch|beamformers?|beam-?forming\s+(?:integrated\s+)?(?:ic|ics|chip|transceiver|receiver|transmitter|front-?end)|beam-?space\s+arrays?|phased-?array\s+(?:transceivers?|receivers?|transmitters?|ics?|front-?ends?|chips?|beamformers?))\b"),
    _c(r"\bclass-?(?:e|f|f-1|j|ab|b|c|d-1|g|h)\s+(?:\S+\s+){0,2}(?:pas?|power\s+amplifiers?)\b"),
    _c(r"\b(?:radars?|fmcw|pmcw|uwb|ultra-?wideband|wake-?up\s+(?:receivers?|radios?|rx|tx)|wakeup\s+(?:and\s+data\s+)?(?:receivers?|radios?|rx|tx)|wurx|super-?regenerative|superregenerative|mixer-?first|n-?path\s+(?:receivers?|transceivers?|front[\-\s]?ends?|mixers?|amplifiers?)|image[\-\s]rejection|image-?reject\w*|rfid|nfc|backscatter(?:ing)?|harmonic\s+transponders?|six-?port\s+(?:transceiver|receiver|modulator|correlator|reflectometer))\b"),
    _c(r"\b(?:ble|bluetooth|wi-?fi|wlans?|wireless\s+lan|802\.11\w*|zigbee|802\.15\.4|lorawan|lora|nb-iot|lte|5g|6g|gsm|gprs|(?:gsm|gprs|wcdma)/edge|edge/(?:gsm|gprs|wcdma)|evolved\s+edge|cdma|wcdma|gps|gnss|dvb|tv\s+tuners?|software-?defined\s+radios?|sdr|cognitive\s+radios?|satcom|fdd\s+radios?|ads-?b\s+(?:chipset|receiver|transceiver)|iot\s+tag)\b"),
    _c(r"\bedge\s+(?:standard|radio|transceivers?|transmitters?|receivers?|baseband|soc|pas?|power\s+amplifiers?|cellular)\b"),
    _c(r"\bpolar\s+(?:cmos\s+|sige\s+|gan\s+)?(?:modulators?|modulation|transmitters?|phased-?arrays?|pas?|scpas?|loop\s+transmitters?)\b|\b(?:cmos|sige|gan|gaas|inp|rf|mm-?wave|sub-?thz|thz|watt-?class|linear|broadband|wideband|dual-?band|multiband|distributed|cascode|stacked|differential|balanced)\s+(?:\S+\s+){0,2}pas?\b"),
    _c(r"(?:\b(?:mm-?wave|millimeter-?wave|sub-?thz|thz|terahertz|k-?band|ka-?band|q-?band|v-?band|w-?band|e-?band|d-?band|g-?band|x-?band|ku-?band|s-?band|c-?band|l-?band|uhf|vhf|ism-?band|fr2\s+band)|(?:\d+(?:\.\d+)?)\s*[-]?\s*(?:ghz|thz))\s+(?:\S+\s+){0,7}(?:transceivers?|receivers?|transmitters?|front[\-\s]?ends?|amplifiers?|pas?|lnas?|mixers?|modulators?|demodulators?|detectors?|attenuators?|limiters?|switches?|radios?|sources?|arrays?)\b"),
    _c(r"\b(?:wireless|radio|direct[\-\s]conversion|direct[\-\s]sampling|superheterodyne|sub-?harmonic|wideband|digital|polar|cartesian|noise-?cancel(?:l)?ing|quadrature|cellular|2g|3g|4g|saw-?less|ulp|c?ofdm|dect|fm|ask|psk|qpsk|8psk|oqpsk|fsk|gfsk|msk|8-vsb|human\s+body\s+communication|body[- ]channel(?:\s+communication)?)\s+(?:\S+\s+){0,2}(?:transceivers?|receivers?|transmitters?|demodulators?|front[\-\s]?ends?|radios?|pas?)\b"),
    _c(r"\b(?:front[\-\s]?end\s+modules?|fem\b|rf\s+front[\-\s]?ends?|rx\s+front[\-\s]?ends?|tx\s+front[\-\s]?ends?|receiver\s+front[\-\s]?ends?|transmitter\s+front[\-\s]?ends?|body[\-\s]area\s+(?:sensor\s+)?networks?|self-interference\s+(?:cancellation|rejection)|in-?band\s+full-?duplex|harmonic\s+rejection|filtering-by-aliasing|(?:rf|cmos|step)\s+attenuators?|im3\s+cancellation|vector\s+modulators?|direct\s+modulators?|lo\s+modulators?|i/q\s+modulators?|rf\s+power\s+detectors?|load-?pull|source-?pull|active\s+load\s+modulation|intermodulation\s+distortion|lo[\-\s]leakage|concurrent\s+dual-?band|channelizers?)\b"),
]

# 10. Antennas / Microwave Passives / Electromagnetics
_ANTENNA_EM_PRIMARY = [
    _c(r"\b(?:antennas?|antenna\s+arrays?|patch\s+antennas?|slot\s+antennas?|dipole\s+antennas?|monopole\s+antennas?|horn\s+antennas?|leaky-?wave\s+antennas?|mimo\s+antennas?|on-?chip\s+antennas?|antenna-?in-?package|aip\b|reflectarrays?|transmitarrays?|radiators?|radiator\s+arrays?|phased\s+arrays?|phased-?arrays?|frequency\s+diverse\s+arrays?|beam-?steering|beam-?steerable|beam-?forming\s+networks?|butler\s+matrix|rotman\s+lens|luneburg\s+lens|lens\s+antennas?|bessel-?beam\s+launcher|lens-?based\s+sensor|em\s+tag|direction-?finding)\b"),
    _c(r"\b(?:waveguides?|substrate\s+integrated\s+waveguides?|siw\b|hmsiw\b|ridge\s+gap\s+waveguides?|microstrips?|coplanar\s+waveguides?|cpw\b|striplines?|transmission[\-\s]lines?|coupled[\-\s]+lines?|spoof\s+surface\s+plasmon|sspp\b|slow-?wave\s+(?:structures?|transmission|waveguides?)|interconnects?\s+at\s+\d+\s*ghz|orthomode\s+transducers?|mode\s+converters?|te\d+/te\d+|via-?holes?)\b"),
    _c(r"\b(?:directional\s+couplers?|hybrid\s+couplers?|(?:90|180)[°\-\s]*hybrids?|uniplanar\s+.*hybrid|branch-?line\s+couplers?|rat-?race\s+couplers?|lange\s+couplers?|couplers?|power\s+dividers?|power\s+combiners?|power\s+dividing\s+and\s+combining|wilkinson\s+(?:power\s+)?(?:dividers?|combiners?)|gysel|magic-?t|baluns?|circulators?|isolators?|gyrators?\s+at\s+microwave|duplexers?|phase\s+shifters?|true[\-\s]+time[\-\s]+delay|ttd\b|negative\s+group\s+delay|group\s+delay\s+(?:circuit|network|equalizer|performance|microwave)|impedance\s+matching\s+networks?|impedance\s+(?:transformers?|tuners?)|matching\s+networks?|tuners?\s+for\s+rf|stubs?|switching\s+matrices|mutual\s+coupling|defected\s+ground|orbital\s+angular\s+momentum)\b"),
    _c(r"\b(?:metamaterials?|metasurfaces?|reconfigurable\s+intelligent\s+surfaces?|ris\b|frequency[\-\s]+selective\s+surfaces?|fss\b|absorbers?|electromagnetic\s+bandgap|ebg\b|artificial\s+magnetic\s+conductors?|amc\b|radomes?|polarization\s+converters?|polarizers?|chiral\s+structures?|nonreciprocal\s+(?:components?|devices?|waveguides?|metasurfaces?|networks?)|floquet|time-?modulated\s+(?:arrays?|metasurfaces?|lines?))\b"),
    _c(r"\b(?:resonators?|dielectric\s+resonators?|resonant\s+cavit(?:y|ies)|cavity\s+(?:resonators?|perturbation)|ellipsoidal\s+cavities|split-?ring\s+resonators?|srrs?|csrrs?|coaxial\s+resonators?|whispering-?gallery|helmholtz|acoustic\s+(?:resonators?|waves?)|baw\s+resonators?|saw\s+resonators?|fbar\b|lamb-?wave\s+resonators?|resonant\s+loop|microwave\s+acoustic\s+device)\b"),
    _c(r"\b(?:electromagnetic\s+(?:modeling|simulation|analysis|scattering|compatibility|interference|field|wave|solver|energy|radiation|bandgap|characterization|sensing)|fdtd\b|finite-?difference\s+time-?domain|finite[\-\s]element\s+time[\-\s]domain|finite\s+elements?\b.*(?:waveguide|cavity|electromagnetic|microwave|antenna|scattering|maxwell)|discontinuous\s+galerkin|space\s+mapping|transmission-?line-?matrix|\btlm\b|peec\b|partial-?element\s+equivalent|pml\b|perfectly\s+matched\s+layer|method\s+of\s+moments|\bmom\b(?=\s+(?:analysis|method|formulation|solver|solutions?|for))|finite\s+element\s+method\s+for\s+(?:em|electromagnetic|microwave)|integral[- ]equations?|s-?parameters?|scattering\s+(?:parameters?|matrix|analysis|from|by|of)|inverse\s+scattering|reflection-?coefficient\s+measurement|(?:vector|analog)\s+network\s+analyzers?|vector\s+signal\s+analyzers?|vnas?\b|frequency\s+extension\s+module|calibration\s+(?:of\s+vna|for\s+on-?wafer|trl|solt|multiline|standards?)|on-?wafer\s+(?:probing|calibration|measurement)|near[\-\s]+field\s+(?:scanning|measurement|measurements|imaging|probe|transformation|coupling|millimeter-?wave)|emi\s+measurement|radar\s+cross\s+section|rcs\b|specific\s+absorption\s+rate|permittivity\s+(?:measurement|extraction|characterization)|complex\s+permittivity|effective\s+permittivity|dielectric\s+(?:characterization|measurement|properties|constant|spectroscopy|bodies|slabs?|loaded|waveguides?)|microwave\s+(?:heating|chemistry|plasma|tomography|microscopy|measurements?|characterization|components?|networks?|passive|signal\s+generation|circuit|frequencies)|planar\s+microwave|millimeter-?wave\s+microscopy|terahertz\s+frequencies|photonic\s+(?:generation|down-?conversion)|fiber\s+bragg|shielding\s+effectiveness|wave\s+propagation|modal\s+analysis|mode\s+(?:matching|conversion)|green'?s\s+functions?|vector\s+fitting|rational\s+macromodel|periodic\s+structures?|coaxial\s+(?:cavity|line|probe|connector|transition)|waveguide\s+(?:transition|bend|junction|discontinuity|iris|flange|twist|power)|microstrip\s+(?:line|patch|transition|discontinuity|bend|stub|via|coupled)|stripline\s+(?:transition|discontinuity|coupled)|nonradiative\s+dielectric|nrd\b|(?:hexa)?ferrites?\b|superconducting\s+(?:resonator|filter|transmission|microwave|coplanar|rough\s+interfaces)|microwave\s+photonic(?:s)?|optoelectronic\s+(?:microwave|measurement|sampling)|electric\s+field\s+(?:sensor|probe|measurement|distribution)|traveling-?wave|maxwell(?:'s)?\s+(?:equations?|eigenvalue|thermal))\b"),
]

# 11. Analog Building Blocks
_ANALOG_PRIMARY = [
    _c(r"\b(?:op-?amps?|opamps?|operational\s+amplifiers?|otas?|operational\s+transconductance\s+amplifiers?|instrumentation\s+amplifiers?|chopper\s+amplifiers?|auto-?zero(?:ing)?\s+amplifiers?|differential\s+amplifiers?|programmable-?gain\s+amplifiers?|variable-?gain\s+amplifiers?|pgas?|ring\s+amplifiers?|current-?sense\s+amplifiers?|distributed\s+amplifiers?|wideband\s+amplifiers?|broadband\s+amplifiers?|isolation\s+amplifiers?|limiting\s+amplifiers?|preamplifiers?|current\s+conveyors?|ccii\b|cfoas?|current-?feedback\s+amplifiers?)\b"),
    _c(r"\bvariable-?gain\s+amplifier\b|(?<!camera\s)(?<!fps\s)\bvga\b(?!.*\b(?:fps|camera|image|pixel|lcd|oled|display|vision|slam|resolution|endoscope)\b)"),
    _c(r"\b(?:band-?gap|bgrs?|voltage\s+references?|current\s+references?|temperature-compensated\s+references?)\b"),
    _c(r"\b(?:comparators?|dynamic\s+comparators?|latch-?type\s+comparators?|strongarm)\b"),
    _c(r"\b(?:class-?d|class-?ab|class-?g|class-?h)\s+(?:audio\s+|stereo\s+|speaker\s+|piezoelectric\s+)?(?:amplifiers?|output\s+stages?|drivers?)\b|\b(?:audio\s+(?:amplifiers?|decoders?|codecs?)|headphone\s+(?:amplifiers?|drivers?)|speaker\s+(?:amplifiers?|drivers?))\b"),
    _c(r"\b(?:current\s+mirrors?|capacitor\s+multipliers?|gyrators?|integrators?|source\s+followers?|transconductance\s+|translinear|nullors?|chopping\s+technique|automatic\s+gain\s+control|analog\s+(?:multipliers?|front[\-\s]?ends?|signal\s+processors?|computing|cross-?correlator|circuits?|interface|pattern\s+classifier)|switched[\-\s]?capacitor\s+circuits?|switched[\-\s]?current|unity-?gain\s+buffers?|active\s+inductors?|negative\s+impedance\s+converters?|memristors?\s+(?:emulator|bridge)|linear\s+analog\s+circuits?|switched\s+linear\s+circuits?|fractional-?order\s+(?:capacitors?|inductors?|elements?)|class[\-\s]ab\s+(?:output|stage|buffer|circuit|driver|amplifier))\b"),
    _c(r"\b(?:current\s+sensors?|power[\-\s]+supply[\-\s]+noise\s+(?:analyzers?|canceller)|on-?chip\s+noise\s+canceller|level\s+shifters?)\b"),
]

# 12. Processors / DSP / Digital Logic / AI Hardware / Security / VLSI Architecture
_DIGITAL_PRIMARY = [
    _c(r"\b(?:microprocessors?|multiprocessors?|processors?|supercomputers?|cpus?|gpus?|npus?|tpus?|dpus?|dsps?|microcontrollers?|mcus?|socs?|mpsocs?|system-on-chips?|system-on-a-chip|system\s+on\s+a\s+chip|internet-?on-?a-?chip|fpgas?|cgras?|coprocessors?|co-processors?|neural\s+engines?|inference\s+engines?|compute\s+engines?|decoding\s+engines?|processing\s+units?)\b"),
    _c(r"\b(?:accelerators?|hardware\s+(?:acceleration|accelerator|architecture|architectures|implementation|implementations|design|engine|self-?organizing\s+map)|hardware/software\s+co-?design|vlsi\s+(?:architecture|architectures|implementation|implementations|design)|asic\s+(?:implementation|architecture|design)|(?:cnn|dnn|gnn|rnn|snn|vit|transformer|diffusion|llms?|large\s+language\s+models?|generative\s+ai|ml|ai|deep\s+learning|tinyml|neural\s+network)\s+(?:accelerators?|processors?|chips?|hardware|engines?|socs?|inference|quantization|acceleration|architecture|architectures|kws|um\b)|(?:cnn|dnn|gnn|rnn|snn)[\-\s](?:based\s+)?(?:read\s+channel|vad|voice\s+activity|detector|locomotion|chip|um\b|settling)|\b(?:llms?|large\s+language\s+models?|gemm|verilog)\b|neuromorphic|spiking\s+neural\s+(?:chips?|processors?|accelerators?|hardware|circuits?|cores?)|autoencoders?\b(?=\s+with|\s+in|\s+for|\s+on)|[il]sing\s+(?:chips?|machines?|solvers?|processors?|comput\w*)|potts\s+machines?|(?:k-?)?sat\s+solvers?|boolean\s+satisfiability\s+solvers?|eigenpair\s+solvers?|hyperdimensional|systolic\s+arrays?|slam\s+(?:accelerators?|processors?)|gaussian\s+splatting|homomorphic|keyword[\-\s]+spotting|\bkws\b|(?:mining|dataflow)\s+(?:asics?|architectures?|accelerators?|processors?)|reservoir\s+computing|probabilistic-?bit|p-?bits?)\b"),
    _c(r"\b(?:vliw|risc-?v|risc|x86|simd|superscalar|out-of-order|network-on-chips?|nocs?|chiplets?|multi-?core|\d+-core|many-?core|coarse-grained\s+reconfigurable|programmable\s+logic|reconfigurable\s+logic|instruction\s+buffers?|dct\s+cores?|fft\s+(?:processors?|architectures?|accelerators?)|cordic\b|logarithmic\s+converters?|constant\s+multiplication|modular\s+multiplication|state\s+machines?|cellular\s+automata|spiking\s+neurons?|approximate\s+(?:\S+\s+){0,2}(?:adders?|multipliers?|computing|circuits?)|(?:booth|radix-?\d+|wallace|dadda|modular|montgomery|finite-?field|galois|systolic|pipelined|parallel|serial|low-?power|digital)\s+(?:\S+\s+){0,2}(?:multipliers?|adders?|dividers?|squarers?|accumulators?)|over\s+gf\s*\(|galois\s+field|finite[\-\s]field\s+(?:arithmetic|multiplier|inverter|processor)|residue\s+number\s+system|rns\b|stochastic\s+computing|posit\s+arithmetic|floating-?point\s+(?:units?|multipliers?|adders?))\b"),
    _c(r"\b(?:ldpc|low[\-\s]density\s+parity[\-\s]check|viterbi|forward\s+error\s+correction|polar\s+codes?|orbgrand|grand\w*\s+decoder|ordept\s+decoder|ctc\s+decoder|cabac\s+(?:decoder|encoder)|huffman\s+(?:decoder|encoder|codec)|compression\s+(?:codec|ip|engine|chip|encoder|decoder|accelerator|lsi)|deflate\s+compression|k-?best\s+.*detector)\b|\b(?:turbo|polar|fec|grand|bch|reed-?solomon|crc)\s+(?:code\s+|channel\s+)?(?:decoders?|encoders?|codecs?|decoding|encoding)\b|\b(?:h\.?26[456]|hevc|vvc|av1|vp9|mpeg-?[24]|jpeg)\b|\bvideo\s+(?:decoders?|encoders?|codecs?|processors?|lsi)\b"),
    _c(r"\b(?:aes|rsa|ecc|sha-?(?:2|3|256|512)|crypto\w*|post-?quantum|pqc|kyber|dilithium|pufs?|physical(?:ly)?\s+unclonable|trngs?|true\s+random\s+number|random\s+number\s+generators?|hardware\s+security|physical\s+security|logic\s+camouflaging|counterfeit\s+ic|voltage-?probing\s+attack|side-?channel|encryption|decryption|authentication\s+ics?|fault-?injection\s+attack)\b"),
    _c(r"\b(?:adders?|alus?|mac\s+arrays?|\d+mac\b|flip-?flops?|latches?|standard\s+cells?|digital\s+logic|current-?mode\s+logic|cml\b|clock-?gating|power[\-\s]?gating|domino\s+logic|sub-?threshold\s+(?:logic|design|circuits?)|adiabatic\s+(?:gates?|logic|circuits?)|asynchronous\s+(?:circuits?|logic|pipelines?|datapath)|quantum(?:-inspired)?\s+(?:computing|computers?|controllers?|processors?|circuits?|photonics|emulation|technology|systems?)|cryo-?(?:cmos|bicmos)\s+(?:controllers?|qubits?)|qubits?)\b"),
    _c(r"\b(?:mimo\s+(?:\S+\s+){0,2}detect(?:or|ion)|speech\s+recogniz\w*|gesture\s+recognition|voice\s+activity\s+detector|svm[\-\s]training)\b.*(?:\bcmos\b|\d+\s*nm|\d+\s*[munµ]w|\d+\s*mm2|\bmb/s|\bgb/s|\bgbps|\bchip|\basics?|\bfpga|\bvlsi|\bengine|\bon-?chip)|\b(?:\bcmos\b|\d+\s*nm|\d+\s*[munµ]w|\d+\s*mm2|\bon-?chip).*\b(?:mimo\s+(?:\S+\s+){0,2}detect(?:or|ion)|speech\s+recogniz\w*|gesture\s+recognition|voice\s+activity\s+detector|svm[\-\s]training)\b"),
]

# 13. Device / Process / Modeling / Reliability / EDA / Packaging
_DEVICE_PRIMARY = [
    _c(r"\b(?:esd|electrostatic\s+discharge|cdm|hbm\s+esd|latch-?up|latchup)\b"),
    _c(r"\b(?:compact\s+model\w*|bsim\w*|psp\s+model|mosfet\s+models?|hemt\s+models?|hbt\s+models?|spice\s+(?:models?|simulations?|macromodels?)|macromodel\w*|behavioral\s+modeling|tcad|device\s+modeling|interconnect\s+(?:modeling|trees?)|distributed\s+rlc\s+model|parasitic\s+extraction|de-?embedding|inductance\s+(?:modeling|extraction)|spiral\s+inductors?|on-?chip\s+(?:inductors?|transformers?|capacitors?)|waveform\s+relaxation|steep-?slope\s+device)\b"),
    _c(r"\b(?:reliability|aging|nbti|pbti|bti|hci|hot-?carrier|tddb|oxide\s+breakdown|electromigration|soft\s+errors?|ser\b|seu\b|single-event|single-?node\s+upset|radiation[- ](?:hard|tolerant|effects?)|random\s+telegraph\s+noise|rtn\b|failure\s+mechanisms?|thermal\s+(?:coupling|testing|modeling|management|dissipation)|self-?\s+and\s+cross-?heating)\b"),
    _c(r"\b(?:process\s+(?:variab\w*|control)|variability|within-?die\s+variations?|mismatch\s+characteriz\w*|yield\s+(?:enhancement|optimization|increase)|parametric\s+yield|design\s+for\s+manufacturability|\bdfm\b|optical\s+proximity\s+correction|opc|design[\-\s]technology\s+co[\-\s]?optimization|dtco|stco|predictive\s+technology\s+models?|lithography|patterning|atomic\s+layer\s+deposition|ald\b|epitaxy|epitaxial|annealing|cmp\b.*(?:low-?k|cu|wafer)|deep\s+sub-?micron|thin\s+films?|rmg\s+technology|replacement\s+metal\s+gate|direct\s+silicon\s+bonding|sub-?threshold\s+leakage)\b"),
    _c(r"\b(?:atpg|bist|built-in\s+self-test|self-?test\s+methodology|dft|design\s+for\s+test\w*|testability|scan\s+chains?|fault\s+(?:tolerance|simulation)|eda\b|ams\s+verification|physical\s+(?:design|verification)|placement\s+and\s+routing|static\s+timing\s+analysis|wire\s+planning|analog\s+circuit\s+sizing|sizing\s+of\s+analog|circuit\s+tolerance\s+analysis)\b"),
    _c(r"\b(?:wafer-level\s+packaging|advanced\s+package|flip-?chip|3-?d\s+integration|three-dimensional\s+integration|3-?d\s+integrated|3-?d-?ics?\b|3dics?\b|multi-die\s+integration|tsv-?based|tsv\s+(?:interposers?|technology|testing)|ntsv\b|active\s+tsv\s+interposers?|silicon\s+interposers?|system-in-package|sip\b|hybrid\s+bonding|wafer-?on-?wafer|chip-?on-?wafer|backside\s+(?:power|pdn|contact|interconnect)|bspdn\b|buried\s+power\s+rail|beol\b|damascene|semi-?damascene|heterogeneous\s+integration|organic\s+(?:cmos|inverters?|transistors?|tfts?)|printed\s+(?:electronics|cmos|tfts?))\b"),
    _c(r"\b(?:finfets?|fdsoi|fd-?soi|etsoi|gaa|gaafets?|gate-?all-?around|cfets?|3dsfet|mugfets?|nanosheets?|nanowires?|tfets?|ncfets?|cntfets?|nmosfets?|pmosfets?|cmosfets?|nfets?|pfets?|pmos\b.*(?:sige|etch|regrowth|strain|gate)|nmos\b.*(?:strain|gate|channel)|igzo|a-?igzo|in2o3|zno\b|iii-?v\b|ito\s+tfts?|oxide\s+semiconductor|mos2|wse2|ws2|graphene|carbon\s+nanotubes?|2-?d\s+(?:materials?|transistors?|fets?|nmos|pmos|channels?)|(?:algan/)?gan\s+(?:hemts?|fets?|mosfets?|switches?|devices?)|sic\s+(?:mosfets?|diodes?|devices?|trench)|ga2o3|inp\s+(?:hbts?|dhbts?|hemts?)|gaas\s+(?:p?hemts?|hbts?)|sige(?::c)?\s+(?:hbts?|bicmos\s+technology|channels?|source-?drain|s/d|source/drain)|high-?k|metal\s+gates?|gate\s+(?:dielectrics?|stacks?|leakage|oxide)|hfo2|hfsion|hflao|sio2|sioch|low-?k\s+(?:dielectric|interconnect|sioch)|cu-?interconnects?|copper\s+interconnects?|fusi\b|silicides?|salicide|strained[\-\s](?:si|soi|silicon|channel|cmos)|esige|stress\s+(?:liner|memorization|proximity)|cesl\b|shallow\s+trench\s+isolation|work\s+functions?|eot\b|poly-?si|hzo\b|ferroelectric\s+(?:transistors?|capacitors?|films?|hf)|cmos\s+(?:transistors?|technology|platform|integration)|mosfet\s+harmonic|schottky\s+(?:diodes?|barrier)|varactors?|pin\s+diodes?|1/f\s+noise|flicker\s+noise|heterodimensional\s+contacts?|split[\-\s]gate\s+cell|hole\s+mobility|electron\s+mobility)\b"),
    _c(r"\b(?:cmos|technology|device|interconnect|transistor|contact|gate|channel)\s+(?:scaling|resistance|resistivity|engineering|mobility|stack|leakage)\b"),
]

# ---------------------------------------------------------------------------
# Pass 2: 2 CAS Theory & Algorithm Buckets (evaluated ONLY if no Pass 1 hardware match!)
# ---------------------------------------------------------------------------

# 14. Control / Nonlinear Dynamics / System & Circuit Theory
_CONTROL_DYN_PRIMARY = [
    _c(r"\b(?:multi-?agent\s+(?:systems?|networks?)|consensus\s+(?:of|for|control|tracking|problem|in|protocol)|leader-?follower|formation\s+(?:control|tracking)|containment\s+control|bipartite\s+(?:consensus|tracking|synchronization)|flocking|pinning\s+(?:control|synchronization)|complex\s+(?:dynamical\s+)?networks?|coupled\s+(?:dynamical\s+|nonlinear\s+|oscillator\s+)?networks?|synchronization\s+(?:of|for|in)\s+(?:complex|coupled|neural|delayed|chaotic|dynamical|multi-?agent|oscillator|network)|cascading\s+failure|nash\s+equilibrium|equilibrium\s+seeking|game\s+theory)\b"),
    _c(r"\b(?:event-?triggered\s+(?:control|consensus|synchronization|filtering|estimation|tracking|observer|scheme|mechanism)|self-?triggered\s+control|sliding[\-\s]mode\s+(?:control|observer|tracking)|terminal\s+sliding|command[\-\s]filtered|backstepping|sampled[\-\s]data\s+(?:control|systems?|synchronization|consensus)|(?:adaptive|robust|optimal|fuzzy|predictive|backstepping|tracking|feedback|output|observer-?based|data-?driven|model-?free|distributed|decentralized|cooperative|impulsive|intermittent|load\s+frequency|fault-?tolerant|nonlinear|linear|sliding|intelligent|neural|learning)\s+control|disturbance\s+rejection|pid\s+controller|lqr\b|mpc\b|model\s+predictive\s+control|mrac\b)\b"),
    _c(r"\b(?:markov(?:ian)?\s+jump|switched\s+(?:linear\s+|nonlinear\s+|positive\s+|time-?delay\s+)?systems?|time[\-\s]delay\s+systems?|delayed\s+(?:systems?|neural\s+networks?)|singular(?:ly)?\s+(?:perturbed|systems?)|descriptor\s+systems?|positive\s+systems?|uncertain\s+(?:linear\s+|nonlinear\s+|discrete-?time\s+)?systems?|stochastic\s+(?:systems?|nonlinear\s+systems?|control|stability)|discrete[\-\s]time\s+(?:linear\s+|nonlinear\s+)?systems?|continuous[\-\s]time\s+(?:linear\s+|nonlinear\s+)?systems?|cyber-?physical\s+systems?|cyber[\-\s]attacks?|networked\s+(?:control\s+)?systems?|negative\s+imaginary\s+systems?|fuzzy\s+(?:systems?|logic\s+control)|boolean\s+(?:control\s+)?networks?|cellular\s+neural\s+networks?)\b"),
    _c(r"\b(?:(?:asymptotic|exponential|finite-?time|fixed-?time|prescribed-?time|input-?to-?state|global|robust|transient|synchronization|practical|mean-?square)\s+stability|stability\s+(?:analysis|criteria|criterion|conditions?|of\s+)|turing\s+instability|stabiliz(?:ation|ing)\s+(?:of|for)\s+|lyapunov|passivity\s+(?:analysis|of|and|based|enforcement)|dissipativity|h-?infinity|lmi\s+(?:approach|based|synthesis)|riccati|hamiltonian\s+matrices|polynomial\s+matrices|reachability|controllability|observability|invertibility\s+of|system\s+identification|model\s+(?:order\s+)?reduction|state\s+estimation|fault\s+(?:detection|estimation|diagnosis|isolation)|observer\s+(?:design|for|based)|microgrids?|power\s+grid|power\s+systems?|distribution\s+feeders?|epidemic\s+spreading)\b"),
    _c(r"\b(?:chaotic\s+(?:circuits?|oscillators?|systems?|attractors?|maps?|generators?|communications?)|chaos\s+(?:generators?|synchronization|control|in\s+circuits?|based)|chua'?s?\s+circuit|lorenz|h[eé]non\s+map|r[oö]ssler|logistic\s+map|hyperchaotic|scroll\s+attractors?|hidden\s+attractors?|multistability|bifurcations?\b|periodic\s+orbits?|limit\s+cycles?|kuramoto|hopfield|memristive\s+(?:circuits?|oscillators?|systems?|chaotic|neural|networks?)|fractional-?order\s+(?:circuits?|oscillators?|systems?|chaotic|neural|control)|piecewise[\-\s]+(?:linear|smooth)\s+(?:circuits?|maps?|systems?)|nonlinear\s+(?:circuits?|oscillators?|dynamics|systems?|networks?)|dynamics\s+of\s+|equilibrium\s+points?|port-?hamiltonian|tellegen|kirchhoff|positive\s+real\s+functions?|network\s+theory|transfer\s+(?:functions?|matrix)|admittance\s+matrix|circuit\s+analysis)\b"),
]

# 15. Signal / Image / Video / Communications / ML Algorithms
_SIGNAL_ALG_PRIMARY = [
    _c(r"\b(?:graph\s+signal\s+processing|compressed\s+sensing|compressive\s+(?:sensing|sampling|imaging)|compressed-?domain|sparse\s+(?:representation|recovery|coding|reconstruction|signal|matrix|approximation|adaptive)|dictionary\s+learning|matrix\s+(?:completion|factorization|recovery)|polynomial\s+matrix\s+evd|tensor\s+(?:decomposition|completion|factorization)|blind\s+source\s+separation|source\s+separation|independent\s+component\s+analysis|principal\s+component\s+analysis)\b"),
    _c(r"\b(?:kalman\s+filter(?:ing|s)?|particle\s+filter(?:ing|s)?|wiener\s+filter(?:ing|s)?|adaptive\s+(?:filtering|filters?|lms|rls|algorithms?)|(?:lms|nlms|rls)\s+algorithm|least\s+mean\s+(?:square|fourth)|recursive\s+least\s+squares?|least\s+squares?\s+(?:estimation|algorithm|method|approximation)|affine\s+projection|maximum\s+correntropy|distributed\s+estimation|information\s+fusion\s+estimator|spectral\s+estimation|parameter\s+estimation|signal\s+(?:reconstruction|recovery|estimation|detection|processing|decomposition|quantization)|sampling\s+(?:theorem|scheme|and\s+reconstruction)|deconvolution|denoising)\b"),
    _c(r"\b(?:(?:discrete\s+)?(?:wavelet|fourier|cosine|sine|hartley|hilbert|chirp|jacket|fractional\s+fourier)\s+transform|\bwavelets?\b|2-?d\s+discrete|short-?time\s+fourier|multirate\s+signal|filter\s+bank\s+design|sub-?nyquist\s+sampling|vector\s+quantization|maximally\s+flat)\b"),
    _c(r"\b(?:image\s+(?:processing|compression|coding|enhancement|restoration|denoising|deblurring|segmentation|reconstruction|classification|recognition|registration|fusion|quality|super-?resolution|watermarking|inpainting|steganography|encryption|retrieval|descreening)|video\s+(?:coding|compression|streaming|tracking|processing|quality|super-?resolution|enhancement|segmentation|watermarking|denoising)|speech\s+(?:enhancement|recognition|coding|separation|processing)|audio\s+(?:coding|watermarking|processing|separation|signal\s+recovery)|optical\s+flow|object\s+(?:detection|tracking)|face\s+recognition|point\s+cloud|watermarking|steganography|texture\s+classification|multitarget\s+tracking)\b"),
    _c(r"\b(?:massive\s+mimo|mimo\s+(?:detect(?:or|ion)|systems?|channels?|precoding|beamforming|transmission)|channel\s+(?:estimation|equalization|coding|capacity|modeling)|fading\s+channels?|ofdm\s+(?:systems?|signals?|modulation|channel|papr)|noma\b|multiple\s+access|precoding|spectrum\s+sensing|delay\s+estimation|direction[\-\s]of[\-\s]arrival|\bdoa\b\s+estimation|target\s+(?:tracking|detection|localization)|source\s+localization|wireless\s+communication\s+systems?|wireless\s+communications|network\s+coding|interference\s+(?:mitigation|alignment|cancellation)|papr\s+reduction|modulation\s+(?:classification|recognition)|faster-?than-?nyquist|maximum\s+a\s+posteriori\s+.*detector)\b"),
    _c(r"\b(?:reinforcement\s+learning|federated\s+learning|extreme\s+learning|support\s+vector|lasso|distributed\s+optimization|convex\s+optimization|discrete\s+optimization|multi-?objective\s+optimization|admm\b|gradient\s+descent|stochastic\s+gradient|machine\s+learning|deep\s+learning|neural\s+networks?|\b(?:cnn|dnn|gnn|rnn|snn)\b|bayesian\s+(?:inference|estimation|optimization|learning)|classification\s+(?:of|for|using|algorithm)|clustering\s+(?:algorithm|method|of)|genetic\s+algorithms?|particle\s+swarm|evolutionary\s+algorithms?|feature\s+(?:extraction|selection|fusion)|pattern\s+recognition|anomaly\s+detection|activity\s+(?:detection|recognition)|resource\s+allocation|power\s+allocation|scheduling\s+algorithm|routing\s+algorithm|criterion\s+learning)\b"),
]

_VCO_ADC_OVERRIDE = _c(
    r"\b(?:vco|charge[\-\s]pump|delay[\-\s]line|inverter)[\-\s]?based\s+(?:[a-z0-9\-]+\s+){0,3}(?:adcs?|dacs?|sdm|dsm|sigma[\-\s]?delta|delta[\-\s]?sigma|modulators?|capacitance[\-\s]+to[\-\s]+digital)\b|"
    r"\bcharge[\-\s]pump\s+(?:adcs?|dacs?)\b"
)

_HARDWARE_BUCKETS = (
    ("图像传感器/成像", _IMG_PRIMARY),
    ("电源管理/电压转换", _PMU_PRIMARY),
    ("传感器/MEMS/生物医疗", _SENSOR_PRIMARY),
    ("PLL/DLL与时钟/频率合成", _PLL_PRIMARY),
    ("高速IO/SerDes与收发链路", _IO_PRIMARY),
    ("ADC/DAC与数据转换", _ADC_PRIMARY),
    ("滤波器", _FILTER_PRIMARY),
    ("存储器", _MEMORY_PRIMARY),
    ("RF射频/功放/混频器", _RF_PRIMARY),
    ("天线/微波无源/电磁", _ANTENNA_EM_PRIMARY),
    ("模拟电路基础", _ANALOG_PRIMARY),
    ("处理器/DSP/数字逻辑", _DIGITAL_PRIMARY),
    ("器件/工艺/建模/可靠性", _DEVICE_PRIMARY),
)

_CAS_BUCKETS = (
    ("控制/动力学与系统理论", _CONTROL_DYN_PRIMARY),
    ("信号/图像与通信算法", _SIGNAL_ALG_PRIMARY),
)

_CONTEXT_FALLBACK_RULES = [
    ("高速IO/SerDes与收发链路", _c(r"(?:gb/s|gbps|gbit/s|gbaud|tb/s)(?:/|\b).*\b(?:receivers?|transmitters?|transceivers?|links?|drivers?|phys?|interconnects?|optical|wireline|backplane|pam|nrz|multiplex\w*|data)\b")),
    ("高速IO/SerDes与收发链路", _c(r"\b(?:receivers?|transmitters?|transceivers?|drivers?|links?|multiplex\w*)\b.*(?:gb/s|gbps|gbit/s|gbaud|\bpam-?[2348]|\bnrz|\boptical|\bfiber|\bphotonic|\bwireline|\bbackplane|\binterconnects?|\bcopper\s+cable)\b")),
    ("RF射频/功放/混频器", _c(r"(?:\d\s*[-]?\s*)?(?:ghz|mhz|khz)\b.*\b(?:transceivers?|receivers?|transmitters?|front[\-\s]?ends?|amplifiers?|pas?|radios?|links?|mixers?|modulators?|doublers?|triplers?|switches?)\b")),
    ("RF射频/功放/混频器", _c(r"\b(?:transceivers?|receivers?|transmitters?|front[\-\s]?ends?|radios?)\b.*(?:ghz|mhz|\bwireless|\bmimo|\bofdm|\bqam|\bqpsk|\bfsk|\bbpsk|\boqpsk|\bmsk|\brf\b|\bband|\bcmos\s+radio|\bdbm)\b")),
    ("RF射频/功放/混频器", _c(r"\b(?:rx|tx)\b.*(?:\bsir\b|\bnf\b|\beirp\b|dbm)\b")),
    ("天线/微波无源/电磁", _c(r"\b(?:microwave|millimeter-?wave|mm-?wave|sub-?thz|thz|terahertz|ghz|electromagnetic|rf)\b.*\b(?:radiation|beam|polarization|scattering|propagation|diffraction|absorption|cavity|cavities|substrate|planar|coaxial|slot|patch|array|wave|resonanc|dispersion|impedance|dielectric|ferrite|periodic|transition|calibration|near-?field|far-?field|measurement|measurements|imaging|tomography|coupl(?:ing|ed)|loss|skin\s+effect|filtering|tunable|attenuator|limiter|group\s+delay|mode|modes|boundary|surface|3-?d|multilayer|circuit|device|analyzer)\b")),
    ("天线/微波无源/电磁", _c(r"\b(?:electromagnetic|em\s+field|time-?domain\s+(?:electromagnetic|method|solver|analysis)|full-?wave|maxwell'?s?\s+equations?|helmholtz\s+equation|eigenmode|eigenvalue\s+equations?\s+.*cavity|surface\s+impedance|anisotropic\s+dielectric|multilayered\s+media|layered\s+media|unconditionally\s+stable.*(?:scheme|method|algorithm|time-?domain)|microwave\b)")),
    ("RF射频/功放/混频器", _c(r"\brf\b")),
    ("传感器/MEMS/生物医疗", _c(r"\b(?:implants?|neural|wearable|ingestible|biomedical|cardiac|medical|vital[- ]sign|glucose|sweat|breath)\b")),
    ("电源管理/电压转换", _c(r"\b(?:converters?|regulators?|chargers?|harvesters?|rectifiers?|inverters?|switch(?:es)?\s+delivering)\b.*\b(?:efficiency|(?<!low-)power|watt|mw|kw|volt|voltage|droop|ripple|mppt|battery)\b")),
    ("电源管理/电压转换", _c(r"\b(?:power\s+delivery|voltage\s+conversion|dc\s+converters?|step-?down|step-?up|voltage\s+scaling|dvfs|avfs|batteryless|battery-?free)\b")),
    ("PLL/DLL与时钟/频率合成", _c(r"\b(?:oscillators?|clock\s+recovery|jitter|phase\s+noise|frequency\s+locking|injection\s+locking|clock\s+distribution|clock\s+generation)\b")),
    ("模拟电路基础", _c(r"\b(?:amplifiers?|buffers?|references?)\b(?!.*\b(?:power\s+amplifiers?|low-noise\s+amplifiers?|lna|pa|memory\s+reference)\b)")),
    ("器件/工艺/建模/可靠性", _c(r"\b(?:transistors?|fets?|mosfets?|hemts?|hbts?|diodes?|inductors?|capacitors?|characterization|extraction|modeling|simulation|methodology|reliability|substrate\s+noise|crosstalk|body\s+bias|wafer|packaging|interposer|interconnects?|layout|placement|routing|soi\s+cmos|sige\s+bicmos)\b")),
    ("处理器/DSP/数字逻辑", _c(r"\b(?:computing|computation|inference|decoding|encoding|compression|encryption|cryptography|digital\s+systems?|digital\s+circuits?|logic\s+(?:circuits?|design|gates?|synthesis)|multipliers?|adders?|dividers?|hardware\s+design|low-?power\s+(?:cmos|vlsi|digital)|programmable\s+.*(?:circuit|array|processor))\b")),
    ("控制/动力学与系统理论", _c(r"\b(?:control\s+(?:of|for|system|scheme|strategy|method|law|design)|controller\s+for|controllers?\s+for|stabilization\s+of|stability\s+of|synchronization|consensus|chaos|chaotic|memristor|nonlinear\s+system|dynamical\s+system|time-?varying\s+system|discrete-?time|uncertain\s+system|sliding\s+mode|feedback\s+control|observer|fault\s+detection|identification\s+of|network\s+synthesis)\b")),
    ("信号/图像与通信算法", _c(r"\b(?:signal\s+processing|estimation\s+of|detection\s+of|tracking\s+of|optimization\s+algorithm|filtering\s+for|algorithm\s+for|algorithms\s+for|algorithms?\s+using|wireless\s+communication|fading\s+channel|mimo\b|ofdm\b|transform\s+for|beamforming|precoding|equalization|feature\s+extraction|optimization\s+of|uncertainty\s+quantification)\b")),
]


def _match_buckets(text: str, buckets) -> Tuple[str, str] | None:
    if not text:
        return None
    if buckets is _HARDWARE_BUCKETS and _VCO_ADC_OVERRIDE.search(text):
        return "ADC/DAC与数据转换", "vco_adc_override"
    for cat, patterns in buckets:
        for pat in patterns:
            if pat.search(text):
                return cat, pat.pattern
    return None


_OPTICAL_TOPIC_RULES = (
    ("光通信系统与相干传输", re.compile(
        r"\b(?:coherent\s+optical|optical\s+(?:fiber|fibre)\s+(?:communication|communications|transmission|transport)|"
        r"optical\s+transmission\s+systems?|fiber[- ]optic\s+communication|wavelength[- ]division\s+multiplexing|"
        r"PAM[- ]?[248]|IM\s*/\s*DD|optical\s+interconnects?|datacenter\s+optics)\b", re.I)),
    ("硅光与光子集成电路", re.compile(
        r"\b(?:silicon\s+photonics?|SiPh|photonic\s+integrated\s+circuits?|"
        r"photonic\s+integration|integrated\s+photonics?|silicon\s+nitride\s+photonics?|Si3N4)\b", re.I)),
    ("激光器/调制器与光电器件", re.compile(
        r"\b(?:lasers?|laser\s+diodes?|modulators?|photodetectors?|photodiodes?|"
        r"VCSELs?|DFB|avalanche\s+photodiodes?|optical\s+amplifiers?)\b", re.I)),
)


def classify_with_reason(title: str, doc_type: str = "", pack: str = "ic") -> Tuple[str, str]:
    norm = normalize_title(title)
    if not norm:
        return FALLBACK_CATEGORY, "empty"

    if doc_type:
        dt = doc_type.strip().lower()
        if dt in ("社论与导言", "更正与勘误", "评论与回复", "撤稿声明(notice of violation)", "editorial", "erratum", "correction", "comment"):
            return "编辑部/索引/更正/评论", f"doc_type:{doc_type}"

    for pat in _EDITORIAL_PATTERNS:
        if pat.search(norm):
            return "编辑部/索引/更正/评论", f"editorial:{pat.pattern}"

    if pack in ("optics_core", "optics_broad"):
        for category, pattern in _OPTICAL_TOPIC_RULES:
            if pattern.search(norm):
                return category, f"optics:{pattern.pattern}"
        return "通用光学与基础光子学", "optics_fallback"

    head, before_for, full = _split_clauses(norm)

    # Pass 1: Hardware IC / RF / Microwave / Device buckets (head -> before_for -> full)
    res_head = _match_buckets(head, _HARDWARE_BUCKETS)
    if res_head is not None:
        return res_head[0], f"hw_head:{res_head[1]}"

    if before_for != head:
        if re.search(r"(?:\bwireline|\boptical|\bbackplane|\bserdes|\bpam-?[2348]|\bnrz|gb/s|gbps|gbit/s)\b", head):
            if re.search(r"\b(?:receivers?|transmitters?|transceivers?|links?|datapath|front[\-\s]?ends?)\b", head):
                return "高速IO/SerDes与收发链路", "head_wireline_override"
        if re.search(r"(?:ghz|\bmm-?wave|\bsub-?thz|\bwireless|\bradar|\bmimo|\bble|\bwi-?fi|\b5g|\b6g)\b", head):
            if re.search(r"\b(?:transceivers?|receivers?|transmitters?|front[\-\s]?ends?|radios?)\b", head):
                return "RF射频/功放/混频器", "head_rf_override"

        res_bf = _match_buckets(before_for, _HARDWARE_BUCKETS)
        if res_bf is not None:
            return res_bf[0], f"hw_bf:{res_bf[1]}"

    if full != before_for:
        res_full = _match_buckets(full, _HARDWARE_BUCKETS)
        if res_full is not None:
            return res_full[0], f"hw_full:{res_full[1]}"

    # Pass 2: CAS Control/Dynamics & Signal/Algorithm buckets (head -> before_for -> full)
    for stage, txt in (("cas_head", head), ("cas_bf", before_for), ("cas_full", full)):
        res_cas = _match_buckets(txt, _CAS_BUCKETS)
        if res_cas is not None:
            return res_cas[0], f"{stage}:{res_cas[1]}"

    # Pass 3: Conservative context fallbacks
    for cat, pat in _CONTEXT_FALLBACK_RULES:
        if pat.search(full):
            return cat, f"ctx:{pat.pattern}"

    return FALLBACK_CATEGORY, "unmatched"


def classify_title(title: str, doc_type: str = "", pack: str = "ic") -> str:
    return classify_with_reason(title, doc_type=doc_type, pack=pack)[0]
