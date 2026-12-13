"""Unified word-boundary-safe 15-category topic classifier for IEEE IC & Microwave venues (2000-2026).

Extends the audited ISSCC/CICC/JSSC 14-category classifier (`work/verify/topic_classifier.py`)
with:
  - New canonical category: `天线/微波无源/电磁` (for TMTT / MWCL / JMW / RFIC passive microwave,
    antennas, waveguides, SIW, couplers, dividers, metamaterials, EM modeling & measurement)
  - Expanded coverage for TCAS-I / TCAS-II (nonlinear/chaotic/memristive/fractional-order circuits,
    DSP/arithmetic/CORDIC/approximate computing, control/multi-agent/graph signal processing,
    power electronics/inverters/motor drives)
  - Expanded coverage for VLSI-T / VLSI (CFET, GAA, IGZO/oxide TFT, 2D MoS2/WSe2, HZO ferroelectric,
    BEOL/BSPDN/damascene, hybrid bonding, DTCO/STCO, selector/OTS)

All original word-boundary disambiguation fixes (no substring collisions on ram/rom/soc/process,
no `<[^>]+>` eating `<10mV`, strict `edge`/`polar`/`boost`/`ota`/`tia` guards) are preserved.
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
    "编辑部/索引/更正/评论",
    "其他/待归类",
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
}

_HTML_TAG_RE = re.compile(
    r"</?(?:sub|sup|i|b|em|strong|span|br|p|div|font|small|big|u|tt|code|tex|math|mrow|mi|mo|mn|msub|msup|mfrac)\b[^>]*>",
    re.I,
)


def normalize_title(title: str) -> str:
    if not title:
        return ""
    s = unicodedata.normalize("NFKC", str(title))
    s = _HTML_TAG_RE.sub(" ", s)
    s = re.sub(r"/tex\b|/formula\b", " ", s, flags=re.I)
    s = re.sub(r"/su[bp]\s+([^/]+)/", r"\1", s, flags=re.I)
    low = s.lower()
    for k, v in _SPL_MAP.items():
        if k in low:
            low = low.replace(k, v)
    low = low.replace("σδ", " sigma-delta ").replace("δσ", " delta-sigma ")
    low = low.replace("ςδ", " sigma-delta ").replace("δς", " delta-sigma ")
    low = low.replace("∑∆", " sigma-delta ").replace("∆∑", " delta-sigma ")
    low = low.replace("£delta", " sigma-delta ").replace("£δ", " sigma-delta ").replace("£∆", " sigma-delta ")
    low = low.replace("σ", " sigma ").replace("δ", " delta ").replace("∆", " delta ").replace("∑", " sigma ")
    low = re.sub(r"[‐‑‒–—―−]", "-", low)
    low = re.sub(r"^\s*\d{1,2}\.\d{1,2}\s+(?=[a-z0-9\"'(])", "", low)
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
# Primary Artifact Rules (evaluated on head -> before_for -> full title)
# ---------------------------------------------------------------------------

# 1. Image Sensors / Imagers / LiDAR / Displays
_IMG_PRIMARY = [
    _c(r"\b(?:cmos\s+)?image\s+sensors?\b"),
    _c(r"\b(?:cmos\s+|thz\s+|terahertz\s+|infrared\s+|ir\s+|x-ray\s+|range\s+|fluorescence(?:-lifetime)?\s+|time-of-flight\s+|tof\s+|dtof\s+|itof\s+|indirect\s+time-of-flight\s+|single-photon\s+|spad\s+|ccd\s+|vision\s+|3-?d\s+|microwave\s+|millimeter-?wave\s+|mm-?wave\s+)?imagers?\b"),
    _c(r"\b(?:dynamic\s+vision\s+sensors?|event[- ]based\s+vision\s+sensors?|active[- ]pixel\s+sensors?|vision\s+(?:sensors?|chips?)|image\s+sensors?|pixel[- ]arrays?|in-pixel|global\s+shutter|rolling\s+shutter|correlated\s+double\s+sampling|focal\s+plane\s+arrays?)\b"),
    _c(r"\b(?:lidar|spad\s+(?:array|sensor|receiver|imager|camera)|range\s+camera|3-?d\s+camera|depth\s+camera|camera\s+module|digital\s+still\s+camera|(?:terahertz|thz|microwave|millimeter-?wave|mm-?wave|sub-?thz|short-?range\s+sar)\s+imaging)\b"),
    _c(r"\b(?:micro-?oled|micro-?led|amoled|oled|tft-?lcd|amlcd|lcd|flat-panel)\s+(?:display|displays|pixel|backplane|driver|drivers|source[- ]driver|column[- ]driver|panel)\b"),
    _c(r"\b(?:display\s+drivers?|source[- ]driver\s+ics?|column\s+drivers?\s+for\s+(?:am)?lcd|oled\s+displays?)\b"),
    _c(r"\bfingerprint\s+(?:sensors?|imagers?|identification|sensing)\b"),
    _c(r"\b(?:time-of-flight|tof|dtof|itof)\s+(?:sensors?|cameras?|ranging|rangefinder|pixels?|arrays?)\b"),
    _c(r"\b(?:ccd\b.*\bpixel|\bpixel\b.*\bccd|cmos\s+aps)\b"),
]

# 2. Power Management / Voltage Conversion / Energy Harvesting / WPT / Power Electronics
_PMU_PRIMARY = [
    _c(r"\b(?:buck|boost|buck[\-\s]?boost|flyback|forward|cuk|sepic|luo|llc|resonant|dickson|switched[\-\s]?capacitor|sc|switching|hybrid|multilevel|multi-?level|flying-?capacitor|single-inductor|dual-inductor|bipolar-output|sido|simo|dido|sibo|ac[\-/]dc|dc[\-/]dc|dc-to-dc|ac-to-dc|dc[\-/]ac|step-?down|step-?up|power|\d+v-to-[\d\.]+v)\s+(?:power\s+)?(?:converters?|regulators?|chargers?|rectifiers?|inverters?)\b"),
    _c(r"\b(?:ladder|llc|sic|grid-?connected|three-?phase|single-?phase|bidirectional|isolated|resonant)\s+(?:\S+\s+){0,2}(?:converters?|inverters?)\b"),
    _c(r"\b(?:sido|simo|sibo|dido|buck[\-\s]?boost|dc[\-/]dc|dc-to-dc|ac[\-/]dc|scvr)\b"),
    _c(r"\bbuck\b"),
    _c(r"\b(?:ldos?|low-?drop-?out|low\s+dropout)\s*(?:linear\s+)?(?:regulators?)?\b"),
    _c(r"\b(?:pmics?|power\s+management(?:\s+ics?|\s+units?)?|voltage\s+regulators?|integrated\s+voltage\s+regulators?|ivrs?|fivrs?|switching\s+regulators?|linear\s+regulators?|shunt\s+regulators?|bus\s+converters?|power\s+supply\s+(?:schemes?|networks?))\b"),
    _c(r"\b(?:charge\s+pumps?|voltage\s+(?:doublers?|triplers?|multipliers?))\b"),
    _c(r"\b(?:active\s+rectifiers?|regulating\s+rectifiers?|synchronous\s+rectifiers?|sshi|sshc|flipping-capacitor\s+rectifiers?|bias-flip\s+rectifiers?|rectifiers?|rectennas?)\b"),
    _c(r"\b(?:energy[\-\s]+harvest(?:ers?|ing)|wireless\s+power(?!\s+amplifier)(?:\s+transfer|\s+transmission|\s+delivery|\s+receiver|\s+and\s+data)?|power\s+transfer|power\s+transmission|power\s+conversion|wpt|ipt\b|inductive\s+power|power\s+delivery|mppt|maximum\s+power\s+point\s+tracking)\b"),
    _c(r"\b(?:battery\s+(?:chargers?|management|monitoring|protection)|bms|coulomb\s+counters?|led\s+(?:matrix\s+)?(?:drivers?|lamp\s+drivers?)|gate\s+drivers?|gan\s+drivers?|power\s+stages?|supply\s+modulators?|envelope[- ]tracking\s+supply)\b"),
    _c(r"\b(?:power[- ]factor\s+correction|pfc\b|microgrids?|photovoltaic\s+inverters?|power\s+inverters?|motor\s+drives?|pmsm\b|bldc\b)\b"),
]

# 3. Sensors / MEMS / Biomedical
_SENSOR_PRIMARY = [
    _c(r"\b(?:temperature|thermal|humidity|gas|pressure|magnetic|hall(?:\s+effect)?|optical|piezo(?:electric|-?resistive)?|capacitive|resistive|vibration|chemical|stress|angle(?:\s+and\s+torque)?|torque|multi-?sensor|electrochemical|bio-?potential|biopotential|bio-?impedance|impedance|coriolis|inertial|displacement|strain|force|tactile|touch|biosensors?|immunosensors?|dna|glucose|ph|radiation|microresonant|microwave|dielectric|permittivity|microfluidic|moisture|liquid|bio|vital[\-\s]?sign)\s+(?:sensors?|sensing|transducers?|interfaces?|readouts?|afes?|front[\-\s]?ends?)\b"),
    _c(r"\b(?:biosensors?|immunosensors?|biosensing|mems|nems|gyroscopes?|accelerometers?|magnetometers?|imus?|resonator\s+sensors?|cantilevers?|microelectrode\s+arrays?)\b"),
    _c(r"\b(?:neural\s+(?:recording|interface|probes?|implants?|stimulators?|stimulation|decoding)|neuro-?stimulators?|neurostimulators?|neuromodulation|neuromodulators?|optogenetic\w*|bio-?potential\s+recording|stimulation\s+systems?|retinal\s+prosthes(?:is|es)|cochlear|hearing[- ]aids?|brain-?machine|brain-?computer|bci|bmi|pacemakers?|defibrillators?)\b"),
    _c(r"\b(?:ecg|eeg|emg|exg|ppg|spo2|plethysmogram\w*|photoplethysmograph\w*|biomedical|biosignal\w*|biochips?|implantable|ingestible|bio-?medical|cytometers?|lab-on-a-chip|microfluidic\w*|ultrasound|ultrasonic|cmut|pmut|impedance\s+tomography|spectrometers?|nmr|mri\b|magnetic\s+resonance|electronic\s+nose|surgical|ablation|hyperthermia|tissue\s+characterization)\b"),
    _c(r"\b(?:capacitance[\-\s]+to[\-\s]+digital|resistance[\-\s]+to[\-\s]+digital|temperature[\-\s]+to[\-\s]+digital|bridge[\-\s]+to[\-\s]+digital|time-delay[\-\s]+to[\-\s]+digital|light[\-\s]+to[\-\s]+digital|resistance\s+sensors?|current-sensing\s+front[\-\s]?ends?|sensor\s+interfaces?|sensor\s+readouts?|read-?out\s+(?:ics?|circuits?)|touch\s+controllers?|stimulators?|potentiostats?|wheatstone\s+bridge|autonulling\s+bridge|spectroscopy|dosimetry|sensing\s+of\s+life|electromagnetic\s+sensor)\b"),
]

# 4. Data Converters (ADC / DAC / TDC)
_ADC_PRIMARY = [
    _c(r"\b(?:adcs?|dacs?|analog[\-\s]+to[\-\s]+digital|digital[\-\s]+to[\-\s]+analog|a/d[\-\s]+converters?|d/a[\-\s]+converters?|data\s+converters?|nyquist\s+converters?|time[\-\s]+to[\-\s]+digital\s+converters?|tdcs?|successive[- ]approximation\s+(?:converters?|a/d|d/a)|ct-?dsm|dt-?dsm|ct-?sdm|dt-?sdm|ns[\-\s]?sar|ci[\-\s]?sar|noise-shaping[\-\s]+sar)\b"),
    _c(r"\b(?:sar|pipelined|pipeline|flash|folding|interpolating|subranging|time-interleaved|zoom|incremental|noise-shaping|algorithmic|cyclic|slope|dual-slope|vco-?based|continuous-time|discrete-time)\s+(?:adcs?|dacs?|a/d|d/a|quantizers?|data\s+converters?)\b"),
    _c(r"\b(?:vco-?based|bandpass|continuous-time|discrete-time|mash)\s+(?:sigma[\-\s]?delta|delta[\-\s]?sigma|dsm|sdm)\b"),
    _c(r"\b(?:sigma[\-\s]?delta|delta[\-\s]?sigma|dsm|sdm)\s+(?:modulators?|adcs?|dacs?|a/d|d/a|converters?|quantizers?)\b|\b(?:dsm|sdm)\b|\blevel[\-\s]?crossing\s+(?:adcs?|modulators?|samplers?|quantizers?)\b"),
    _c(r"\b(?:current-steering|r-2r|capacitor-array|charge-redistribution|idacs?|rdacs?|mdacs?)\b"),
    _c(r"\b(?:quantizers?|sample[\-\s]+and[\-\s]+hold|track[\-\s]+and[\-\s]+hold|bootstrapped\s+(?:switch|switches|samplers?)|oscilloscopes?)\b"),
]

# 5. PLL / DLL / Clocks / Oscillators / Frequency Synthesis
_PLL_PRIMARY = [
    _c(r"\b(?:adplls?|dplls?|mdlls?|ssplls?|bbplls?|splls?|plls?|dlls?|flls?|phase[\-\s]+locked[\-\s]?loops?|delay[\-\s]+locked[\-\s]?loops?|frequency[\-\s]+locked[\-\s]?loops?)\b"),
    _c(r"\b(?:frequency\s+synthesizers?|synthesizers?|frequency\s+synthesis|direct\s+digital\s+(?:frequency\s+)?synthesizers?|dds\b|clock\s+(?:generators?|generation|multipliers?|distribution|networks?|recovery\s+plls?|trees?|deskew)|resonant\s+clock(?:ing)?|spread-?spectrum\s+clocks?|sscg)\b"),
    _c(r"\b(?:vcos?|dcos?|ncos?|dros?|(?:lc|ring|crystal|mems|relaxation|harmonic|rc|colpitts|quadrature|multi-?core|rotary|push-?push|dielectric\s+resonator|optoelectronic|microwave|millimeter-?wave|mm-?wave|sub-?thz|thz|cmos|sige|gan|inp|gaas)\s+oscillators?|rc\s+timers?|xo|x0|tcxo|vcxo|injection-locked\s+(?:oscillators?|frequency|rings?|multipliers?|dividers?)|ilro|ilfd)\b"),
    _c(r"\b(?:frequency\s+(?:multipliers?|doublers?|triplers?|quadruplers?|halvers?|dividers?|references?|generators?)|programmable\s+dividers?|lo\s+generators?|prescalers?|phase\s+interpolators?|digital-?to-?time\s+converters?|dtcs?|time\s+amplifiers?)\b"),
    _c(r"\bdelay\s+lines?\b"),
]

# 6. High-Speed IO / SerDes / Wireline / Optical & Photonic Links
_IO_PRIMARY = [
    _c(r"\b(?:serdes|wireline|backplane|serial\s+links?|on-chip\s+links?|low-swing\s+links?|forwarded-clock\s+i/?o|source-synchronous|high-?speed\s+i/?o|i/?o\s+(?:links?|interfaces?|transceivers?|receivers?|transmitters?|buffers?|circuits?|phys?)|tolerant\s+i/?o|bus\s+interfaces?|die-to-die|d2d|ucie|chip-to-chip|chiplet\s+(?:interconnects?|interfaces?|links?)|through-silicon\s+interconnects?|proximity\s+communication|wireless\s+superconnect|eye-opening\s+monitor)\b"),
    _c(r"\b(?:cdrs?|clock\s+and\s+data\s+recovery|clock-?and-?data-?recovery|timing\s+recovery|crosspoint\s+switch(?:es)?)\b"),
    _c(r"\b(?:pam-?[24678n]|nrz|duobinary|discrete\s+multitone|dmt)\s+(?:wireline|transceivers?|receivers?|transmitters?|links?|drivers?|serdes|phys?|equaliz\w*)?\b"),
    _c(r"\b(?:ffe|dfe|ctle|feed-?forward\s+equaliz\w*|decision-?feedback\s+equaliz\w*|linear\s+equaliz\w*|equaliz(?:ers?|ing|ed|ation))\b"),
    _c(r"\b(?:optical\s+(?:receivers?|transmitters?|transceivers?|links?|interconnects?|engines?|routers?|networks?|modulators?)|photonic\s+(?:interposers?|links?|transceivers?|routers?|switches?|i/?o)|silicon\s+photonics|co-packaged\s+optics|cpo|fiber-?optic\w*|vcsel\w*|mach-zehnder|mzm|laser\s+drivers?|transimpedance\s+amplifiers?|tias?|photoreceivers?|microwave\s+photonic(?:s)?\s+(?:links?|receivers?|transmitters?|phase|delay|filter|beamform|radar))\b"),
    _c(r"\b(?:pcie|pci\s+express|ethernet|10gbase|100gbe|400gbe|800gbe|usb\s*[234]?|hdmi|displayport|sata|sonet|sdh|cpri|mipi|lvds|sfi-?5|hypertransport|infiniband|gpon|xgs-?pon)\b"),
    _c(r"\b(?:serializers?|deserializers?|(?:\d+:\d+\s+)?demultiplexers?\b.*gb/s|multiplexing\s+and\s+demultiplexing|line\s+drivers?|cable\s+drivers?|memory\s+interfaces?|(?:hbm\d?|ddr\d?|lpddr\d?x?|gddr\d?)\s+(?:phys?|interfaces?|i/?o|transceivers?|receivers?|transmitters?|links?)|prbs\s+generators?|high-speed\s+transceivers?)\b"),
]

# 7. Filters (Analog, Digital, and RF/Microwave Filters / Diplexers / Multiplexers)
_FILTER_PRIMARY = [
    _c(r"\b(?:low-?pass|band-?pass|band-?stop|high-?pass|all-?pass|notch|dual-?band|tri-?band|quad-?band|multi-?band|wideband|ultra-?wideband|balanced|differential|channel[- ]selection|channel[- ]select|anti-?aliasing|polyphase|n-path|gm-?c|ota-?c|active-?rc|mosfet-?c|switched[\-\s]?capacitor|sc|continuous-time|discrete-time|fir|iir|cic\b|adaptive|matched|transversal|track(?:ing)?|biquad|elliptic|butterworth|chebyshev|passive|tunable|reconfigurable|absorptive|reflectionless|complex|harmonic-?rejection|preselect|auditory|post|waveguide|cavity|microstrip|coaxial|dielectric|siw|substrate\s+integrated\s+waveguide|planar|acoustic|saw|baw|fbar|mems|combline|interdigital|hairpin|coupled-?line|stub-?loaded|lumped-?element|microwave|rf)\s+filters?\b"),
    _c(r"\b(?:diplexers?|triplexers?|quadruplexers?|multiplexers?(?=\s+(?:using|with|based|in|for|on|,|$))|filter\s+banks?|filtering\s+(?:antennas?|power\s+dividers?|couplers?|baluns?|switches?))\b"),
    _c(r"(?<!color\s)(?<!kalman\s)(?<!particle\s)(?<!bayesian\s)(?<!wiener\s)(?<!spatial\s)\b(?:filters?|biquads?|adaptive\s+filtering|digital\s+filtering|analog\s+filtering|spectral\s+factorization)\b(?!\s+(?:pll|for\s+pll))\b"),
]

# 8. Memory & Compute-in-Memory
_MEMORY_PRIMARY = [
    _c(r"\b(?:srams?|drams?|sdrams?|edrams?|mrams?|stt-?mrams?|sot-?mrams?|rerams?|rrams?|pcrams?|epcms?|prams?|frams?|ferams?|fefets?|nvms?|non-?volatile\s+memor(?:y|ies)|flash|3-?d\s+nand|v-?nand|vnand|nand\s+flash|nor\s+flash|eeproms?|eproms?|roms?|otps?|mtps?|efuses?|tcams?|cams?|content-addressable\s+memor(?:y|ies)|gain-?cells?|register\s+files?|ferroelectric\s+ram|selector\s+only\s+memory|\bram\b|phase[\-\s]?change\s+memor(?:y|ies)|ovonic\s+threshold\s+switch\w*|\bots\s+selector)\b"),
    _c(r"\b(?:compute-?in-?memory|computing-?in-?memory|in-?memory\s+comput\w*|processing-?in-?memory|function-?in-?memory|cim|pim|imc|cimc|acim|dcim)\b"),
    _c(r"\b(?:memory\s+(?:macros?|arrays?|chips?|cells?|compilers?|controllers?|subsystems?)|embedded\s+memor(?:y|ies)|sense\s+amplifiers?|wordlines?|bitlines?|caches?\s+(?:macros?|arrays?|sram)|solid-state\s+drives?|ssds?|1t1c|2t0c|1s1r|1t1r|1t2r|3d\s+xpoint|ferroelectric\s+tunnel(?:ing)?\s+junction|ftj\b)\b"),
    _c(r"\bmemor(?:y|ies)\b(?!.*\b(?:reduced\s+(?:external\s+)?memory|memory\s+hierarchy|memory-adaptive|shape-memory|memory\s+effect|memory\s+polynomial)\b)"),
]

# 9. RF / Power Amplifier / Mixer / Wireless Transceivers / Radar (Active RF & Wireless Systems)
_RF_PRIMARY = [
    _c(r"\b(?:rfics?|mmics?|lnas?|lnvas?|lntas?|low-?noise\s+(?:transconductance\s+)?amplifiers?|power\s+amplifiers?|doherty|outphasing|chireix|load-?modulated\s+balanced|lmba\b|digital\s+pas?|dpas?|scpas?|sfcpas?|switched[\-\s]?capacitor\s+pas?|digital\s+predistortion|digital\s+pre-?distortion|dpd\b|envelope[\-\s]+tracking\s+(?:pa|power\s+amplifier|transmitter)|mixers?|up-?converters?|down-?converters?|up\s+and\s+down\s+converters?|frequency\s+converters?|t/r\s+switch(?:es)?|rf\s+switch(?:es)?|antenna\s+switch(?:es)?|spdt\s+switch|sp[0-9]t\s+switch|beamformers?|beam-?forming\s+(?:ic|ics|chip|transceiver|receiver|transmitter|front-?end)|phased-?array\s+(?:transceivers?|receivers?|transmitters?|ics?|front-?ends?|chips?|beamformers?))\b"),
    _c(r"\bclass-?(?:e|f|f-1|j|ab|b|c|d-1|g|h)\s+(?:rf\s+|mm-?wave\s+|cmos\s+|gan\s+|gaas\s+|sige\s+|doherty\s+|polar\s+|digital\s+|switching\s+|linear\s+|broadband\s+|wideband\s+|high-?efficiency\s+)?(?:pas?|power\s+amplifiers?)\b"),
    _c(r"\b(?:radars?|fmcw|pmcw|uwb|ultra-?wideband|wake-?up\s+(?:receivers?|radios?|rx|tx)|wakeup\s+(?:and\s+data\s+)?(?:receivers?|radios?|rx|tx)|wurx|super-?regenerative|superregenerative|mixer-?first|image-?rejection|image-?reject\w*|rfid|nfc|backscatter(?:ing)?|harmonic\s+transponders?)\b"),
    _c(r"\b(?:ble|bluetooth|wi-?fi|wlans?|802\.11\w*|zigbee|802\.15\.4|lorawan|lora|nb-iot|lte|5g|6g|gsm|gprs|(?:gsm|gprs|wcdma)/edge|edge/(?:gsm|gprs|wcdma)|evolved\s+edge|cdma|wcdma|gps|gnss|dvb|tv\s+tuners?|software-?defined\s+radios?|sdr|cognitive\s+radios?|satcom|fdd\s+radios?)\b"),
    _c(r"\bedge\s+(?:standard|radio|transceivers?|transmitters?|receivers?|baseband|soc|pas?|power\s+amplifiers?|cellular)\b"),
    _c(r"\bpolar\s+(?:cmos\s+|sige\s+|gan\s+)?(?:modulators?|modulation|transmitters?|phased-?arrays?|pas?|scpas?|loop\s+transmitters?)\b|\b(?:cmos|sige|gan|gaas|inp|rf|mm-?wave|sub-?thz|thz|watt-?class|linear|broadband|wideband|dual-?band|multiband)\s+pas?\b"),
    _c(r"(?:\b(?:mm-?wave|millimeter-?wave|sub-?thz|thz|terahertz|k-?band|ka-?band|q-?band|v-?band|w-?band|e-?band|d-?band|g-?band|x-?band|ku-?band|s-?band|c-?band|l-?band|uhf|vhf|ism-?band)|(?:\d+(?:\.\d+)?)\s*(?:ghz|thz))\s+(?:\S+\s+){0,2}(?:transceivers?|receivers?|transmitters?|front[\-\s]?ends?|amplifiers?|pas?|lnas?|mixers?|modulators?|demodulators?|detectors?|attenuators?|limiters?)\b"),
    _c(r"\b(?:wireless|radio|direct-conversion|sub-?harmonic|wideband|digital|polar|noise-?cancel(?:l)?ing|quadrature|cellular|2g|3g|4g|saw-?less|ulp|c?ofdm|dect|fm|psk|qpsk|8psk|oqpsk|fsk|gfsk|msk|8-vsb|human\s+body\s+communication|body[- ]channel\s+communication)\s+(?:transceivers?|receivers?|transmitters?|demodulators?|front[\-\s]?ends?|radios?|pas?)\b"),
    _c(r"\b(?:front[\-\s]?end\s+modules?|fem\b|rf\s+front[\-\s]?ends?|rx\s+front[\-\s]?ends?|tx\s+front[\-\s]?ends?|body[\-\s]area\s+(?:sensor\s+)?networks?|self-interference\s+cancellation|harmonic\s+rejection|filtering-by-aliasing|rf\s+attenuators?|step\s+attenuators?|vector\s+modulators?|i/q\s+modulators?|rf\s+power\s+detectors?|load-?pull|source-?pull|active\s+load\s+modulation)\b"),
]

# 10. Antennas / Microwave Passives / Electromagnetics (NEW!)
_ANTENNA_EM_PRIMARY = [
    _c(r"\b(?:antennas?|antenna\s+arrays?|patch\s+antennas?|slot\s+antennas?|dipole\s+antennas?|monopole\s+antennas?|horn\s+antennas?|leaky-?wave\s+antennas?|mimo\s+antennas?|on-?chip\s+antennas?|antenna-?in-?package|aip\b|reflectarrays?|transmitarrays?|radiators?|radiator\s+arrays?|phased\s+arrays?|phased-?arrays?|beam-?steering|beam-?steerable|beam-?forming\s+networks?|butler\s+matrix|rotman\s+lens|luneburg\s+lens|lens\s+antennas?)\b"),
    _c(r"\b(?:waveguides?|substrate\s+integrated\s+waveguides?|siw\b|hmsiw\b|ridge\s+gap\s+waveguides?|microstrips?|coplanar\s+waveguides?|cpw\b|striplines?|transmission\s+lines?|spoof\s+surface\s+plasmon|sspp\b|slow-?wave\s+(?:structures?|transmission|waveguides?)|interconnects?\s+at\s+\d+\s*ghz)\b"),
    _c(r"\b(?:directional\s+couplers?|hybrid\s+couplers?|branch-?line\s+couplers?|rat-?race\s+couplers?|lange\s+couplers?|couplers?|power\s+dividers?|power\s+combiners?|wilkinson\s+(?:power\s+)?(?:dividers?|combiners?)|gysel|magic-?t|baluns?|circulators?|isolators?|gyrators?\s+at\s+microwave|duplexers?|phase\s+shifters?|true-?time\s+delay|ttd\b|impedance\s+matching\s+networks?|impedance\s+transformers?|matching\s+networks?|tuners?\s+for\s+rf|stubs?)\b"),
    _c(r"\b(?:metamaterials?|metasurfaces?|reconfigurable\s+intelligent\s+surfaces?|ris\b|frequency\s+selective\s+surfaces?|fss\b|absorbers?|electromagnetic\s+bandgap|ebg\b|artificial\s+magnetic\s+conductors?|amc\b|radomes?|polarization\s+converters?|polarizers?|chiral\s+structures?|nonreciprocal\s+(?:components?|devices?|waveguides?|metasurfaces?|networks?)|floquet|time-?modulated\s+(?:arrays?|metasurfaces?|lines?))\b"),
    _c(r"\b(?:resonators?|dielectric\s+resonators?|cavity\s+resonators?|split-?ring\s+resonators?|srrs?|csrrs?|coaxial\s+resonators?|whispering-?gallery|helmholtz|acoustic\s+resonators?|baw\s+resonators?|saw\s+resonators?|fbar\b|lamb-?wave\s+resonators?)\b"),
    _c(r"\b(?:electromagnetic\s+(?:modeling|simulation|analysis|scattering|compatibility|interference|field|wave|solver|energy|radiation|bandgap|characterization|sensing)|fdtd\b|finite-?difference\s+time-?domain|transmission-?line-?matrix|tlm\s+method|peec\b|partial-?element\s+equivalent|pml\b|perfectly\s+matched\s+layer|method\s+of\s+moments|\bmom\b(?=\s+(?:analysis|method|formulation|solver|for))|finite\s+element\s+method\s+for\s+(?:em|electromagnetic|microwave)|integral[- ]equations?|s-?parameters?|scattering\s+(?:parameters?|matrix|analysis|from|by|of)|inverse\s+scattering|vector\s+network\s+analyzers?|vna\b|calibration\s+(?:of\s+vna|for\s+on-?wafer|trl|solt|multiline|standards?)|on-?wafer\s+(?:probing|calibration|measurement)|near-?field\s+(?:scanning|measurement|imaging|probe|transformation|coupling)|radar\s+cross\s+section|rcs\b|permittivity\s+(?:measurement|extraction|characterization)|complex\s+permittivity|dielectric\s+(?:characterization|measurement|spectroscopy|bodies|slabs?|loaded|waveguides?|constant\s+measurement)|microwave\s+(?:heating|chemistry|plasma|tomography|measurements?|characterization|components?|networks?|passive)|shielding\s+effectiveness|wave\s+propagation|modal\s+analysis|mode\s+(?:matching|conversion)|green'?s\s+functions?|vector\s+fitting|rational\s+macromodel|periodic\s+structures?|coaxial\s+(?:cavity|line|probe|connector|transition)|waveguide\s+(?:transition|bend|junction|discontinuity|iris|flange|twist|power)|microstrip\s+(?:line|patch|transition|discontinuity|bend|stub|via|coupled)|stripline\s+(?:transition|discontinuity|coupled)|nonradiative\s+dielectric|nrd\b|ferrite\s+(?:circulator|isolator|phase\s+shifter|device|substrate|waveguide)|superconducting\s+(?:resonator|filter|transmission|microwave|coplanar)|microwave\s+photonic(?:s)?|optoelectronic\s+(?:microwave|measurement|sampling))\b"),
]

# 11. Analog Building Blocks & Nonlinear Circuits
_ANALOG_PRIMARY = [
    _c(r"\b(?:op-?amps?|opamps?|operational\s+amplifiers?|otas?|operational\s+transconductance\s+amplifiers?|instrumentation\s+amplifiers?|chopper\s+amplifiers?|auto-?zero(?:ing)?\s+amplifiers?|differential\s+amplifiers?|programmable-?gain\s+amplifiers?|variable-?gain\s+amplifiers?|pgas?|ring\s+amplifiers?|current-?sense\s+amplifiers?|distributed\s+amplifiers?|wideband\s+amplifiers?|broadband\s+amplifiers?|isolation\s+amplifiers?|limiting\s+amplifiers?|current\s+conveyors?|ccii\b|cfoas?|current-?feedback\s+amplifiers?)\b"),
    _c(r"\bvariable-?gain\s+amplifier\b|(?<!camera\s)(?<!fps\s)\bvga\b(?!.*\b(?:fps|camera|image|pixel|lcd|oled|display|vision|slam|resolution|endoscope)\b)"),
    _c(r"\b(?:bandgap|bgrs?|voltage\s+references?|current\s+references?|temperature-compensated\s+references?)\b"),
    _c(r"\b(?:comparators?|dynamic\s+comparators?|latch-?type\s+comparators?|strongarm)\b"),
    _c(r"\b(?:class-?d|class-?ab|class-?g|class-?h)\s+(?:audio\s+|stereo\s+|speaker\s+|piezoelectric\s+)?(?:amplifiers?|output\s+stages?|drivers?)\b|\b(?:audio\s+(?:amplifiers?|decoders?|codecs?)|headphone\s+(?:amplifiers?|drivers?)|speaker\s+(?:amplifiers?|drivers?))\b"),
    _c(r"\b(?:current\s+mirrors?|capacitor\s+multipliers?|gyrators?|integrators?|analog\s+(?:multipliers?|front[\-\s]?ends?|signal\s+processors?|computing)|switched[\-\s]?capacitor\s+circuits?|switched[\-\s]?current|unity-?gain\s+buffers?|active\s+inductors?|negative\s+impedance\s+converters?|fractional-?order\s+(?:circuits?|oscillators?|capacitors?|inductors?|elements?|systems?))\b"),
    _c(r"\b(?:chaotic\s+(?:circuits?|oscillators?|systems?|attractors?|maps?|generators?)|chaos\s+(?:generators?|synchronization|control|in\s+circuits?)|chua'?s?\s+circuit|memristive\s+(?:circuits?|oscillators?|systems?|chaotic|neural|networks?)|memristors?\s+(?:emulator|circuit|oscillator|bridge)|bifurcations?\b|piecewise[\-\s]+(?:linear|smooth)\s+(?:circuits?|maps?|systems?)|nonlinear\s+(?:circuits?|oscillators?|dynamics|networks?)|hyperchaotic|scroll\s+attractors?|linear\s+analog\s+circuits?|switched\s+linear\s+circuits?|adiabatic\s+(?:gates?|logic|circuits?)|periodic\s+orbits?)\b"),
    _c(r"\b(?:current\s+sensors?|power[\-\s]+supply[\-\s]+noise\s+analyzers?|level\s+shifters?)\b"),
]

# 12. Processors / DSP / Digital Logic / AI Accelerators / Security / Systems
_DIGITAL_PRIMARY = [
    _c(r"\b(?:microprocessors?|multiprocessors?|processors?|cpus?|gpus?|npus?|tpus?|dpus?|dsps?|microcontrollers?|mcus?|socs?|mpsocs?|system-on-chips?|system-on-a-chip|system\s+on\s+a\s+chip|fpgas?|cgras?|coprocessors?|co-processors?|neural\s+engines?|inference\s+engines?|compute\s+engines?|processing\s+units?)\b"),
    _c(r"\b(?:accelerators?|neural\s+networks?|deep\s+learning|machine\s+learning|cnn|dnn|gnn|rnn|snn|spiking\s+neural|transformer\s+(?:accelerators?|processors?)|diffusion\s+(?:accelerators?|model\s+accelerators?)|llms?|neuromorphic|[il]sing\s+(?:chips?|machines?|solvers?|processors?)|potts\s+machines?|(?:k-?)?sat\s+solvers?|hyperdimensional|systolic\s+arrays?|slam\s+(?:accelerators?|processors?)|gaussian\s+splatting|homomorphic|mimo\s+detect(?:or|ion)|keyword[\-\s]+spotting|(?:mining|dataflow)\s+(?:asics?|architectures?|accelerators?|processors?)|reservoir\s+computing|probabilistic-?bit|p-?bits?)\b"),
    _c(r"\b(?:vliw|risc-?v|risc|x86|simd|superscalar|out-of-order|network-on-chips?|nocs?|chiplets?|multi-?core|\d+-core|many-?core|coarse-grained\s+reconfigurable|programmable\s+logic|instruction\s+buffers?|dct\s+cores?|fft\s+(?:processors?|architectures?|accelerators?)|cordic\b|approximate\s+(?:adders?|multipliers?|computing|circuits?)|residue\s+number\s+system|rns\b|stochastic\s+computing|posit\s+arithmetic|floating-?point\s+(?:units?|multipliers?|adders?))\b"),
    _c(r"\b(?:ldpc|low[\-\s]density\s+parity[\-\s]check|viterbi|forward\s+error\s+correction|orbgrand)\b|\b(?:turbo|polar|fec|grand|bch|reed-?solomon|crc)\s+(?:code\s+|channel\s+)?(?:decoders?|encoders?|codecs?|decoding|encoding)\b|\b(?:h\.?26[456]|hevc|vvc|av1|vp9|mpeg-?[24]|jpeg)\b|\bvideo\s+(?:decoders?|encoders?|codecs?|processors?|lsi|coding)\b"),
    _c(r"\b(?:aes|rsa|ecc|sha-?(?:2|3|256|512)|crypto\w*|post-?quantum|pqc|kyber|dilithium|pufs?|physically\s+unclonable|trngs?|true\s+random\s+number|random\s+number\s+generators?|hardware\s+security|side-?channel|encryption|decryption|authentication\s+ics?|fault-?injection\s+attack)\b"),
    _c(r"\b(?:adders?|digital\s+multipliers?|alus?|mac\s+arrays?|flip-?flops?|latches?|standard\s+cells?|digital\s+logic|current-?mode\s+logic|cml\b|clock-?gating|power[\-\s]?gating|domino\s+logic|sub-?threshold\s+logic|asynchronous\s+(?:circuits?|logic|pipelines?|datapath)|quantum(?:-inspired)?\s+(?:computing|controllers?|processors?|emulation|technology|systems?)|cryo-?cmos\s+(?:controllers?|qubits?)|qubits?)\b"),
    _c(r"\b(?:multi-?agent\s+systems?|consensus\s+(?:of|for|control|tracking|problem)|complex\s+networks?|synchronization\s+of\s+(?:complex|coupled|neural|delayed|chaotic|dynamical)|event-?triggered\s+(?:control|consensus|synchronization|filtering|estimation)|sliding-?mode\s+control|sampled-?data\s+(?:control|systems?)|adaptive\s+control|robust\s+control|optimal\s+control|fuzzy\s+(?:control|systems?|logic)|markovian\s+jump|switched\s+(?:linear\s+|nonlinear\s+)?systems?|time-?delay\s+systems?|cyber-?physical\s+systems?|asymptotic\s+stability|exponential\s+stability|finite-?time\s+(?:stability|control|consensus|synchronization)|passivity\s+(?:analysis|of|and)|dissipativity|graph\s+signal\s+processing|compressed\s+sensing|compressive\s+sensing|distributed\s+optimization|state\s+estimation|kalman\s+filter(?:ing|s)?|boolean\s+networks?|cellular\s+neural\s+networks?|h-?infinity|lmi\s+approach)\b"),
]

# 13. Device / Process / Modeling / Reliability / EDA / Packaging
_DEVICE_PRIMARY = [
    _c(r"\b(?:esd|electrostatic\s+discharge|cdm|hbm\s+esd|latch-?up|latchup)\b"),
    _c(r"\b(?:compact\s+model\w*|bsim\w*|psp\s+model|mosfet\s+models?|hemt\s+models?|hbt\s+models?|spice\s+(?:models?|simulations?|macromodels?)|macromodel\w*|behavioral\s+modeling|tcad|device\s+modeling|interconnect\s+modeling|parasitic\s+extraction|de-?embedding|inductance\s+(?:modeling|extraction))\b"),
    _c(r"\b(?:reliability|aging|nbti|pbti|bti|hci|hot-?carrier|tddb|electromigration|soft\s+errors?|ser\b|seu\b|single-event|radiation[- ](?:hard|tolerant|effects?)|random\s+telegraph\s+noise|rtn\b|failure\s+mechanisms?|thermal\s+(?:coupling|testing|modeling|management|dissipation))\b"),
    _c(r"\b(?:process\s+variab\w*|variability|mismatch\s+characteriz\w*|yield\s+(?:enhancement|optimization)|optical\s+proximity\s+correction|opc|design-?technology\s+co-?optimization|dtco|stco|predictive\s+technology\s+models?|lithography|patterning|atomic\s+layer\s+deposition|ald\b|epitaxy|epitaxial|annealing)\b"),
    _c(r"\b(?:atpg|bist|built-in\s+self-test|dft|design\s+for\s+test\w*|testability|scan\s+chains?|fault\s+(?:diagnosis|tolerance|simulation)|eda\b|ams\s+verification|physical\s+(?:design|verification)|placement\s+and\s+routing|static\s+timing\s+analysis|wire\s+planning)\b"),
    _c(r"\b(?:wafer-level\s+packaging|3-?d\s+integration|three-dimensional\s+integration|3-?d\s+integrated|3dic\b|multi-die\s+integration|tsv-?based|tsv\s+(?:interposers?|technology)|ntsv\b|active\s+tsv\s+interposers?|silicon\s+interposers?|system-in-package|sip\b|hybrid\s+bonding|wafer-?on-?wafer|chip-?on-?wafer|backside\s+(?:power|pdn|contact|interconnect)|bspdn\b|buried\s+power\s+rail|beol\b|damascene|semi-?damascene|heterogeneous\s+integration|organic\s+(?:cmos|inverters?|transistors?|tfts?)|printed\s+(?:electronics|cmos|tfts?))\b"),
    _c(r"\b(?:finfets?|fdsoi|fd-?soi|etsoi|gaa|gaafets?|cfets?|3dsfet|mugfets?|nanosheets?|nanowires?|tfets?|ncfets?|cntfets?|nmosfets?|pmosfets?|cmosfets?|nfets?|pfets?|igzo|a-?igzo|in2o3|ito\s+tfts?|oxide\s+semiconductor|mos2|wse2|ws2|graphene|carbon\s+nanotubes?|2-?d\s+(?:materials?|transistors?|fets?|nmos|pmos|channels?)|(?:algan/)?gan\s+(?:hemts?|fets?|mosfets?|switches?|devices?)|sic\s+(?:mosfets?|diodes?|devices?|trench)|ga2o3|inp\s+(?:hbts?|dhbts?|hemts?)|gaas\s+(?:p?hemts?|hbts?)|sige\s+(?:hbts?|bicmos\s+technology|channels?|s/d|source/drain)|high-?k|metal\s+gates?|gate\s+(?:dielectrics?|stacks?|leakage|oxide)|hfo2|hfsion|hflao|sio2|sioch|low-?k\s+(?:dielectric|interconnect|sioch)|cu-?interconnects?|copper\s+interconnects?|fusi\b|silicides?|salicide|strained[\-\s](?:si|soi|silicon|channel|cmos)|esige|stress\s+(?:liner|memorization|proximity)|cesl\b|shallow\s+trench\s+isolation|work\s+functions?|eot\b|poly-?si|hzo\b|ferroelectric\s+(?:transistors?|capacitors?|films?|hf)|cmos\s+(?:transistors?|technology|platform|integration)|mosfet\s+harmonic|schottky\s+(?:diodes?|barrier)|varactors?|pin\s+diodes?|1/f\s+noise|flicker\s+noise)\b"),
    _c(r"\b(?:cmos|technology|device|interconnect|transistor|contact|gate|channel)\s+(?:scaling|resistance|resistivity|engineering|mobility|stack|leakage)\b"),
]

_VCO_ADC_OVERRIDE = _c(
    r"\bvco-?based\s+(?:[a-z0-9\-]+\s+){0,2}(?:adcs?|dacs?|sdm|dsm|sigma[\-\s]?delta|delta[\-\s]?sigma|modulators?|capacitance[\-\s]+to[\-\s]+digital)\b"
)

_ORDERED_BUCKETS = (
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

_CONTEXT_FALLBACK_RULES = [
    ("高速IO/SerDes与收发链路", _c(r"(?:gb/s|gbps|gbaud|tb/s)\b.*\b(?:receivers?|transmitters?|transceivers?|links?|drivers?|phys?|interconnects?|optical|wireline|backplane|pam|nrz|multiplex\w*)\b")),
    ("高速IO/SerDes与收发链路", _c(r"\b(?:receivers?|transmitters?|transceivers?|drivers?|links?|multiplex\w*)\b.*(?:gb/s|gbps|gbaud|\bpam-?[248]|\bnrz|\boptical|\bfiber|\bphotonic|\bwireline|\bbackplane|\binterconnects?|\bcopper\s+cable)\b")),
    ("RF射频/功放/混频器", _c(r"(?:ghz|mhz|khz)\b.*\b(?:transceivers?|receivers?|transmitters?|front[\-\s]?ends?|amplifiers?|radios?|links?|mixers?|modulators?)\b")),
    ("RF射频/功放/混频器", _c(r"\b(?:transceivers?|receivers?|transmitters?|front[\-\s]?ends?|radios?)\b.*(?:ghz|mhz|\bwireless|\bmimo|\bofdm|\bqam|\bqpsk|\bfsk|\bbpsk|\boqpsk|\bmsk|\brf\b|\bband|\bcmos\s+radio|\bdbm)\b")),
    ("RF射频/功放/混频器", _c(r"\b(?:rx|tx)\b.*(?:\bsir\b|\bnf\b|\beirp\b|dbm)\b")),
    ("天线/微波无源/电磁", _c(r"\b(?:microwave|millimeter-?wave|mm-?wave|sub-?thz|thz|terahertz|ghz|electromagnetic|rf)\b.*\b(?:radiation|beam|polarization|scattering|propagation|diffraction|absorption|cavity|substrate|planar|coaxial|slot|patch|array|wave|resonanc|dispersion|impedance|dielectric|ferrite|periodic|transition|calibration|near-?field|far-?field|measurement|imaging|tomography|coupl(?:ing|ed)|loss|skin\s+effect)\b")),
    ("天线/微波无源/电磁", _c(r"\b(?:electromagnetic|em\s+field|time-?domain\s+electromagnetic|full-?wave|maxwell'?s?\s+equations?|helmholtz\s+equation|eigenmode|eigenvalue\s+equations?\s+.*cavity|surface\s+impedance|anisotropic\s+dielectric|multilayered\s+media|layered\s+media)\b")),
    ("RF射频/功放/混频器", _c(r"\brf\b")),
    ("传感器/MEMS/生物医疗", _c(r"\b(?:implants?|neural|wearable|ingestible|biomedical|cardiac|medical|vital[- ]sign|glucose|sweat|breath)\b")),
    ("电源管理/电压转换", _c(r"\b(?:converters?|regulators?|chargers?|harvesters?|rectifiers?|inverters?|switch(?:es)?\s+delivering)\b.*\b(?:efficiency|(?<!low-)power|watt|mw|kw|volt|voltage|droop|ripple|mppt)\b")),
    ("电源管理/电压转换", _c(r"\b(?:power\s+delivery|voltage\s+conversion|dc\s+converters?|step-?down|step-?up|voltage\s+scaling|dvfs|avfs)\b")),
    ("PLL/DLL与时钟/频率合成", _c(r"\b(?:oscillators?|clock\s+recovery|jitter|phase\s+noise|frequency\s+locking|injection\s+locking)\b")),
    ("模拟电路基础", _c(r"\b(?:amplifiers?|buffers?|references?|chaos|chaotic|memristor|nonlinear\s+system)\b(?!.*\b(?:power\s+amplifiers?|low-noise\s+amplifiers?|lna|pa|memory\s+reference)\b)")),
    ("器件/工艺/建模/可靠性", _c(r"\b(?:transistors?|fets?|mosfets?|hemts?|hbts?|diodes?|characterization|extraction|modeling|simulation|methodology|reliability|substrate\s+noise|crosstalk|body\s+bias|wafer|packaging|interposer)\b")),
    ("处理器/DSP/数字逻辑", _c(r"\b(?:computing|computation|inference|training|decoding|encoding|compression|encryption|cryptography|digital\s+systems?|asic\s+implementation|control\s+of|stabilization\s+of|estimation\s+of|signal\s+processing|optimization\s+algorithm)\b")),
]


def _match_buckets(text: str) -> Tuple[str, str] | None:
    if not text:
        return None
    if _VCO_ADC_OVERRIDE.search(text):
        return "ADC/DAC与数据转换", "vco_adc_override"
    for cat, patterns in _ORDERED_BUCKETS:
        for pat in patterns:
            if pat.search(text):
                return cat, pat.pattern
    return None


def classify_with_reason(title: str, doc_type: str = "") -> Tuple[str, str]:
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

    head, before_for, full = _split_clauses(norm)

    res_head = _match_buckets(head)
    if res_head is not None:
        return res_head[0], f"head:{res_head[1]}"

    if before_for != head:
        if re.search(r"(?:\bwireline|\boptical|\bbackplane|\bserdes|\bpam-?[248]|\bnrz|gb/s|gbps)\b", head):
            if re.search(r"\b(?:receivers?|transmitters?|transceivers?|links?|datapath|front[\-\s]?ends?)\b", head):
                return "高速IO/SerDes与收发链路", "head_wireline_override"
        if re.search(r"(?:ghz|\bmm-?wave|\bsub-?thz|\bwireless|\bradar|\bmimo|\bble|\bwi-?fi|\b5g|\b6g)\b", head):
            if re.search(r"\b(?:transceivers?|receivers?|transmitters?|front[\-\s]?ends?|radios?)\b", head):
                return "RF射频/功放/混频器", "head_rf_override"

        res_bf = _match_buckets(before_for)
        if res_bf is not None:
            return res_bf[0], f"before_for:{res_bf[1]}"

    if full != before_for:
        res_full = _match_buckets(full)
        if res_full is not None:
            return res_full[0], f"full:{res_full[1]}"

    for cat, pat in _CONTEXT_FALLBACK_RULES:
        if pat.search(full):
            return cat, f"ctx:{pat.pattern}"

    return FALLBACK_CATEGORY, "unmatched"


def classify_title(title: str, doc_type: str = "") -> str:
    return classify_with_reason(title, doc_type=doc_type)[0]
