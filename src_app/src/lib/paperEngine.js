/* ==========================================================================
 * IEEE SSC Paper Explorer v2 — Hydration, Search, Disjunctive Facets,
 * Analytics, Exports & DOI-keyed localStorage Engine (ES Module)
 * Battle-tested logic ported verbatim from v1 `state.js` for 100% count &
 * BibTeX/CSV fidelity.
 * ========================================================================== */

import { formatTitlePlainText, formatCitationTitle, isTitleMath } from './latexCore.js'

import rules from './searchRules.json' with { type: 'json' }
import { equivalentRates, paperIdentifier, resolveTerm } from './icTerms.js'

export const STORAGE_KEY = 'ieee_ssc_explorer_v1'

// Restrained cool-neutral / slate topic labels (no rainbow pill spam)
export const TOPIC_META = {
  'RF射频/功放/混频器': { short: 'RF 射频' },
  '天线/微波无源/电磁': { short: '天线 / 微波' },
  '处理器/DSP/数字逻辑': { short: '处理器 / 数字' },
  'PLL/DLL与时钟/频率合成': { short: 'PLL / 时钟' },
  'ADC/DAC与数据转换': { short: '数据转换' },
  '其他/待归类': { short: '其他' },
  '存储器': { short: '存储器' },
  '高速IO/SerDes与收发链路': { short: '高速 IO' },
  '电源管理/电压转换': { short: '电源管理' },
  '传感器/MEMS/生物医疗': { short: '传感 / 生物' },
  '模拟电路基础': { short: '模拟基础' },
  '图像传感器/成像': { short: '图像传感' },
  '编辑部/索引/更正/评论': { short: '编辑部 / 更正' },
  '器件/工艺/建模/可靠性': { short: '器件 / 工艺' },
  '控制/动力学与系统理论': { short: '控制 / 系统' },
  '信号/图像与通信算法': { short: '信号 / 算法' },
  '滤波器': { short: '滤波器' },
}

export const TOPIC_DISPLAY_ORDER = [
  'RF射频/功放/混频器',
  '天线/微波无源/电磁',
  '处理器/DSP/数字逻辑',
  '滤波器',
  'PLL/DLL与时钟/频率合成',
  'ADC/DAC与数据转换',
  '电源管理/电压转换',
  '存储器',
  '高速IO/SerDes与收发链路',
  '器件/工艺/建模/可靠性',
  '模拟电路基础',
  '传感器/MEMS/生物医疗',
  '图像传感器/成像',
  '控制/动力学与系统理论',
  '信号/图像与通信算法',
  '其他/待归类',
  '编辑部/索引/更正/评论',
]

export const QUICK_PRESETS = [
  { id: 'all', label: '全部', kind: 'reset' },
  { id: 'wpt', label: 'WPT / 整流器', kind: 'subtags', subtags: ['WPT / 无线供电', 'Rectifier / 整流器'] },
  { id: 'simo', label: 'SIMO / DC-DC', kind: 'subtags', subtags: ['SIMO / 多路输出', 'Buck / Boost / DC-DC', 'SC / 混合转换器'] },
  { id: 'ldo', label: 'LDO / 基准源', kind: 'subtags', subtags: ['LDO', '基准源 / Bandgap'] },
  { id: 'comp', label: '比较器 / 运放', kind: 'subtags', subtags: ['比较器', '运放 / 缓冲器'] },
  { id: 'adc', label: 'SAR / ΔΣ ADC', kind: 'subtags', subtags: ['SAR ADC', 'Delta-Sigma / DSM'] },
  { id: 'pll', label: 'PLL / 时钟', kind: 'subtags', subtags: ['PLL / 频率合成', 'VCO / 振荡器'] },
  { id: 'mmwave', label: '毫米波 / 射频', kind: 'subtags', subtags: ['毫米波 / mmWave', '相控阵 / 波束成形', 'PA 功放', 'LNA', '太赫兹 / Sub-THz'] },
  { id: 'antenna', label: '天线 / 微波无源', kind: 'subtags', subtags: ['天线 / 阵列天线', '波导 / SIW / 传输线', '微波滤波器 / 双工器', '耦合器 / 功分器 / 巴伦', '超材料 / 超表面 / RIS'] },
  { id: 'cim', label: '存内计算 / AI', kind: 'subtags', subtags: ['存内计算 / CIM', 'AI / 神经网络加速'] },
  { id: 'vlsidev', label: '先进器件 / 3D封装', kind: 'subtags', subtags: ['先进晶体管 / 二维 / 铁电', 'Chiplet / 3D-IC / 封装'] },
  { id: 'recent3', label: '近三年', kind: 'years', range: [2024, 2026] },
]

export const STATUS_LABELS = {
  unread: '未读',
  want: '想读',
  reading: '精读中',
  done: '已读',
}

export const STATUS_OPTIONS = [
  { value: 'unread', label: '未读' },
  { value: 'want', label: '想读' },
  { value: 'reading', label: '精读中' },
  { value: 'done', label: '已读' },
]

export const DOC_TYPE_DISPLAY = {
  '正式论文': '会议论文',
  '论文': '期刊论文',
  '社论与导言': '社论与导言',
  'Tutorial / Short Course': '会议短课 / Tutorial',
  '更正与勘误': '更正与勘误',
  '评论与回复': '评论与回复',
  '撤稿声明(Notice of Violation)': '撤稿声明',
  '综述或简报': '综述与简报',
}

export const VOL_TYPE_DISPLAY = {
  'TUTORIAL / Tutorial': 'ISSCC Tutorial',
  'Educational Session / Tutorial': 'CICC Tutorial',
  'TUTORIAL / Short Course': 'ISSCC Short Course',
  'Digest / Short Course': '早期 Short Course',
}

export function formatDocTypeLabel(raw) {
  return DOC_TYPE_DISPLAY[raw] || raw || ''
}

export function formatVolTypeLabel(raw) {
  return VOL_TYPE_DISPLAY[raw] || raw || ''
}

export const SEARCH_SCOPES = [
  { value: 'all', label: '全部字段' },
  { value: 'title', label: '仅标题' },
  { value: 'authors', label: '仅作者' },
  { value: 'aff', label: '仅单位' },
  { value: 'doi', label: '仅 DOI' },
]

export const SORT_OPTIONS = [
  { value: 'relevance:desc', label: '相关度' },
  { value: 'year:desc', label: '年份 · 新→旧' },
  { value: 'year:asc', label: '年份 · 旧→新' },
  { value: 'venue:asc', label: '刊物 · A→Z' },
  { value: 'title:asc', label: '标题 · A→Z' },
  { value: 'aff:asc', label: '单位 · A→Z' },
  { value: 'pages:desc', label: '页数 · 多→少' },
]

export const VENUE_ABBR = {
  ISSCC: 'IEEE ISSCC',
  CICC: 'IEEE CICC',
  VLSI: 'IEEE Symp. VLSI Technol. Circuits',
  'VLSI-C': 'Symp. VLSI Circuits',
  'VLSI-T': 'Symp. VLSI Technol.',
  RFIC: 'IEEE RFIC Symp.',
  ESSERC: 'IEEE ESSCIRC / ESSERC',
  'A-SSCC': 'IEEE A-SSCC',
  JSSC: 'IEEE J. Solid-State Circuits',
  'OJ-SSCS': 'IEEE Open J. Solid-State Circuits Soc.',
  'TCAS-I': 'IEEE Trans. Circuits Syst. I',
  'TCAS-II': 'IEEE Trans. Circuits Syst. II',
  TMTT: 'IEEE Trans. Microw. Theory Techn.',
  MWCL: 'IEEE MWCL / MWTL',
  JMW: 'IEEE J. Microw.',
}

export const JOURNAL_VENUES = new Set([
  'JSSC', 'OJ-SSCS', 'TCAS-I', 'TCAS-II', 'TMTT', 'MWCL', 'JMW',
])

export const VENUE_COLOR_FALLBACK = {
  ISSCC: '#18181B',
  CICC: '#52525B',
  VLSI: '#0F766E',
  'VLSI-C': '#14B8A6',
  'VLSI-T': '#0D9488',
  RFIC: '#C2410C',
  ESSERC: '#7C3AED',
  'A-SSCC': '#6D28D9',
  JSSC: '#2563EB',
  'OJ-SSCS': '#3B82F6',
  'TCAS-I': '#0284C7',
  'TCAS-II': '#0EA5E9',
  TMTT: '#DC2626',
  MWCL: '#EA580C',
  JMW: '#E11D48',
}

export const VENUE_ALIAS_MAP = { ...rules.venueAliases }

export function formatVenueAbbr(venue, year) {
  if (venue === 'ESSERC' && typeof year === 'number') {
    return year <= 2023 ? 'IEEE ESSCIRC' : 'IEEE ESSERC'
  }
  if (venue === 'MWCL' && typeof year === 'number') {
    if (year === 2000) return 'IEEE MGWL'
    return year <= 2022 ? 'IEEE MWCL' : 'IEEE MWTL'
  }
  return VENUE_ABBR[venue] || venue || ''
}

export function formatVenueBreakdownNote(byVenue, venues, limit = 4) {
  if (!byVenue) return ''
  const list = []
  const order = venues && venues.length ? venues : Object.keys(byVenue)
  for (let i = 0; i < order.length; i++) {
    const k = order[i]
    const v = byVenue[k] || 0
    if (v > 0) list.push({ k, v })
  }
  list.sort((a, b) => b.v - a.v)
  const top = list.slice(0, limit).map((x) => `${x.k} ${x.v.toLocaleString()}`)
  if (list.length > limit) top.push(`等 ${list.length} 刊`)
  return top.join(' · ')
}

export function formatPageRange(pages) {
  if (!pages) return ''
  const s = String(pages).trim().replace(/^Early Access \((.+)\)$/i, '$1')
  if (/^\d+ pp\./i.test(s)) return s
  const pagesOnly = s.replace(/\s+vol\.\s*(\d+)$/i, '')
  const volume = s.match(/\s+vol\.\s*(\d+)$/i)
  const prefix = volume ? `vol. ${volume[1]}, ` : ''
  const label = /[-–—,]/.test(pagesOnly) ? 'pp.' : 'p.'
  return `${prefix}${label}\u202f${pagesOnly.replace(/[-–—]/g, '–')}`
}

const EXCLUDED_NORMAFFS = {
  '': true,
  '未获取': true,
  '无署名（编辑部）': true,
}

const EXCLUDED_AUTHORS = {
  '': true,
  'Reality Labs': true,
  'Meta': true,
}

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '\u2013',
  mdash: '\u2014',
  micro: '\u00B5',
  deg: '\u00B0',
  plusmn: '\u00B1',
  times: '\u00D7',
  szlig: '\u00DF',
  auml: '\u00E4', Auml: '\u00C4',
  ouml: '\u00F6', Ouml: '\u00D6',
  uuml: '\u00FC', Uuml: '\u00DC',
  aacute: '\u00E1', Aacute: '\u00C1',
  agrave: '\u00E0', Agrave: '\u00C0',
  eacute: '\u00E9', Eacute: '\u00C9',
  egrave: '\u00E8', Egrave: '\u00C8',
  ecirc: '\u00EA', Ecirc: '\u00CA',
  iacute: '\u00ED', Iacute: '\u00CD',
  oacute: '\u00F3', Oacute: '\u00D3',
  uacute: '\u00FA', Uacute: '\u00DA',
  ntilde: '\u00F1', Ntilde: '\u00D1',
  ccedil: '\u00E7', Ccedil: '\u00C7',
}

const ENTITY_RE = /&(?:#x([0-9a-fA-F]{1,6})|#([0-9]{1,7})|([a-zA-Z]{2,8}));/g

/**
 * Single-pass safe HTML entity decoder (never uses innerHTML, never double-decodes).
 */
export function decodeEntities(input) {
  if (input === null || input === undefined) return ''
  const s = String(input)
  if (s.indexOf('&') === -1) return s
  return s.replace(ENTITY_RE, (full, hex, dec, named) => {
    if (hex) {
      const cp = parseInt(hex, 16)
      if (cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff)) {
        try { return String.fromCodePoint(cp) } catch { return full }
      }
      return full
    }
    if (dec) {
      const dcp = parseInt(dec, 10)
      if (dcp > 0 && dcp <= 0x10ffff && !(dcp >= 0xd800 && dcp <= 0xdfff)) {
        try { return String.fromCodePoint(dcp) } catch { return full }
      }
      return full
    }
    if (Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, named)) {
      return NAMED_ENTITIES[named]
    }
    const low = named.toLowerCase()
    return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, low) ? NAMED_ENTITIES[low] : full
  })
}

export function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/* ---------- Domain-Aware IC Text Normalization ---------- */

const NON_ASCII_RE = /[^\x00-\x7F]/
const COMBINING_MARKS_RE = /[\u0300-\u036f]/g
const UNICODE_DASH_RE = /[\u2010\u2011\u2012\u2013\u2014\u2015\u2212]/g
const UNICODE_SPACE_RE = /[\u00a0\u2000-\u200b\u202f\u205f\u3000]/g
const SPECIAL_LATIN_MAP = {
  ß: 'ss',
  ø: 'o',
  ł: 'l',
  đ: 'd',
  ð: 'd',
  þ: 'th',
  æ: 'ae',
  œ: 'oe',
}
const SPECIAL_LATIN_RE = /[ßøłđðþæœ]/g

const IC_UNIT_PATTERN =
  'nm|um|mm|cm|ghz|mhz|khz|thz|hz|mv|uv|nv|kv|mw|uw|nw|kw|ma|ua|na|dbm|dbc|db|fs|ps|ns|us|ms|gb\\/s|gbps|mb\\/s|mbps|kb\\/s|kbps|tb\\/s|tbps|ts\\/s|tsps|gs\\/s|gsps|ms\\/s|msps|ks\\/s|ksps|s\\/s|b\\/s|fj|pj|nj|uj|w\\/mm|w\\/cm|tops|gops|ppm'

const NUM_UNIT_JOIN_RE = new RegExp(
  `(\\d(?:\\.\\d+)?)[\\s-]+(${IC_UNIT_PATTERN})(?![a-z])`,
  'g'
)
const NUM_RATE_FOLD_RE = /(\d(?:\.\d+)?)(g|m|k|t)(b|s)ps(?![a-z])/g
const NUM_UNIT_TOKEN_RE = new RegExp(
  `^\\d+(?:\\.\\d+)?(${IC_UNIT_PATTERN}|w|v)$`
)
const QUERY_UNIT_WORD_RE = new RegExp(
  `^(?:${IC_UNIT_PATTERN}|bits?|b|v|w)$`,
  'i'
)

const DELTA_SIGMA_RE =
  /(?:δ|delta)[\s-]*(?:σ|sigma)|(?:σ|sigma)[\s-]*(?:δ|delta)/g

const UM_TO_NM = {
  '0.11': '110', '.11': '110',
  '0.13': '130', '.13': '130',
  '0.15': '150', '.15': '150',
  '0.18': '180', '.18': '180',
  '0.25': '250', '.25': '250',
  '0.35': '350', '.35': '350',
  '0.5': '500', '0.50': '500', '.5': '500', '.50': '500',
  '0.6': '600', '0.60': '600', '.6': '600', '.60': '600',
  '0.8': '800', '0.80': '800', '.8': '800', '.80': '800',
}

const NM_TO_UM_DISPLAY = {
  '110': '0?\\.11',
  '130': '0?\\.13',
  '150': '0?\\.15',
  '180': '0?\\.18',
  '250': '0?\\.25',
  '350': '0?\\.35',
  '500': '0?\\.50?',
  '600': '0?\\.60?',
  '800': '0?\\.80?',
}

const UM_NODE_EQUIV_RE =
  /(?<![0-9])(0?\.(?:11|13|15|18|25|35|50?|60?|80?))um(?![a-z])/g

const AUTO_VENUES = new Set(Object.values(VENUE_ALIAS_MAP).flat().filter(v => !rules.venueAutoExclude.includes(v)))

function configureVenueMetadata(manifest) {
  for (const { code, aliases, abbr, group, color } of manifest.venueMeta || []) {
    if (abbr) VENUE_ABBR[code] = abbr
    if (color) VENUE_COLOR_FALLBACK[code] = color
    if (group === 'journal') JOURNAL_VENUES.add(code)
    else if (group) JOURNAL_VENUES.delete(code)
    if (aliases) VENUE_ALIAS_MAP[code] = aliases
    for (const alias of [code, ...(VENUE_ALIAS_MAP[code] || [])]) {
      const key = alias.toLowerCase()
      if (!rules.venueAutoExclude.includes(key)) AUTO_VENUES.add(key)
    }
  }
}

if (globalThis.window?.PAPERS_MANIFEST) configureVenueMetadata(window.PAPERS_MANIFEST)

export function venueAliasYears(venue, alias, aliases = VENUE_ALIAS_MAP[venue] || []) {
  const renamed = Object.hasOwn(rules.venueYearAliases, alias) && rules.venueYearAliases[alias]
  if (renamed) return venue === renamed.venue ? [renamed.minYear ?? -Infinity, renamed.maxYear ?? Infinity] : null
  return venue.toLowerCase() === alias || aliases.some(a => a.toLowerCase() === alias) ? [-Infinity, Infinity] : null
}
const SI_UNIT_TOKENS = new Set([
  'uw', 'mw', 'nw', 'kw',
  'ua', 'ma', 'na',
  'uv', 'mv', 'nv', 'kv',
  'um', 'nm', 'mm', 'cm',
  'ghz', 'mhz', 'khz', 'thz', 'hz',
  'db', 'dbm', 'dbc',
  'fs', 'ps', 'ns', 'us', 'ms',
  'fj', 'pj', 'nj', 'uj',
  'ppm',
])

const COMPOUND_JOIN_PAIRS = [
  ['delta', 'sigma', 'delta-sigma'],
  ['sigma', 'delta', 'sigma-delta'],
  ['δ', 'σ', 'ΔΣ'],
  ['σ', 'δ', 'ΣΔ'],
  ['mm', 'wave', 'mm-wave'],
  ['sub', 'thz', 'sub-thz'],
  ['dc', 'dc', 'dc-dc'],
  ['ac', 'dc', 'ac-dc'],
  ['dc', 'ac', 'dc-ac'],
  ['op', 'amp', 'op-amp'],
  ['op', 'amps', 'op-amps'],
  ['fin', 'fet', 'fin-fet'],
  ['fd', 'soi', 'fd-soi'],
]

const DIACRITIC_CHAR_CLASS = {
  a: '[aáàâäãåāăą]',
  c: '[cçćĉċč]',
  d: '[dďđð]',
  e: '[eéèêëēĕėęě]',
  g: '[gĝğġģ]',
  i: '[iíìîïĩīĭįı]',
  l: '[lłĺļľ]',
  n: '[nñńņň]',
  o: '[oóòôöõøōŏő]',
  r: '[rŕŗř]',
  s: '[sśŝşš]',
  t: '[tţť]',
  u: '[uúùûüūŭůűųμµ]',
  y: '[yýÿŷ]',
  z: '[zźżž]',
}

function foldBasicLatin(input) {
  if (!input) return ''
  let s = String(input).toLowerCase()
  if (NON_ASCII_RE.test(s)) {
    s = s
      .replace(/[\u00b5\u03bc]/g, 'u')
      .replace(/\u03c2/g, 'σ')
      .replace(/\u2206/g, 'δ')
      .replace(/\u2211/g, 'σ')
      .replace(UNICODE_DASH_RE, '-')
      .replace(UNICODE_SPACE_RE, ' ')
      .replace(/[“”]/g, '"')
      .replace(/[‘’]/g, "'")
      .replace(SPECIAL_LATIN_RE, (ch) => SPECIAL_LATIN_MAP[ch] || ch)
      .normalize('NFD')
      .replace(COMBINING_MARKS_RE, '')
  }
  return s
}

/**
 * Normalize text for IC domain search:
 * - Diacritic folding (Beigné -> beigne, Pöppelmann -> poppelmann, Geläschus -> gelaschus, Rüschlikon -> ruschlikon)
 * - Greek/symbol folding (μ/µ -> u, ΔΣ/ΣΔ/delta-sigma/sigma-delta -> deltasigma, dashes -> -)
 * - Space/hyphen folding for IC terms (mm-wave, sub-thz, dc-dc, ac-dc, so-i, op-amp, fin-fet, fd-soi, ser-des)
 * - Compact `<num><unit>` normalization (65 nm / 65-nm / 65nm -> 65nm, 38 Gb/s / 38Gbps -> 38gb/s)
 * - Optional legacy micron <-> nm equivalence (0.18um <-> 180nm, 0.13um <-> 130nm, ...)
 */
export function normalizeSearchText(input, withNodeEquiv = true) {
  if (!input) return ''
  let s = foldBasicLatin(input)
  if (
    s.indexOf('delta') !== -1 ||
    s.indexOf('sigma') !== -1 ||
    s.indexOf('δ') !== -1 ||
    s.indexOf('σ') !== -1
  ) {
    s = s.replace(DELTA_SIGMA_RE, 'deltasigma')
  }
  if (s.indexOf('-') !== -1 || s.indexOf(' ') !== -1) {
    s = s
      .replace(/\bmm[\s-]+wave\b/g, 'mmwave')
      .replace(/\bsub[\s-]+thz\b/g, 'subthz')
      .replace(/\bdc[\s-]+dc\b/g, 'dcdc')
      .replace(/\bac[\s-]+dc\b/g, 'acdc')
      .replace(/\bdc[\s-]+ac\b/g, 'dcac')
      .replace(/\bso-i\b/g, 'soi')
      .replace(/\bfd[\s-]+soi\b/g, 'fdsoi')
      .replace(/\bop[\s-]+amp(s?)\b/g, 'opamp$1')
      .replace(/\bfin[\s-]+fet(s?)\b/g, 'finfet$1')
      .replace(/\bwi-fi\b/g, 'wifi')
      .replace(/\bser-des\b/g, 'serdes')
      .replace(/\bsar[- ]+adc(s?)\b/g, 'sar adc$1')
      .replace(/(\d)[\s-]+([vw])\b/g, '$1$2')
      .replace(NUM_UNIT_JOIN_RE, '$1$2')
  }
  // Do not turn 10 Gb/s, 10 b/s or 10 bps into a converter resolution.
  if (s.includes('b')) s = s.replace(/(\d)[\s-]*b(?:its?)?\b(?!\s*\/\s*s\b)/g, '$1bit')
  if (s.indexOf('ps') !== -1) {
    s = s.replace(NUM_RATE_FOLD_RE, '$1$2$3/s')
  }
  if (s.includes('.')) {
    s = s.replace(/(\d+)\.(\d+)(?=[kmgt]?(?:hz|[bs]\/s)\b)/g, (_, whole, fraction) => {
      const digits = fraction.replace(/0+$/, '')
      return digits ? whole + '.' + digits : whole
    })
  }
  if (withNodeEquiv && s.indexOf('um') !== -1) {
    s = s.replace(UM_NODE_EQUIV_RE, (_, num) => `${UM_TO_NM[num]}nm`)
  }
  return s
}

const ASCII_3_RE = /^[a-z]{1,3}$/
const FIELD_ALIAS_MAP = rules.fieldAliases

function parseYearConstraint(rawVal) {
  const s = String(rawVal || '').trim().replace(UNICODE_DASH_RE, '-')
  let m = s.match(/^(\d{4})$/)
  if (m) {
    const y = parseInt(m[1], 10)
    return { kind: 'year', min: y, max: y, raw: rawVal }
  }
  m = s.match(/^(\d{4})(?:-|\.\.)(\d{4})$/)
  if (m) {
    const a = parseInt(m[1], 10)
    const b = parseInt(m[2], 10)
    return { kind: 'year', min: Math.min(a, b), max: Math.max(a, b), raw: rawVal }
  }
  m = s.match(/^(>=|<=|>|<)(\d{4})$/)
  if (m) {
    const op = m[1]
    const y = parseInt(m[2], 10)
    if (op === '>=') return { kind: 'year', min: y, max: 9999, raw: rawVal }
    if (op === '>') return { kind: 'year', min: y + 1, max: 9999, raw: rawVal }
    if (op === '<=') return { kind: 'year', min: 0, max: y, raw: rawVal }
    return { kind: 'year', min: 0, max: y - 1, raw: rawVal }
  }
  return null
}

function escapeAccentPattern(str, allowMicroForU = false) {
  let out = ''
  for (let i = 0; i < str.length; i++) {
    const ch = str[i]
    if (ch === 'u' && !allowMicroForU) {
      out += '[uúùûüūŭůűų][\\u0300-\\u036f]*'
    } else if (Object.prototype.hasOwnProperty.call(DIACRITIC_CHAR_CLASS, ch)) {
      out += `${DIACRITIC_CHAR_CLASS[ch]}[\\u0300-\\u036f]*`
    } else if (ch === '-' || ch === ' ') {
      out += '[\\s\\u202f\\-–—−]+'
    } else {
      out += escapeRegExp(ch)
    }
  }
  return out
}

function buildAtomHighlightPattern(atom) {
  if (!atom || atom.kind === 'year' || atom.kind === 'venue') return null
  if (atom.isDoi) return escapeRegExp(atom.raw)

  const norm = atom.norm
  if (!norm) return null

  if (norm === 'deltasigma') {
    return '(?:[Δδ∆]|delta)[\\s\\u202f\\-–—−]*(?:[Σσς∑]|sigma)|(?:[Σσς∑]|sigma)[\\s\\u202f\\-–—−]*(?:[Δδ∆]|delta)'
  }

  if (atom.isResolution) return `(?<![\\d.])${escapeRegExp(norm.slice(0, -3))}[\\s\\-–—−]*b(?:its?)?\\b(?!\\s*\\/\\s*s\\b)`

  if (atom.isWildcard) {
    const stem = norm
    if (/^[a-z0-9.\-]+$/.test(stem)) {
      return `(?<![a-zA-Z0-9])${escapeAccentPattern(stem, false)}[a-zA-Z0-9\\u00c0-\\u024f]*`
    }
    return escapeRegExp(stem)
  }

  // Legacy nm <-> um node highlight (e.g. 0.18um highlights 0.18 μm AND 180 nm)
  if (atom.nodeEquivNm && NM_TO_UM_DISPLAY[atom.nodeEquivNm]) {
    const nm = atom.nodeEquivNm
    const umPat = NM_TO_UM_DISPLAY[nm]
    return `(?<![0-9.])(?:${umPat}[\\s\\u202f\\-–—−]*[uμµ]m|${nm}[\\s\\u202f\\-–—−]*nm)(?![a-zA-Z])`
  }

  // Compact `<num><unit>` highlight (65nm -> 65nm / 65 nm / 65-nm, 38gb/s -> 38 Gb/s / 38Gbps)
  if (atom.isNumUnit) {
    const mRate = norm.match(/^(\d+(?:\.\d+)?)(g|m|k|t)(b|s)\/s$/)
    if (mRate) {
      return `(?<![0-9.])${escapeRegExp(mRate[1])}${mRate[1].includes('.') ? '0*' : '(?:\\.0+)?'}[\\s\\u202f\\-–—−]*${mRate[2]}${mRate[3]}(?:\\/s|ps)(?![a-zA-Z])`
    }
    const mUnit = norm.match(/^(\d+(?:\.\d+)?)([a-z/]+)$/)
    if (mUnit) {
      const unitPat = mUnit[2]
        .replace(/^u/, '[uμµ]')
        .replace(/\//g, '\\s*\\/\\s*')
      const decimal = unitPat.endsWith('hz') ? (mUnit[1].includes('.') ? '0*' : '(?:\\.0+)?') : ''
      return `(?<![0-9.])${escapeRegExp(mUnit[1])}${decimal}[\\s\\u202f\\-–—−]*${unitPat}(?![a-zA-Z])`
    }
  }

  // SI unit token (uW -> μW / µW / uW, allowed after digits like 70µW)
  if (atom.isSiUnit) {
    const unitPat = norm.startsWith('u') ? `[uμµ]${escapeRegExp(norm.slice(1))}` : escapeRegExp(norm)
    return `(?<![a-zA-Z])${unitPat}(?![a-zA-Z])`
  }

  // Compound IC terms
  const compoundPats = {
    mmwave: 'mm[\\s\\u202f\\-–—−]*wave',
    subthz: 'sub[\\s\\u202f\\-–—−]*thz',
    dcdc: 'dc[\\s\\u202f\\-–—−]*dc',
    acdc: 'ac[\\s\\u202f\\-–—−]*dc',
    dcac: 'dc[\\s\\u202f\\-–—−]*ac',
    fdsoi: 'fd[\\s\\u202f\\-–—−]*soi',
    opamp: 'op[\\s\\u202f\\-–—−]*amp',
    opamps: 'op[\\s\\u202f\\-–—−]*amps',
    finfet: 'fin[\\s\\u202f\\-–—−]*fet',
    finfets: 'fin[\\s\\u202f\\-–—−]*fets',
    wifi: 'wi[\\s\\u202f\\-–—−]*fi',
    serdes: 'ser[\\s\\u202f\\-–—−]*des',
  }
  if (Object.prototype.hasOwnProperty.call(compoundPats, norm)) {
    return `(?<![a-zA-Z0-9])${compoundPats[norm]}(?![a-zA-Z0-9])`
  }

  // Short 1-3 ASCII acronym word boundary (+ optional plural s)
  if (atom.isShortAcronym) {
    if (norm === 'io') return '(?<![a-zA-Z0-9])(?:ios?|i\\/o)(?![a-zA-Z0-9])'
    return `(?<![a-zA-Z0-9])${escapeRegExp(norm)}${norm === 'gaa' ? '' : 's?'}(?![a-zA-Z0-9])`
  }

  // Multi-word phrase or mixed word
  if (atom.isPhrase || norm.indexOf(' ') !== -1) {
    if (/^[a-z0-9]+$/.test(norm)) {
      return `(?<![a-zA-Z0-9])${escapeAccentPattern(norm)}(?![a-zA-Z0-9])`
    }
    const words = norm.split(/\s+/).filter(Boolean)
    if (words.length > 0) {
      const inner = words
        .map((w) => {
          if (w === 'deltasigma') {
            return '(?:(?:[Δδ∆]|delta)[\\s\\u202f\\-–—−]*(?:[Σσς∑]|sigma)|(?:[Σσς∑]|sigma)[\\s\\u202f\\-–—−]*(?:[Δδ∆]|delta))'
          }
          if (Object.prototype.hasOwnProperty.call(compoundPats, w)) return compoundPats[w]
          return escapeAccentPattern(w, w.startsWith('u') && SI_UNIT_TOKENS.has(w))
        })
        .join('[\\s\\u202f\\-–—−]+')
      return inner
    }
  }

  // General token (4+ letters, accented Latin, Greek like 8λ, or CJK)
  if (/^[a-z0-9.\-/]+$/.test(norm)) {
    return escapeAccentPattern(norm, false)
  }
  return escapeRegExp(norm).replace(/\s+/g, '[\\s\\u202f]+')
}

export function buildHighlightRegex(parsedQuery, targetField = 'all') {
  if (!parsedQuery || !parsedQuery.valid || parsedQuery.empty) return null
  if (parsedQuery.isRegex) {
    try { return new RegExp(parsedQuery.raw, 'gi') } catch { return null }
  }
  const cache = parsedQuery._hiCache || (parsedQuery._hiCache = Object.create(null))
  if (Object.prototype.hasOwnProperty.call(cache, targetField)) return cache[targetField]

  const atoms = parsedQuery.positiveAtoms || []
  const parts = []
  const seen = Object.create(null)
  for (let i = 0; i < atoms.length; i++) {
    const a = atoms[i]
    if (a.kind === 'year' || a.kind === 'venue') continue
    if (targetField !== 'all' && a.field) {
      if (a.field !== targetField && !(targetField === 'title' && a.field === 'proc')) {
        continue
      }
    }
    const pat = buildAtomHighlightPattern(a)
    if (pat && !seen[pat]) {
      seen[pat] = true
      parts.push(pat)
    }
    if (parts.length >= 24) break
  }
  // Longer patterns first so phrases win over single words
  parts.sort((a, b) => b.length - a.length)
  let re = null
  if (parts.length > 0) {
    try { re = new RegExp(parts.join('|'), 'gi') } catch { re = null }
  }
  cache[targetField] = re
  return re
}

function makeTextAtom(raw, field, isPhrase) {
  const trimmed = String(raw || '').trim()
  if (!trimmed) return null

  if (field === 'year') {
    const yc = parseYearConstraint(trimmed)
    if (yc) return yc
  }
  if (field === 'venue') {
    return {
      kind: 'venue',
      field: 'venue',
      raw: trimmed,
      norm: trimmed.toLowerCase(),
    }
  }

  const isDoi = field === 'doi' || /^10\.\d{4,9}\//.test(trimmed)
  if (isDoi) {
    const low = trimmed.toLowerCase()
    return {
      kind: 'text',
      field: field || null,
      raw: trimmed,
      norm: low,
      isPhrase: Boolean(isPhrase),
      isDoi: true,
      isWildcard: false,
      isShortAcronym: false,
      isSiUnit: false,
      isNumUnit: false,
      nodeEquivNm: null,
      re: null,
      wordRe: null,
    }
  }

  const isWildcard = !isPhrase && trimmed.length > 1 && trimmed.endsWith('*')
  const rawBody = isWildcard ? trimmed.replace(/\*+$/, '') : trimmed
  if (!rawBody) return null

  const useNodeEquiv = field !== 'authors' && field !== 'aff'
  const norm = normalizeSearchText(rawBody, useNodeEquiv).replace(/\s+/g, ' ').trim()
  if (!norm) return null

  if (isWildcard) {
    const isAsciiStem = /^[a-z0-9.\-]+$/.test(norm)
    return {
      kind: 'text',
      field: field || null,
      raw: trimmed,
      norm,
      isPhrase: false,
      isDoi: false,
      isWildcard: true,
      isShortAcronym: false,
      isSiUnit: false,
      isNumUnit: false,
      nodeEquivNm: null,
      re: isAsciiStem ? new RegExp(`(?<![a-z0-9])${escapeRegExp(norm)}[a-z0-9]*`) : null,
      wordRe: isAsciiStem ? new RegExp(`(?<![a-z0-9])${escapeRegExp(norm)}[a-z0-9]*`) : null,
    }
  }

  const isSiUnit = !isPhrase && SI_UNIT_TOKENS.has(norm)
  const isShortAcronym = !isPhrase && !isSiUnit && ASCII_3_RE.test(norm)
  const isResolution = /^\d+(?:\.\d+)?bit$/.test(norm)
  const isNumUnit = !isPhrase && NUM_UNIT_TOKEN_RE.test(norm)
  let nodeEquivNm = null
  if (useNodeEquiv && isNumUnit) {
    const mNm = norm.match(/^(\d+)nm$/)
    if (mNm && Object.prototype.hasOwnProperty.call(NM_TO_UM_DISPLAY, mNm[1])) {
      nodeEquivNm = mNm[1]
    }
  }

  let re = null
  let wordRe = null
  if (field === 'proc') {
    // Match a complete process label or its named parts. GAA and GaAs are distinct.
    re = new RegExp(`(?:^|\\n| / )${escapeRegExp(norm)}(?=$|\\n| / | )`)
    wordRe = re
  } else if (isResolution) {
    re = new RegExp(`(?<![0-9.])${escapeRegExp(norm)}(?![a-z0-9])`)
    wordRe = re
  } else if (isSiUnit) {
    re = new RegExp(`(?<![a-z])${escapeRegExp(norm)}(?![a-z])`)
    wordRe = re
  } else if (isShortAcronym) {
    re =
      norm === 'io'
        ? /(?<![a-z0-9])(?:ios?|i\/o)(?![a-z0-9])/
        : new RegExp(`(?<![a-z0-9])${escapeRegExp(norm)}${norm === 'gaa' ? '' : 's?'}(?![a-z0-9])`)
    wordRe = re
  } else if (isNumUnit) {
    re = new RegExp(`(?<![0-9.])${escapeRegExp(norm)}(?![a-z])`)
    wordRe = re
  } else if (isPhrase && (norm.indexOf(' ') !== -1 || /^[a-z0-9]+$/.test(norm))) {
    const parts = norm.split(' ').filter(Boolean).map(escapeRegExp)
    re = new RegExp(`(?<![a-z0-9])${parts.join('[\\s-]+')}(?![a-z0-9])`)
    wordRe = re
  } else if (/^[a-z0-9]+$/.test(norm)) {
    wordRe = new RegExp(`(?<![a-z0-9])${escapeRegExp(norm)}s?(?![a-z0-9])`)
  }

  return {
    kind: 'text',
    field: field || null,
    raw: rawBody,
    norm,
    isPhrase: Boolean(isPhrase),
    isDoi: false,
    isWildcard: false,
    isShortAcronym,
    isSiUnit,
    isNumUnit,
    isResolution,
    nodeEquivNm,
    re,
    wordRe,
  }
}

function parsePageCount(pg) {
  if (!pg) return 0
  const s = String(pg)
  const count = s.match(/^(\d+) pp\./i)
  if (count) return Number(count[1])
  const prefixed = s.match(/^([CT])(\d+)(?:-\1(\d+))?$/)
  if (prefixed) return prefixed[3] ? Number(prefixed[3]) - Number(prefixed[2]) + 1 : 1
  const separate = s.match(/^(\d+)-(\d+),\s*\d+[a-z]?$/i)
  if (separate) return Number(separate[2]) - Number(separate[1]) + 2
  const letters = s.match(/^(\d+)([A-Z])-\1([A-Z])$/)
  if (letters) return letters[3].charCodeAt(0) - letters[2].charCodeAt(0) + 1
  if (/^[ivxlcdm]+(?:-[ivxlcdm]+)?$/i.test(s)) return s.includes('-') ? 2 : 1
  const m = s.match(/(\d+)\s*[-–—]\s*(\d+)/)
  if (m) {
    const a = parseInt(m[1], 10)
    const b = parseInt(m[2], 10)
    if (b >= a && b - a < 500) return b - a + 1
  }
  return /\b(\d+)\b/.test(s) ? 1 : 0
}

/**
 * Create shared hydration context for progressive sharded loading (`window.PAPERS_MANIFEST`).
 * Unifies shard-local `normAffs` into a single dense global `normAffs[]` table on the fly.
 */
export function createHydrationContext(manifest) {
  configureVenueMetadata(manifest)
  const venues = manifest.venues || []
  const sections = manifest.sections || ['annual', 'tutorial']
  const volTypes = manifest.volTypes || ['']
  const docTypes = manifest.docTypes || []
  const topics = manifest.topics || []
  const subtags = manifest.subtags || []
  const procs = manifest.procs || []
  const baseYear = manifest.meta && typeof manifest.meta.yearBase === 'number' ? manifest.meta.yearBase : 2000

  const nonTechMap = Object.create(null)
  for (const dt of (manifest.meta && manifest.meta.nonTechnicalDocTypes) || []) {
    nonTechMap[dt] = true
  }

  const venueAliasStrings = venues.map((code) => {
    const meta = (manifest.venueMeta || []).find((m) => m.code === code)
    const aliases = (meta && meta.aliases) || VENUE_ALIAS_MAP[code] || [code.toLowerCase()]
    const set = new Set([code.toLowerCase(), ...aliases.map((a) => String(a).toLowerCase())])
    return Array.from(set)
  })
  const shardOffsets = new Map()
  let offset = 0
  const venueRanks = new Map(venues.map((venue, rank) => [venue, rank]))
  const shards = [...(manifest.shards || [])].sort((a, b) =>
    venueRanks.get(a.venue) - venueRanks.get(b.venue) || (b.yearRange?.[1] || 0) - (a.yearRange?.[1] || 0))
  for (const shard of shards) {
    shardOffsets.set(shard.id, offset)
    offset += shard.count
  }

  return {
    manifest,
    venues,
    sections,
    volTypes,
    docTypes,
    topics,
    subtags,
    procs,
    baseYear,
    nonTechMap,
    venueAliasStrings,
    normTopics: topics.map((x) => normalizeSearchText(x || '', false)),
    normSubtags: subtags.map((x) => normalizeSearchText(x || '', true)),
    normProcs: procs.map((x) => normalizeSearchText(x || '', true)),
    normAffs: [],
    normAffNorm: [],
    normAffMap: new Map(),
    shardOffsets,
    nextId: offset,
  }
}

function internGlobalNormAff(ctx, name) {
  const key = name || ''
  let idx = ctx.normAffMap.get(key)
  if (idx === undefined) {
    idx = ctx.normAffs.length
    ctx.normAffs.push(key)
    ctx.normAffNorm.push(normalizeSearchText(key, false))
    ctx.normAffMap.set(key, idx)
  }
  return idx
}

/**
 * Hydrate a single per-venue shard (`window.__PAPERS_SHARDS[id]`) into indexed paper objects.
 */
export function hydrateShard(shard, ctx, lazy = false) {
  if (!shard || !Array.isArray(shard.rows)) return []
  const {
    venues, sections, volTypes, docTypes, topics,
    subtags, procs, baseYear, nonTechMap, venueAliasStrings,
    normTopics, normSubtags, normProcs,
  } = ctx

  const rawAffs = shard.rawAffs || []
  const localNormAffs = shard.normAffs || []
  const doiPrefixes = shard.doiPrefixes || []
  const authorPool = shard.authorPool || null
  const authorsInterned = Boolean(shard.authorsInterned && authorPool)

  const decodedRawAffs = new Array(rawAffs.length)
  const normRawAffs = new Array(rawAffs.length)
  for (let a = 0; !lazy && a < rawAffs.length; a++) {
    const dec = decodeEntities(rawAffs[a])
    decodedRawAffs[a] = dec
    normRawAffs[a] = normalizeSearchText(dec, false)
  }

  const localToGlobalNa = new Int32Array(localNormAffs.length)
  for (let i = 0; i < localNormAffs.length; i++) {
    localToGlobalNa[i] = internGlobalNormAff(ctx, localNormAffs[i])
  }

  const normAuthorPool = authorsInterned && !lazy
    ? authorPool.map((x) => foldBasicLatin(x || ''))
    : null

  const rows = shard.rows
  const start = ctx.shardOffsets.get(shard.id) ?? ctx.nextId
  if (!ctx.shardOffsets.has(shard.id)) ctx.nextId += rows.length

  // The UI expands only rows it displays or exports. The search worker indexes every row.
  function read(i) {
    const id = start + i
    const r = rows[i]
    const vIdx = r[0]
    const yOff = r[1]
    const sIdx = r[2]
    const vtIdx = r[3]
    const dtIdx = r[4]
    const pg = r[5] || ''
    const isEa = r[6] === 1
    const title = r[7] || ''
    const auField = r[8]
    const afIdx = r[9]
    const naLocalIdx = r[10]
    const tpIdx = r[11]
    const stIds = r[12]
    const prIds = r[13]
    const dpIdx = r[14]
    const ds = r[15] || ''
    const arnumber = r[16]
    const [volume, issue, publication_number, is_number, publication_date] = shard.publicationPool[r[17]]
    const ieeeUrl = arnumber ? `https://ieeexplore.ieee.org/document/${arnumber}` : ''

    const naIdx = localToGlobalNa[naLocalIdx]
    const normAff = ctx.normAffs[naIdx] || ''
    const _normAff = ctx.normAffNorm[naIdx] || ''

    let authorList
    let authors
    let _authors
    if (authorsInterned) {
      const alen = auField.length
      authorList = new Array(alen)
      const normAu = new Array(alen)
      for (let ai = 0; ai < alen; ai++) {
        const idx = auField[ai]
        authorList[ai] = authorPool[idx]
        normAu[ai] = lazy ? foldBasicLatin(authorPool[idx]) : normAuthorPool[idx]
      }
      authors = alen > 0 ? authorList.join('; ') : ''
      _authors = alen > 0 ? normAu.join('; ') : ''
    } else {
      authors = auField || ''
      authorList = authors ? authors.split(';').map((x) => x.trim()).filter(Boolean) : []
      _authors = foldBasicLatin(authors)
    }

    const stNames = stIds.map((si) => subtags[si])
    const prNames = prIds.map((pi) => procs[pi])

    const docType = docTypes[dtIdx]
    const doi = doiPrefixes[dpIdx] + ds
    const related = ctx.manifest.related?.[doi]
    const isAgenda = sections[sIdx] === 'agenda'
    const agendaSlot = ctx.manifest.agendaSlots[doi] || ''
    const candidateAff = ctx.manifest.candidateAffiliations[doi]
    const isIeeeId = doi.startsWith('ieee:')
    const hasDoi = doi.startsWith('10.')
    const doiUrl = hasDoi ? `https://doi.org/${doi}` : ieeeUrl || ctx.manifest.externalRecords[doi]
    const affRaw = rawAffs[afIdx] || ''
    const affDisp = lazy ? decodeEntities(affRaw) : decodedRawAffs[afIdx] || ''
    const topic = topics[tpIdx] || ''
    const hasRawLatex = title.indexOf('$') !== -1 || title.indexOf('\\') !== -1
    const titlePlain = hasRawLatex ? formatTitlePlainText(title) : title
    const _titleNorm = normalizeSearchText(titlePlain, true)
    const _title = hasRawLatex
      ? `${_titleNorm}\n${foldBasicLatin(title)}\n${foldBasicLatin(formatCitationTitle(title))}`
      : _titleNorm

    const _affRaw = lazy ? normalizeSearchText(affDisp, false) : normRawAffs[afIdx]
    const _affCombined = _normAff ? `${_normAff}\n${_affRaw}` : _affRaw
    const _doi = doi.toLowerCase()
    const _topic = normTopics[tpIdx] || ''
    const _subtags = stIds.length > 0 ? stIds.map((si) => normSubtags[si]).join('\n') : ''
    const _procs = prIds.length > 0 ? prIds.map((pi) => normProcs[pi]).join('\n') : ''
    const _tags =
      (_topic ? _topic : '') +
      (_subtags ? `${_topic ? '\n' : ''}${_subtags}` : '') +
      (_procs ? `${_topic || _subtags ? '\n' : ''}${_procs}` : '')

    return {
      id,
      venue: venues[vIdx],
      venueId: vIdx,
      year: baseYear + yOff,
      yearIdx: yOff,
      section: sections[sIdx],
      sectionId: sIdx,
      vol_type: volTypes[vtIdx] || '',
      volTypeId: vtIdx,
      doc_type: docType,
      docTypeId: dtIdx,
      is_tech: !isAgenda && !nonTechMap[docType],
      isAgenda,
      agendaSlot,
      candidateAff,
      pages: pg,
      pagesFormatted: formatPageRange(pg),
      pageCount: parsePageCount(pg),
      is_ea: isEa,
      title,
      titlePlain,
      hasRawLatex,
      authors,
      authorList,
      authorIds: null,
      aff: affRaw,
      aff_display: affDisp,
      norm_aff: normAff,
      normAffId: naIdx,
      topic,
      topicShort: (TOPIC_META[topic] && TOPIC_META[topic].short) || topic,
      topicId: tpIdx,
      subtags: stNames,
      subtagIds: stIds,
      process: prNames,
      procIds: prIds,
      doi,
      doiUrl,
      related,
      ieeeUrl,
      arnumber,
      volume,
      issue,
      publication_number,
      is_number,
      publication_date,
      isIeeeDocId: isIeeeId,
      hasDoi,
      _venueL: venues[vIdx].toLowerCase(),
      _venueAliases: venueAliasStrings[vIdx] || [venues[vIdx].toLowerCase()],
      _title,
      _titleSort: _titleNorm,
      _authors,
      _aff: _affCombined,
      _affRaw,
      _normAff,
      _doi,
      _topic,
      _subtags,
      _procs,
      _tags,
    }
  }
  if (!lazy) return rows.map((_, i) => read(i))
  return rows.map((r, i) => {
    const doi = doiPrefixes[r[14]] + (r[15] || '')
    const isAgenda = sections[r[2]] === 'agenda'
    return { id: start + i, doi, _doi: doi.toLowerCase(), isAgenda, venue: venues[r[0]],
      is_tech: !isAgenda && !nonTechMap[docTypes[r[4]]], read, index: i }
  })
}

export function expandPaper(row) {
  return row.read(row.index)
}

export function shardMatches(meta, payload) {
  return payload?.id === meta.id && payload.venue === meta.venue &&
    Array.isArray(payload.rows) && payload.rows.length === meta.count
}

export function compareYearDesc(a, b) {
  return b.year - a.year || a.venueId - b.venueId || a.sectionId - b.sectionId || a.id - b.id
}

/**
 * Load a per-venue JS shard via classic `<script async>` tag (works over both
 * GitHub Pages HTTPS and local double-click `file:///` with zero CORS restrictions).
 */
export function loadShardScript(shardMeta) {
  return new Promise((resolve, reject) => {
    const existing = window.__PAPERS_SHARDS && window.__PAPERS_SHARDS[shardMeta.id]
    if (existing) {
      resolve(existing)
      return
    }
    const script = document.createElement('script')
    const version = window.PAPERS_MANIFEST.generatedAt
    script.src = `./${shardMeta.file}?v=${encodeURIComponent(version)}`
    script.async = true
    script.onload = () => {
      const data = window.__PAPERS_SHARDS && window.__PAPERS_SHARDS[shardMeta.id]
      if (data) resolve(data)
      else reject(new Error(`Shard payload missing after load: ${shardMeta.id}`))
    }
    script.onerror = () => reject(new Error(`Failed to load shard script: ${shardMeta.file}`))
    document.head.appendChild(script)
  })
}

/**
 * Legacy single-file hydration wrapper (still supported if `window.PAPERS_DB` is present).
 */
export function hydrateDB(db) {
  if (!db || !Array.isArray(db.rows)) {
    throw new Error('Invalid PAPERS_DB payload')
  }
  const ctx = createHydrationContext(db)
  return hydrateShard(db, ctx)
}

/**
 * Recursive-descent Boolean AST parser for IC queries (never throws).
 * Supports:
 * - Parentheses: `(buck OR boost) 28nm`, `-(SRAM OR DRAM)`
 * - Operators: implicit space AND, uppercase `AND`, `OR` / `|`, `NOT`, `-term`, `-"phrase"`
 * - ASCII `"..."` and Chinese `“...”` quoted phrases
 * - Prefix wildcard: `rectif*`
 * - Field prefixes: `title:`/`t:`, `author:`/`au:`/`a:`, `aff:`/`org:`/`inst:`, `doi:`,
 *   `venue:`/`v:`, `year:`/`y:` (`2025`, `2022-2026`, `>=2024`, `<=2010`), `topic:`, `tag:`, `proc:`
 * - Unit & compound coalescing: `65 nm` == `65nm` == `65-nm`, `delta sigma` == `ΔΣ`
 */
export function parseQuery(raw, isRegex, scope = 'all') {
  const text = raw === null || raw === undefined ? '' : String(raw)
  const trimmed = text.trim()
  const makeEmpty = () => ({
    valid: true,
    empty: true,
    raw: text,
    isRegex: Boolean(isRegex),
    regex: null,
    ast: null,
    positiveAtoms: [],
    recognized: [],
    positivePhrase: null,
    highlightTerms: [],
    hiRegex: null,
    _hiCache: Object.create(null),
    error: null,
    notice: null,
  })

  if (!trimmed) return makeEmpty()

  if (isRegex) {
    try {
      const re = new RegExp(trimmed, 'i')
      return {
        ...makeEmpty(),
        empty: false,
        raw: trimmed,
        isRegex: true,
        regex: re,
      }
    } catch (err) {
      return {
        ...makeEmpty(),
        valid: false,
        empty: false,
        raw: trimmed,
        isRegex: true,
        error: err && err.message ? err.message : '无效的正则表达式',
      }
    }
  }

  const recognized = []
  const notices = []
  const addNotice = (msg) => {
    if (!notices.includes(msg)) notices.push(msg)
  }

  const rawTokens = []
  let i = 0
  const len = trimmed.length

  const isStopChar = (c) => /\s/.test(c) || c === '(' || c === ')' || c === '|' || c === '（' || c === '）'

  while (i < len) {
    const ch = trimmed[i]
    if (/\s/.test(ch)) { i++; continue }
    if (ch === '(' || ch === '（') { rawTokens.push({ type: 'lparen' }); i++; continue }
    if (ch === ')' || ch === '）') { rawTokens.push({ type: 'rparen' }); i++; continue }
    if (ch === '|') { rawTokens.push({ type: 'or' }); i++; continue }

    // Leading negation `-` (e.g. `-SRAM`, `-"power amp"`, `-(a OR b)`, `-author:Smith`)
    if (
      (ch === '-' || ch === '−') &&
      i + 1 < len &&
      !/\s/.test(trimmed[i + 1]) &&
      trimmed[i + 1] !== '|' &&
      trimmed[i + 1] !== ')' &&
      trimmed[i + 1] !== '）'
    ) {
      rawTokens.push({ type: 'not' })
      i++
      continue
    }

    // Quoted exact phrase (ASCII "..." or Chinese “...”)
    if (ch === '"' || ch === '“') {
      const closeCh = ch === '“' ? '”' : '"'
      i++
      const startQ = i
      while (i < len && trimmed[i] !== closeCh && !(closeCh === '”' && trimmed[i] === '"')) {
        if (trimmed[i] === '\\' && i + 1 < len && trimmed[i + 1] === '"') { i += 2; continue }
        i++
      }
      const phrase = trimmed.slice(startQ, i).replace(/\\"/g, '"').trim()
      if (i < len && (trimmed[i] === closeCh || (closeCh === '”' && trimmed[i] === '"'))) {
        i++
      } else {
        addNotice('引号未闭合，已自动按结尾补全')
      }
      if (phrase) rawTokens.push({ type: 'atom', field: null, raw: phrase, isPhrase: true })
      continue
    }

    // Word or field:value (including field:"quoted phrase")
    const start = i
    while (i < len && !isStopChar(trimmed[i]) && trimmed[i] !== '"' && trimmed[i] !== '“') i++
    const word = trimmed.slice(start, i)

    // Field prefix with adjacent quoted value: e.g. author:"Kofi Makinwa" or title:“active rectifier”
    if (word.endsWith(':') && i < len && (trimmed[i] === '"' || trimmed[i] === '“')) {
      const pfx = word.slice(0, -1).toLowerCase()
      const mapped = Object.prototype.hasOwnProperty.call(FIELD_ALIAS_MAP, pfx) ? FIELD_ALIAS_MAP[pfx] : null
      const closeCh = trimmed[i] === '“' ? '”' : '"'
      i++
      const startQ = i
      while (i < len && trimmed[i] !== closeCh && !(closeCh === '”' && trimmed[i] === '"')) {
        if (trimmed[i] === '\\' && i + 1 < len && trimmed[i + 1] === '"') { i += 2; continue }
        i++
      }
      const phrase = trimmed.slice(startQ, i).replace(/\\"/g, '"').trim()
      if (i < len && (trimmed[i] === closeCh || (closeCh === '”' && trimmed[i] === '"'))) i++
      else addNotice('引号未闭合，已自动按结尾补全')
      if (phrase) {
        rawTokens.push({
          type: 'atom',
          field: mapped,
          raw: mapped ? phrase : `${word}${phrase}`,
          isPhrase: true,
        })
      }
      continue
    }

    if (word === 'OR') { rawTokens.push({ type: 'or' }); continue }
    if (word === 'AND') { rawTokens.push({ type: 'and' }); continue }
    if (word === 'NOT') { rawTokens.push({ type: 'not' }); continue }

    const colonIdx = word.indexOf(':')
    if (colonIdx > 0 && colonIdx < word.length - 1) {
      const pfx = word.slice(0, colonIdx).toLowerCase()
      if (Object.prototype.hasOwnProperty.call(FIELD_ALIAS_MAP, pfx)) {
        const mapped = FIELD_ALIAS_MAP[pfx]
        const val = word.slice(colonIdx + 1)
        if (mapped === 'year' && !parseYearConstraint(val)) {
          addNotice(`无法识别的年份格式「${word}」，已按普通词搜索`)
          rawTokens.push({ type: 'atom', field: null, raw: word, isPhrase: false })
        } else {
          rawTokens.push({ type: 'atom', field: mapped, raw: val, start, end: i })
        }
        continue
      }
    }

    if (word) {
      rawTokens.push({ type: 'atom', field: null, raw: word, start, end: i })
    }
  }

  // Coalesce adjacent `<num> <unit>` (e.g. `65 nm` -> `65nm`, `38 Gb/s` -> `38Gb/s`, `3.2 W/mm` -> `3.2W/mm`)
  // and canonical 2-word IC pairs (`delta sigma` -> `delta-sigma`, `mm wave` -> `mm-wave`, ...)
  const tokens = []
  for (let t = 0; t < rawTokens.length; t++) {
    const cur = rawTokens[t]
    const nxt = rawTokens[t + 1]
    if (
      cur.type === 'atom' &&
      !cur.isPhrase &&
      nxt &&
      nxt.type === 'atom' &&
      !nxt.isPhrase &&
      nxt.field === null &&
      cur.field !== 'doi' &&
      cur.field !== 'year' &&
      cur.field !== 'venue' &&
      cur.field !== 'authors'
    ) {
      const nxtFolded = foldBasicLatin(nxt.raw)
      if (/^\d+(?:\.\d+)?$/.test(cur.raw) && QUERY_UNIT_WORD_RE.test(nxtFolded)) {
        tokens.push({ type: 'atom', field: cur.field, raw: `${cur.raw}${nxt.raw}`, start: cur.start, end: nxt.end })
        t++
        continue
      }
      const curFolded = foldBasicLatin(cur.raw)
      let joined = null
      for (let p = 0; p < COMPOUND_JOIN_PAIRS.length; p++) {
        const pair = COMPOUND_JOIN_PAIRS[p]
        if (curFolded === pair[0] && nxtFolded === pair[1]) {
          joined = pair[2]
          break
        }
      }
      if (joined) {
        tokens.push({ type: 'atom', field: cur.field, raw: joined, isPhrase: false })
        t++
        continue
      }
    }
    tokens.push(cur)
  }

  // Recursive-descent parser
  let pos = 0
  const peek = () => tokens[pos] || null

  function parseOr() {
    let left = parseAnd()
    while (peek() && peek().type === 'or') {
      pos++
      const right = parseAnd()
      if (!left) {
        left = right
        addNotice('检测到多余的 OR 运算符，已自动忽略')
      } else if (!right) {
        addNotice('检测到末尾悬空的 OR 运算符，已自动忽略')
      } else {
        left = left.op === 'or' ? { op: 'or', items: [...left.items, right] } : { op: 'or', items: [left, right] }
      }
    }
    return left
  }

  function parseAnd() {
    const items = []
    while (pos < tokens.length) {
      const tk = peek()
      if (!tk || tk.type === 'or' || tk.type === 'rparen') break
      if (tk.type === 'and') {
        pos++
        if (items.length === 0 || !peek() || peek().type === 'or' || peek().type === 'rparen') {
          addNotice('检测到多余的 AND 运算符，已自动忽略')
        }
        continue
      }
      const node = parseUnary()
      if (node) items.push(node)
    }
    if (items.length === 0) return null
    if (items.length === 1) return items[0]
    return { op: 'and', items }
  }

  function parseUnary() {
    const tk = peek()
    if (!tk) return null
    if (tk.type === 'not') {
      pos++
      const inner = parseUnary()
      if (!inner) {
        addNotice('检测到悬空的否定符，已自动忽略')
        return null
      }
      return { op: 'not', item: inner }
    }
    if (tk.type === 'lparen') {
      pos++
      const inner = parseOr()
      if (peek() && peek().type === 'rparen') {
        pos++
      } else {
        addNotice('括号未闭合，已自动忽略多余括号')
      }
      return inner
    }
    if (tk.type === 'atom') {
      pos++
      const make = (word, field = tk.field, phrase = tk.isPhrase) => {
        const atom = makeTextAtom(word, field, phrase)
        return atom ? { op: 'atom', atom } : null
      }
      const mark = label => recognized.push({ label, start: tk.start, end: tk.end })
      const word = tk.raw
      const field = tk.field || scope
      if (!tk.isPhrase) {
        if (field === 'all' || field === 'doi') {
          const id = paperIdentifier(word)
          if (id) {
            mark(id.startsWith('10.') ? 'DOI' : 'IEEE 文档号 ' + id)
            const node = make(id, 'doi')
            if (/^\d+$/.test(id)) node.atom.ieeeDocument = true
            return node
          }
        }
        if (field === 'all') {
          if (/^20\d\d(?:[-–—]20\d\d)?年?$/.test(word)) {
            const year = word.replace(/年$/, '')
            mark('年份 ' + year)
            return make(year, 'year')
          }
          if (AUTO_VENUES.has(word.toLowerCase())) {
            mark('来源 ' + word.toUpperCase())
            return make(word, 'venue')
          }
          if (/^sar[-–‐‑]adcs?$/i.test(word)) {
            return { op: 'and', items: [make('SAR'), make('ADC')] }
          }
        }
        const term = resolveTerm(word, field)
        if (term) {
          mark((term.field === 'aff' ? '单位 ' : word + ' · ') + term.label)
          const items = term.words.map(w => make(w, term.field || tk.field, w.includes(' ')))
          return items.length === 1 ? items[0] : { op: 'or', items }
        }
      }
      const node = make(word)
      if (node?.atom.isNumUnit && (field === 'all' || field === 'title')) {
        const rates = equivalentRates(node.atom.norm)
        if (rates.length) return { op: 'or', items: [node, ...rates.map(rate => make(rate))] }
      }
      if (node?.atom.isResolution && !tk.isPhrase) mark(node.atom.norm.slice(0, -3) + ' bit')
      return node
    }
    pos++
    return null
  }

  const rootParts = []
  while (pos < tokens.length) {
    if (peek().type === 'rparen') {
      addNotice('检测到多余的右括号，已自动忽略')
      pos++
      continue
    }
    const expr = parseOr()
    if (expr) rootParts.push(expr)
    else if (pos < tokens.length) pos++
  }

  const ast =
    rootParts.length === 0
      ? null
      : rootParts.length === 1
      ? rootParts[0]
      : { op: 'and', items: rootParts }

  if (!ast) return makeEmpty()

  // Collect positive (non-negated) atoms for relevance ranking & highlighting
  const positiveAtoms = []
  const seenAtomKey = Object.create(null)
  const barePositiveWords = []
  function collectPositive(node, negated) {
    if (!node) return
    if (node.op === 'not') { collectPositive(node.item, !negated); return }
    if (node.op === 'and' || node.op === 'or') {
      for (let k = 0; k < node.items.length; k++) collectPositive(node.items[k], negated)
      return
    }
    if (node.op === 'atom' && !negated) {
      const a = node.atom
      const key = `${a.kind}:${a.field || ''}:${a.norm || a.raw}:${a.isWildcard ? '*' : ''}`
      if (!seenAtomKey[key]) {
        seenAtomKey[key] = true
        positiveAtoms.push(a)
      }
      if (a.kind === 'text' && !a.field && !a.isWildcard && !a.isDoi) {
        barePositiveWords.push(a.norm)
      }
    }
  }
  collectPositive(ast, false)

  // Construct optional exact multi-word positive phrase regex for relevance bonus
  let positivePhrase = null
  if (barePositiveWords.length >= 2) {
    const joined = barePositiveWords.join(' ').split(/\s+/).filter(Boolean)
    if (joined.length >= 2 && joined.length <= 8) {
      try {
        positivePhrase = new RegExp(`(?<![a-z0-9])${joined.map(escapeRegExp).join('[\\s-]+')}(?![a-z0-9])`)
      } catch {
        positivePhrase = null
      }
    }
  }

  const simple = !/[()"“”|]|(?:^|\s)(?:OR|NOT|AND|-\S)/.test(trimmed)
  const parsed = {
    valid: true,
    empty: false,
    raw: trimmed,
    rawNorm: normalizeSearchText(trimmed, true),
    isRegex: false,
    regex: null,
    ast,
    recognized: simple ? recognized.map(item => ({
      ...item,
      without: (trimmed.slice(0, item.start) + trimmed.slice(item.end)).trim().replace(/\s+/g, ' '),
    })) : [],
    positiveAtoms,
    positivePhrase,
    highlightTerms: positiveAtoms.filter((a) => a.kind === 'text').map((a) => a.raw),
    hiRegex: null,
    _hiCache: Object.create(null),
    error: null,
    notice: notices.length > 0 ? notices[0] : null,
  }
  parsed.hiRegex = buildHighlightRegex(parsed, 'all')
  return parsed
}

function getHaystack(paper, field) {
  if (field === 'title') return paper._title
  if (field === 'authors') return paper._authors
  if (field === 'aff') return paper._aff
  if (field === 'doi') return paper._doi
  if (field === 'topic') return paper._topic
  if (field === 'tag') return paper._subtags
  if (field === 'proc') return paper._procs
  return paper._all
}

function getRawFieldForRegex(paper, scope) {
  if (scope === 'title') return paper.hasRawLatex ? `${paper.titlePlain}\n${paper.title}` : paper.title
  if (scope === 'authors') return paper.authors
  if (scope === 'aff') return paper.norm_aff ? `${paper.norm_aff}\n${paper.aff_display}` : paper.aff_display
  if (scope === 'doi') return paper.doi
  return (
    `${paper.titlePlain}${paper.hasRawLatex ? `\n${paper.title}` : ''}\n${paper.authors}\n${paper.norm_aff}\n${paper.aff_display}\n${paper.doi}` +
    (paper.topic ? `\n${paper.topic}` : '') +
    (paper.subtags.length ? `\n${paper.subtags.join('\n')}` : '') +
    (paper.process.length ? `\n${paper.process.join('\n')}` : '')
  )
}

function matchAtomInText(atom, hay) {
  if (!hay) return false
  if (atom.re) return atom.re.test(hay)
  return hay.indexOf(atom.norm) !== -1
}

function matchAtom(paper, atom, defaultScope) {
  if (atom.kind === 'year') {
    return paper.year >= atom.min && paper.year <= atom.max
  }
  if (atom.kind === 'venue') {
    const renamed = Object.hasOwn(rules.venueYearAliases, atom.norm) && rules.venueYearAliases[atom.norm]
    if (renamed) return paper.venue === renamed.venue &&
      paper.year >= (renamed.minYear ?? -Infinity) && paper.year <= (renamed.maxYear ?? Infinity)
    return paper._venueL === atom.norm || paper._venueAliases.includes(atom.norm)
  }
  const targetField = atom.field || defaultScope || 'all'
  if (targetField === 'doi') {
    const key = atom.norm
    if (atom.ieeeDocument) return paper.arnumber === key
    return paper._doi.includes(key) || paper.related?.alias === key || paper.arnumber === key
  }
  if (targetField === 'proc') {
    return matchAtomInText(atom, paper._procs)
  }
  if (targetField === 'all') {
    return (
      matchAtomInText(atom, paper._title) ||
      matchAtomInText(atom, paper._authors) ||
      matchAtomInText(atom, paper._aff) ||
      matchAtomInText(atom, paper._doi) ||
      paper.arnumber === atom.raw || paper.related?.alias === atom.raw.toLowerCase() ||
      (paper.isAgenda && paper.agendaSlot.split(' ')[0].toLowerCase() === atom.raw.toLowerCase()) ||
      matchAtomInText(atom, paper._tags)
    )
  }
  return matchAtomInText(atom, getHaystack(paper, targetField))
}

function evalAst(paper, node, defaultScope, note) {
  if (!node) return true
  if (node.op === 'atom') {
    const a = node.atom
    return matchAtom(paper, a, defaultScope) || Boolean(note && !a.field && a.kind === 'text' && matchAtomInText(a, note))
  }
  if (node.op === 'not') return !evalAst(paper, node.item, defaultScope, note)
  if (node.op === 'and') {
    for (let i = 0; i < node.items.length; i++) {
      if (!evalAst(paper, node.items[i], defaultScope, note)) return false
    }
    return true
  }
  if (node.op === 'or') {
    for (let i = 0; i < node.items.length; i++) {
      if (evalAst(paper, node.items[i], defaultScope, note)) return true
    }
    return false
  }
  return true
}

export function matchContext(paper, parsed, scope, note) {
  if (scope !== 'all' || !parsed?.positiveAtoms.length) return ''
  for (const atom of parsed.positiveAtoms) {
    if (atom.kind !== 'text' || atom.isDoi || matchAtomInText(atom, paper._title)) continue
    if (!atom.field && note && matchAtomInText(atom, normalizeSearchText(note))) return '笔记命中'
    if (atom.field && atom.field !== 'tag') continue
    if (matchAtomInText(atom, paper._subtags)) {
      const label = paper.subtags.find(t => matchAtomInText(atom, normalizeSearchText(t)))
      if (label) return '方向匹配 · ' + label
    }
  }
  return ''
}

export function matchPaperQuery(paper, parsed, scope, note) {
  if (!parsed || parsed.empty || !parsed.valid) return true
  if (parsed.isRegex) return parsed.regex.test(getRawFieldForRegex(paper, scope))
  return evalAst(paper, parsed.ast, scope || 'all', scope === 'all' && note ? normalizeSearchText(note) : '')
}

/**
 * Deterministic relevance score for matched papers:
 * exact DOI (+200) > exact title phrase (+120) > whole-word title (+45 + all-in-title bonus +40)
 * > substring/unit-equiv title (+22) > author / normalized aff (+32) > subtag/proc/topic (+18)
 * > raw affiliation (+10), plus subtle recency tie-breaker `(year - 2000) * 0.25`.
 */
export function scorePaperRelevance(paper, parsed, scope = 'all') {
  if (!parsed || parsed.empty || !parsed.valid) {
    return (paper.year - 2000) * 0.25
  }
  let score = (paper.year - 2000) * 0.25
  if (parsed.isRegex) {
    if (parsed.regex.test(paper.titlePlain || paper.title)) score += 60
    else if (parsed.regex.test(paper.authors) || parsed.regex.test(paper.norm_aff)) score += 32
    else score += 12
    return score
  }

  const rawLow = parsed.raw.toLowerCase()
  if (paper._doi && (paper._doi === rawLow || paper._doi === rawLow.replace(/^doi:/, ''))) {
    score += 200
  }

  if (parsed.positivePhrase && parsed.positivePhrase.test(paper._title)) {
    score += 120
  }

  const atoms = parsed.positiveAtoms || []
  let textAtomCount = 0
  let titleHits = 0

  for (let i = 0; i < atoms.length; i++) {
    const a = atoms[i]
    if (a.kind === 'year' || a.kind === 'venue') continue
    textAtomCount++

    if (a.isDoi) {
      if (paper._doi === a.norm) score += 200
      else if (paper._doi.indexOf(a.norm) !== -1) score += 110
      continue
    }

    if (a.isPhrase && matchAtomInText(a, paper._title)) {
      score += 120
      titleHits++
    } else if (a.wordRe && a.wordRe.test(paper._title)) {
      score += 45
      titleHits++
    } else if (matchAtomInText(a, paper._title)) {
      score += 22
      titleHits++
    }

    if (matchAtomInText(a, paper._authors)) {
      score += a.field === 'authors' || scope === 'authors' ? 56 : 32
    }
    if (matchAtomInText(a, paper._normAff)) {
      score += a.field === 'aff' || scope === 'aff' ? 56 : 32
    } else if (matchAtomInText(a, paper._affRaw)) {
      score += a.field === 'aff' || scope === 'aff' ? 28 : 10
    }
    if (matchAtomInText(a, paper._tags)) {
      score += a.field === 'tag' || a.field === 'proc' || a.field === 'topic' ? 36 : 18
    }
  }

  if (textAtomCount >= 2 && titleHits === textAtomCount) {
    score += 40
  }
  return score
}

export function createDefaultFilters() {
  return {
    tab: 'explore', // 'explore' | 'insights' | 'saved'
    query: '',
    papers: [],
    folder: '',
    scope: 'all', // 'all' | 'title' | 'authors' | 'aff' | 'doi'
    isRegex: false,
    venues: [], // [] = all; ['ISSCC'] / ['CICC'] / ['JSSC']
    yearRange: [2000, 2026],
    hideNonTech: true,
    recordScope: 'all',
    tutorialOnly: false,
    eaOnly: false,
    volTypes: [],
    docTypes: [],
    topics: [],
    subtags: [],
    subtagMode: 'or',
    procs: [],
    procMode: 'or',
    normAffs: [],
    author: null,
    savedFilter: 'all', // 'all' | 'starred' | 'want' | 'reading' | 'done' | 'noted'
    sortBy: 'year',
    sortDir: 'desc',
  }
}

export function isPresetActive(filters, preset) {
  if (!preset) return false
  if (preset.kind === 'reset') {
    return (
      filters.subtags.length === 0 &&
      filters.yearRange[0] === 2000 &&
      filters.yearRange[1] === 2026
    )
  }
  if (preset.kind === 'subtags') {
    if (!filters.subtags.length) return false
    return preset.subtags.every((t) => filters.subtags.includes(t))
  }
  if (preset.kind === 'years') {
    return filters.yearRange[0] === preset.range[0] && filters.yearRange[1] === preset.range[1]
  }
  if (preset.kind === 'ea') {
    return Boolean(filters.eaOnly)
  }
  return false
}

export function applyPresetToggle(filters, presetId) {
  const preset = QUICK_PRESETS.find((p) => p.id === presetId)
  if (!preset) return filters
  const next = {
    ...filters,
    subtags: filters.subtags.slice(),
    yearRange: [filters.yearRange[0], filters.yearRange[1]],
  }
  if (preset.kind === 'reset') {
    next.subtags = []
    next.yearRange = [2000, 2026]
    return next
  }
  if (preset.kind === 'subtags') {
    const active = isPresetActive(filters, preset)
    if (active) {
      const keep = Object.create(null)
      for (const other of QUICK_PRESETS) {
        if (other.id !== preset.id && other.kind === 'subtags' && isPresetActive(filters, other)) {
          for (const t of other.subtags) keep[t] = true
        }
      }
      next.subtags = next.subtags.filter((t) => !preset.subtags.includes(t) || keep[t])
    } else {
      for (const t of preset.subtags) {
        if (!next.subtags.includes(t)) next.subtags.push(t)
      }
      next.subtagMode = 'or'
    }
  } else if (preset.kind === 'years') {
    next.yearRange = isPresetActive(filters, preset)
      ? [2000, 2026]
      : [preset.range[0], preset.range[1]]
  } else if (preset.kind === 'ea') {
    next.eaOnly = !next.eaOnly
    if (next.eaOnly) {
      next.tutorialOnly = false
      next.volTypes = []
    }
  }
  return next
}

export function matchSavedFilter(paper, savedFilter, store) {
  if (!store) return false
  const doi = paper.doi
  const starred = Boolean(store.bookmarks && store.bookmarks[doi])
  const st = (store.status && store.status[doi]) || 'unread'
  const hasNote = Boolean(store.notes && store.notes[doi] && store.notes[doi].trim().length > 0)
  if (savedFilter === 'starred') return starred
  if (savedFilter === 'want') return st === 'want'
  if (savedFilter === 'reading') return st === 'reading'
  if (savedFilter === 'done') return st === 'done'
  if (savedFilter === 'noted') return hasNote
  return starred || st !== 'unread' || hasNote || Boolean(store.folders?.[doi] || store.metrics?.[doi] || store.noteCopies?.[doi])
}

function buildSet(arr) {
  if (!arr || arr.length === 0) return null
  const map = Object.create(null)
  for (let i = 0; i < arr.length; i++) map[arr[i]] = true
  return map
}

function matchTagList(paperTags, selectedArr, selectedSet, mode) {
  if (!selectedSet) return true
  if (paperTags.length === 0) return false
  if (mode === 'and') {
    for (let i = 0; i < selectedArr.length; i++) {
      if (paperTags.indexOf(selectedArr[i]) === -1) return false
    }
    return true
  }
  for (let j = 0; j < paperTags.length; j++) {
    if (selectedSet[paperTags[j]]) return true
  }
  return false
}

/**
 * Single-pass filter + exact disjunctive facet accumulation.
 */
function inRecordScope(paper, scope) {
  if (scope === 'published') return !paper.isAgenda
  if (scope === 'agenda') return paper.isAgenda
  return true
}

export function runQueryAndFacets(allRows, filters, db, userStore, parsedQuery) {
  const pq = parsedQuery || parseQuery(filters.query, filters.isRegex, filters.scope)
  const scope = filters.scope || 'all'
  const tab = filters.tab || 'explore'
  const yMin = filters.yearRange ? filters.yearRange[0] : 2000
  const yMax = filters.yearRange ? filters.yearRange[1] : 2026
  const yearFiltered = yMin > 2000 || yMax < 2026

  const venueSet = buildSet(filters.venues)
  const docTypeSet = buildSet(filters.docTypes)
  const volTypeSet = buildSet(filters.volTypes)
  const topicSet = buildSet(filters.topics)
  const subtagSet = buildSet(filters.subtags)
  const procSet = buildSet(filters.procs)
  const affSet = buildSet(filters.normAffs)
  const authorTarget = filters.author || null
  const hideNonTech = Boolean(filters.hideNonTech)
  const tutOnly = Boolean(filters.tutorialOnly) || tab === 'tutorials'
  const eaOnly = Boolean(filters.eaOnly)
  const savedTab = tab === 'saved'
  const savedFilter = filters.savedFilter || 'all'
  const paperSet = filters.papers?.length ? new Set(filters.papers.map(id => id.toLowerCase())) : null
  const subtagMode = filters.subtagMode || 'or'
  const procMode = filters.procMode || 'or'

  const venues = db.venues || []
  const nVenues = venues.length
  const venueCountsArr = new Int32Array(nVenues)
  const matchedVenueCountsArr = new Int32Array(nVenues)
  const topicCounts = new Int32Array(db.topics.length)
  const docTypeCounts = new Int32Array(db.docTypes.length)
  const subtagCounts = new Int32Array(db.subtags.length)
  const procCounts = new Int32Array(db.procs.length)
  const normAffCounts = new Int32Array(db.normAffs.length)
  const volTypeCounts = Object.create(null)
  let nonTechCount = 0
  let agendaCount = 0
  let tutorialCount = 0
  let eaCount = 0

  const brushByVenueYearArr = new Array(nVenues)
  for (let v = 0; v < nVenues; v++) brushByVenueYearArr[v] = new Int32Array(27)

  const matched = []
  const F_VENUE = 1
  const F_YEAR = 2
  const F_NONTECH = 4
  const F_TUT = 8
  const F_EA = 16
  const F_DOCTYPE = 32
  const F_TOPIC = 64
  const F_SUBTAG = 128
  const F_PROC = 256
  const F_AFF = 512
  const F_VOLTYPE = 1024

  for (let i = 0; i < allRows.length; i++) {
    const p = allRows[i]
    if (!inRecordScope(p, filters.recordScope)) continue
    if (paperSet && !paperSet.has(p._doi)) continue
    if (savedTab && filters.folder && userStore.folders?.[p.doi] !== filters.folder) continue
    if (savedTab && !matchSavedFilter(p, savedFilter, userStore)) continue
    if (tab === 'tutorials' && p.sectionId !== 1) continue
    if (authorTarget && p.authorList.indexOf(authorTarget) === -1) continue
    if (!matchPaperQuery(p, pq, scope, savedTab && userStore.notes?.[p.doi])) continue

    let fail = 0
    if (venueSet && !venueSet[p.venue]) fail |= F_VENUE
    if (yearFiltered && (p.year < yMin || p.year > yMax)) fail |= F_YEAR
    if (hideNonTech && !p.is_tech && !p.isAgenda) fail |= F_NONTECH
    if (tutOnly && p.sectionId !== 1) fail |= F_TUT
    if (eaOnly && !p.is_ea) fail |= F_EA
    if (docTypeSet && !docTypeSet[p.doc_type]) fail |= F_DOCTYPE
    if (volTypeSet && tutOnly && !volTypeSet[p.vol_type]) fail |= F_VOLTYPE
    if (topicSet && !topicSet[p.topic]) fail |= F_TOPIC
    if (subtagSet && !matchTagList(p.subtags, filters.subtags, subtagSet, subtagMode)) fail |= F_SUBTAG
    if (procSet && !matchTagList(p.process, filters.procs, procSet, procMode)) fail |= F_PROC
    if (affSet && !affSet[p.norm_aff]) fail |= F_AFF

    const vid = p.venueId
    if (fail === 0) {
      matched.push(p)
      if (p.isAgenda) agendaCount++
      matchedVenueCountsArr[vid]++
    }
    if ((fail & ~F_VENUE) === 0) venueCountsArr[vid]++
    if ((fail & ~F_YEAR) === 0 && !(tab === 'insights' && p.isAgenda)) brushByVenueYearArr[vid][p.yearIdx]++
    if ((fail & ~F_TOPIC) === 0) topicCounts[p.topicId]++
    if ((fail & ~(F_DOCTYPE | F_NONTECH)) === 0) {
      docTypeCounts[p.docTypeId]++
      if (!p.is_tech && !p.isAgenda) nonTechCount++
    }
    if ((fail & ~(F_TUT | F_VOLTYPE | F_EA | F_DOCTYPE)) === 0 && p.sectionId === 1) tutorialCount++
    if ((fail & ~(F_TUT | F_VOLTYPE | F_EA | F_DOCTYPE)) === 0 && p.is_ea) eaCount++
    if (tutOnly && (fail & ~F_VOLTYPE) === 0 && p.vol_type) {
      volTypeCounts[p.vol_type] = (volTypeCounts[p.vol_type] || 0) + 1
    }
    if (subtagMode === 'or' ? (fail & ~F_SUBTAG) === 0 : fail === 0) {
      for (let s = 0; s < p.subtagIds.length; s++) subtagCounts[p.subtagIds[s]]++
    }
    if (procMode === 'or' ? (fail & ~F_PROC) === 0 : fail === 0) {
      for (let pr = 0; pr < p.procIds.length; pr++) procCounts[p.procIds[pr]]++
    }
    if ((fail & ~F_AFF) === 0) normAffCounts[p.normAffId]++
  }

  const venueCounts = Object.create(null)
  const matchedVenueCounts = Object.create(null)
  const brushByVenueYear = Object.create(null)
  for (let v = 0; v < nVenues; v++) {
    const code = venues[v]
    venueCounts[code] = venueCountsArr[v]
    matchedVenueCounts[code] = matchedVenueCountsArr[v]
    brushByVenueYear[code] = Array.from(brushByVenueYearArr[v])
  }

  return {
    parsedQuery: pq,
    rows: matched,
    facets: {
      venueCounts,
      matchedVenueCounts,
      topicCounts,
      docTypeCounts,
      subtagCounts,
      procCounts,
      normAffCounts,
      volTypeCounts,
      nonTechCount,
      agendaCount,
      tutorialCount,
      eaCount,
      brushByVenueYear,
    },
  }
}

export function sortPapers(rows, sortBy, sortDir, parsedQuery = null, scope = 'all') {
  if (sortBy === 'relevance') {
    if (!parsedQuery || parsedQuery.empty || !parsedQuery.valid) return rows
    const scored = new Array(rows.length)
    for (let i = 0; i < rows.length; i++) {
      scored[i] = { p: rows[i], s: scorePaperRelevance(rows[i], parsedQuery, scope) }
    }
    scored.sort((a, b) => b.s - a.s || b.p.year - a.p.year || a.p.venueId - b.p.venueId || a.p.id - b.p.id)
    return scored.map((x) => x.p)
  }
  if (sortBy === 'year' && sortDir === 'desc') return rows
  const dir = sortDir === 'asc' ? 1 : -1
  const copy = rows.slice()
  copy.sort((a, b) => {
    let cmp = 0
    if (sortBy === 'year') cmp = a.year - b.year
    else if (sortBy === 'venue') cmp = a.venue.localeCompare(b.venue, 'en')
    else if (sortBy === 'title') {
      const ta = a._titleSort || a._title
      const tb = b._titleSort || b._title
      cmp = ta < tb ? -1 : ta > tb ? 1 : 0
    }
    else if (sortBy === 'authors') {
      const aa = a._authors || '\uffff'
      const ba = b._authors || '\uffff'
      cmp = aa < ba ? -1 : aa > ba ? 1 : 0
    } else if (sortBy === 'aff') {
      const fa = a._normAff || '\uffff'
      const fb = b._normAff || '\uffff'
      cmp = fa < fb ? -1 : fa > fb ? 1 : 0
    } else if (sortBy === 'topic') cmp = a.topicId - b.topicId
    else if (sortBy === 'pages') cmp = a.pageCount - b.pageCount
    if (cmp !== 0) return cmp * dir
    return a.venueId - b.venueId || a.id - b.id
  })
  return copy
}

function countMatchesFast(allRows, filters, userStore, parsedQuery) {
  const pq = parsedQuery || parseQuery(filters.query, filters.isRegex, filters.scope)
  const scope = filters.scope || 'all'
  const tab = filters.tab || 'explore'
  const yMin = filters.yearRange ? filters.yearRange[0] : 2000
  const yMax = filters.yearRange ? filters.yearRange[1] : 2026
  const yearFiltered = yMin > 2000 || yMax < 2026
  const venueSet = buildSet(filters.venues)
  const docTypeSet = buildSet(filters.docTypes)
  const volTypeSet = buildSet(filters.volTypes)
  const topicSet = buildSet(filters.topics)
  const subtagSet = buildSet(filters.subtags)
  const procSet = buildSet(filters.procs)
  const affSet = buildSet(filters.normAffs)
  const authorTarget = filters.author || null
  const hideNonTech = Boolean(filters.hideNonTech)
  const tutOnly = Boolean(filters.tutorialOnly)
  const eaOnly = Boolean(filters.eaOnly)
  const savedTab = tab === 'saved'
  const savedFilter = filters.savedFilter || 'all'
  const paperSet = filters.papers?.length ? new Set(filters.papers.map(id => id.toLowerCase())) : null
  const subtagMode = filters.subtagMode || 'or'
  const procMode = filters.procMode || 'or'

  let n = 0
  for (let i = 0; i < allRows.length; i++) {
    const p = allRows[i]
    if (paperSet && !paperSet.has(p._doi)) continue
    if (savedTab && filters.folder && userStore.folders?.[p.doi] !== filters.folder) continue
    if (savedTab && !matchSavedFilter(p, savedFilter, userStore)) continue
    if (!inRecordScope(p, filters.recordScope)) continue
    if (hideNonTech && !p.is_tech && !p.isAgenda) continue
    if (tutOnly && p.sectionId !== 1) continue
    if (eaOnly && !p.is_ea) continue
    if (venueSet && !venueSet[p.venue]) continue
    if (yearFiltered && (p.year < yMin || p.year > yMax)) continue
    if (authorTarget && p.authorList.indexOf(authorTarget) === -1) continue
    if (docTypeSet && !docTypeSet[p.doc_type]) continue
    if (volTypeSet && tutOnly && !volTypeSet[p.vol_type]) continue
    if (topicSet && !topicSet[p.topic]) continue
    if (affSet && !affSet[p.norm_aff]) continue
    if (subtagSet && !matchTagList(p.subtags, filters.subtags, subtagSet, subtagMode)) continue
    if (procSet && !matchTagList(p.process, filters.procs, procSet, procMode)) continue
    if (!matchPaperQuery(p, pq, scope, savedTab && userStore.notes?.[p.doi])) continue
    n++
  }
  return n
}

function stripInlineFieldPrefix(query, re) {
  return String(query || '')
    .replace(re, ' ')
    .replace(/\(\s*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Compute only actionable 1-click zero-result relaxations that genuinely recover > 0 papers.
 */
export function computeZeroResultRecoveries(allRows, filters, userStore, parsedQuery) {
  const candidates = []
  const tryCand = (id, label, patch, customPq) => {
    const nextF = { ...filters, ...patch }
    const pq = customPq !== undefined
      ? customPq
      : patch.query !== undefined || patch.scope !== undefined
      ? parseQuery(nextF.query, nextF.isRegex, nextF.scope)
      : parsedQuery
    const count = countMatchesFast(allRows, nextF, userStore, pq)
    if (count > 0) candidates.push({ id, label, count, patch })
  }

  for (const item of parsedQuery?.recognized || []) {
    if (item.without) tryCand('relax-' + item.start, '去掉「' + item.label + '」', { query: item.without })
  }
  if (filters.tab === 'saved' && filters.folder) {
    tryCand('clear-folder', '查看所有文件夹', { folder: '' })
  }
  if (filters.papers?.length) {
    tryCand('clear-list', '在全部题录中查找', { papers: [] })
  }
  if (filters.recordScope && filters.recordScope !== 'all') {
    tryCand('all-records', '同时检索出版题录和会议议程', { recordScope: 'all' })
  }
  if (filters.hideNonTech) {
    tryCand('show-nontech', '显示非技术与重复项', { hideNonTech: false })
  }
  if (filters.yearRange[0] > 2000 || filters.yearRange[1] < 2026) {
    tryCand('all-years', '放宽年份至 2000–2026', { yearRange: [2000, 2026] })
  }
  if (filters.venues.length > 0) {
    tryCand('all-venues', '切换为全部刊物', { venues: [] })
  }
  if (filters.tutorialOnly) {
    tryCand('clear-tut', '取消「会议短课」限制', { tutorialOnly: false, volTypes: [] })
  }
  if (filters.eaOnly) {
    tryCand('clear-ea', '取消「Early Access」限制', { eaOnly: false })
  }
  if (filters.volTypes.length > 0 && filters.tutorialOnly) {
    tryCand('all-voltypes', '显示全部短课子类型', { volTypes: [] })
  }
  if (filters.query.trim() && filters.scope !== 'all') {
    tryCand('scope-all', '搜索范围改为全部字段', { scope: 'all' })
  }
  if (filters.subtags.length >= 2 && filters.subtagMode === 'and') {
    tryCand('subtag-or', '细分方向改为「任一」匹配', { subtagMode: 'or' })
  }
  if (filters.procs.length >= 2 && filters.procMode === 'and') {
    tryCand('proc-or', '工艺节点改为「任一」匹配', { procMode: 'or' })
  }
  if (filters.docTypes.length > 0) {
    tryCand('clear-doctypes', '清除文献类型限制', { docTypes: [] })
  }
  if (filters.topics.length > 0) {
    tryCand('clear-topics', '清除主题分类限制', { topics: [] })
  }
  if (filters.subtags.length > 0) {
    tryCand('clear-subtags', '清除细分方向限制', { subtags: [] })
  }
  if (filters.procs.length > 0) {
    tryCand('clear-procs', '清除工艺节点限制', { procs: [] })
  }
  if (filters.normAffs.length > 0) {
    tryCand('clear-affs', '清除单位筛选', { normAffs: [] })
  }
  if (filters.author) {
    tryCand('clear-author', '清除作者筛选', { author: null })
  }
  if (!filters.isRegex && filters.query.trim()) {
    const q = filters.query.trim()
    if (/(?:^|\s)-?(?:venue|v):[^\s()]+/i.test(q)) {
      const stripped = stripInlineFieldPrefix(q, /(?:^|\s)-?(?:venue|v):(?:"[^"]*"|“[^”]*”|[^\s()]+)/gi)
      if (stripped && stripped !== q) {
        tryCand('strip-q-venue', '移除搜索词中的刊物限制', { query: stripped })
      }
    }
    if (/(?:^|\s)-?(?:year|y):[^\s()]+/i.test(q)) {
      const stripped = stripInlineFieldPrefix(q, /(?:^|\s)-?(?:year|y):[^\s()]+/gi)
      if (stripped && stripped !== q) {
        tryCand('strip-q-year', '移除搜索词中的年份限制', { query: stripped })
      }
    }
    if (/(?:^|\s)-?(?:proc|process|node):[^\s()]+/i.test(q)) {
      const stripped = stripInlineFieldPrefix(q, /(?:^|\s)-?(?:proc|process|node):(?:"[^"]*"|“[^”]*”|[^\s()]+)/gi)
      if (stripped && stripped !== q) {
        tryCand('strip-q-proc', '移除搜索词中的工艺限制', { query: stripped })
      }
    }
    if (/(?:^|\s)-?(?:aff|org|inst):[^\s()]+/i.test(q)) {
      const stripped = stripInlineFieldPrefix(q, /(?:^|\s)-?(?:aff|org|inst):(?:"[^"]*"|“[^”]*”|[^\s()]+)/gi)
      if (stripped && stripped !== q) {
        tryCand('strip-q-aff', '移除搜索词中的单位限制', { query: stripped })
      }
    }
  }
  if (filters.tab === 'saved' && filters.savedFilter !== 'all') {
    tryCand('saved-all', '查看全部收藏条目', { savedFilter: 'all' })
  }
  if (filters.query.trim()) {
    tryCand('clear-query', '清空搜索词', { query: '' })
  }

  return candidates.slice(0, 6)
}

export function computeAnalytics(rows, db, { includeAgenda = false, summaryOnly = false } = {}) {
  let excludedAgenda = 0
  const years = Array.from({ length: 27 }, (_, i) => 2000 + i)
  const venues = db.venues || []
  const nVenues = venues.length
  const byVenueArr = new Int32Array(nVenues)
  const byVenueYearArr = new Array(nVenues)
  for (let v = 0; v < nVenues; v++) byVenueYearArr[v] = new Int32Array(27)
  const totalByYear = new Array(27).fill(0)
  let recent3Count = 0
  let tutorialCount = 0
  let eaCount = 0

  const nTopics = db.topics.length
  const topicVenueFlat = new Int32Array(nTopics * nVenues)
  const topicBuckets = db.topics.map((tName, ti) => ({
    id: ti,
    name: tName,
    short: (TOPIC_META[tName] && TOPIC_META[tName].short) || tName,
    total: 0,
    byVenue: {},
    byYear: new Array(27).fill(0),
  }))

  const nAffs = db.normAffs.length
  const affTot = new Int32Array(nAffs)
  const affVenueFlat = new Int32Array(nAffs * nVenues)

  const nSub = db.subtags.length
  const subTot = new Int32Array(nSub)
  const subVenueFlat = new Int32Array(nSub * nVenues)

  const nProc = db.procs.length
  const prTot = new Int32Array(nProc)
  const prVenueFlat = new Int32Array(nProc * nVenues)

  const authorMap = new Map()

  for (let i = 0; i < rows.length; i++) {
    const p = rows[i]
    if (p.isAgenda && !includeAgenda) {
      excludedAgenda++
      continue
    }
    const vId = p.venueId
    const yIdx = p.yearIdx
    totalByYear[yIdx]++
    if (p.year >= 2024) recent3Count++
    if (p.sectionId === 1) tutorialCount++
    if (p.is_ea) eaCount++

    byVenueArr[vId]++
    byVenueYearArr[vId][yIdx]++

    const tb = topicBuckets[p.topicId]
    tb.total++
    tb.byYear[yIdx]++
    topicVenueFlat[p.topicId * nVenues + vId]++

    const naId = p.normAffId
    affTot[naId]++
    affVenueFlat[naId * nVenues + vId]++

    for (let s = 0; s < p.subtagIds.length; s++) {
      const sid = p.subtagIds[s]
      subTot[sid]++
      subVenueFlat[sid * nVenues + vId]++
    }

    for (let pr = 0; pr < p.procIds.length; pr++) {
      const pid = p.procIds[pr]
      prTot[pid]++
      prVenueFlat[pid * nVenues + vId]++
    }

    if (!summaryOnly && p.is_tech) {
      // One paper per displayed name, even when initials coincide within the byline.
      for (const name of new Set(p.authorList)) {
        if (EXCLUDED_AUTHORS[name]) continue
        let rec = authorMap.get(name)
        if (!rec) {
          rec = new Int32Array(nVenues + 1)
          authorMap.set(name, rec)
        }
        rec[0]++
        rec[vId + 1]++
      }
    }
  }

  const sliceVenueObj = (flat, rowIdx) => {
    const obj = {}
    const base = rowIdx * nVenues
    for (let v = 0; v < nVenues; v++) {
      const val = flat[base + v]
      if (val > 0) obj[venues[v]] = val
    }
    return obj
  }

  for (let ti = 0; ti < nTopics; ti++) {
    topicBuckets[ti].byVenue = sliceVenueObj(topicVenueFlat, ti)
  }

  const affItems = []
  for (let a = 0; a < nAffs; a++) {
    const tot = affTot[a]
    if (tot === 0) continue
    const aname = db.normAffs[a]
    if (EXCLUDED_NORMAFFS[aname]) continue
    affItems.push({ name: aname, total: tot, _idx: a })
  }
  affItems.sort((x, y) => y.total - x.total || (x.name < y.name ? -1 : 1))
  const topNormAffs = affItems.slice(0, 40).map((it) => ({
    name: it.name,
    total: it.total,
    byVenue: sliceVenueObj(affVenueFlat, it._idx),
  }))

  const authorRaw = []
  authorMap.forEach((rec, name) => {
    authorRaw.push({ name, total: rec[0], rec })
  })
  authorRaw.sort((x, y) => y.total - x.total || (x.name < y.name ? -1 : 1))
  const topAuthors = authorRaw.slice(0, 40).map((it) => {
    const byV = {}
    for (let v = 0; v < nVenues; v++) {
      if (it.rec[v + 1] > 0) byV[venues[v]] = it.rec[v + 1]
    }
    return { name: it.name, total: it.total, byVenue: byV }
  })

  const topSubtags = []
  for (let sb = 0; sb < nSub; sb++) {
    if (subTot[sb] > 0) {
      topSubtags.push({ name: db.subtags[sb], total: subTot[sb], byVenue: sliceVenueObj(subVenueFlat, sb) })
    }
  }
  topSubtags.sort((x, y) => y.total - x.total || (x.name < y.name ? -1 : 1))

  const topProcs = []
  for (let pb = 0; pb < nProc; pb++) {
    if (prTot[pb] > 0) {
      topProcs.push({ name: db.procs[pb], total: prTot[pb], byVenue: sliceVenueObj(prVenueFlat, pb) })
    }
  }
  topProcs.sort((x, y) => y.total - x.total || (x.name < y.name ? -1 : 1))

  const orderIdx = Object.fromEntries(TOPIC_DISPLAY_ORDER.map((n, i) => [n, i]))
  const topicsSorted = topicBuckets.slice().sort(
    (x, y) => y.total - x.total || (orderIdx[x.name] ?? 99) - (orderIdx[y.name] ?? 99)
  )

  const byVenue = {}
  const byVenueYear = {}
  for (let v = 0; v < nVenues; v++) {
    const code = venues[v]
    byVenue[code] = byVenueArr[v]
    byVenueYear[code] = Array.from(byVenueYearArr[v])
  }

  return {
    total: rows.length - excludedAgenda,
    excludedAgenda,
    years,
    byVenue,
    byVenueYear,
    totalByYear,
    recent3Count,
    tutorialCount,
    eaCount,
    topics: topicsSorted,
    topNormAffs,
    topAuthors,
    topSubtags,
    topProcs,
  }
}

/* ---------- Exports: CSV / BibTeX / IEEE / JSON ---------- */

export function csvCell(value) {
  if (value === null || value === undefined) return ''
  let s = String(value)
  // Neutralize CSV formula injection (=, +, -, @, tab, CR)
  if (/^[\t\r ]*[=+\-@]/.test(s) || s.charCodeAt(0) === 9 || s.charCodeAt(0) === 13) {
    s = "'" + s
  }
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`
  return s
}

export function toCSV(papers, { personal: userStore } = {}) {
  const headers = [
    '刊物', '年份', '分区', '卷/类型', '文献类型', 'Early Access',
    '页码', '论文标题', '作者', '规范机构', '原始第一作者机构',
    '主题分类', 'IC细分标签', '工艺节点', 'DOI', '题录链接',
    ...(userStore ? ['阅读状态', '收藏', '个人笔记'] : []), 'IEEE 文档号', '题录标识',
    'IEEE 链接', '卷号', '期次', '出版物编号', '期编号', 'IEEE 日期原文',
    '议程编号', '候选第一作者单位（待核）', '候选依据', '候选来源',
  ]
  const lines = [headers.map(csvCell).join(',')]
  for (let i = 0; i < papers.length; i++) {
    const p = papers[i]
    const doi = p.doi
    const st = (userStore && userStore.status && userStore.status[doi]) || 'unread'
    const starred = Boolean(userStore && userStore.bookmarks && userStore.bookmarks[doi])
    const note = (userStore && userStore.notes && userStore.notes[doi]) || ''
    lines.push([
      p.venue,
      p.year,
      p.isAgenda ? '会议议程' : p.section === 'tutorial' ? 'Tutorial' : '年度主卷',
      p.vol_type || '',
      p.doc_type,
      p.is_ea ? 'Yes' : 'No',
      p.pages,
      p.title,
      p.authors,
      p.norm_aff,
      p.aff_display || decodeEntities(p.aff),
      p.topic,
      (p.subtags || []).join('; '),
      (p.process || []).join('; '),
      p.hasDoi ? doi : '',
      p.doiUrl || `https://doi.org/${doi}`,
      ...(userStore ? [STATUS_LABELS[st] || '未读', starred ? 'Yes' : 'No', note] : []),
      p.arnumber,
      doi,
      p.ieeeUrl,
      p.volume,
      p.issue,
      p.publication_number,
      p.is_number,
      p.publication_date,
      p.agendaSlot,
      p.candidateAff?.name || '',
      p.candidateAff?.basis || '',
      p.candidateAff?.url || '',
    ].map(csvCell).join(','))
  }
  return '\uFEFF' + lines.join('\r\n')
}

const BIB_ESC_MAP = {
  '\\': '\\textbackslash{}',
  '{': '\\{',
  '}': '\\}',
  '&': '\\&',
  '%': '\\%',
  '$': '\\$',
  '#': '\\#',
  '_': '\\_',
  '^': '\\textasciicircum{}',
  '~': '\\textasciitilde{}',
}

/**
 * Single-pass BibTeX escaper — guaranteed 0 double-escaped `\textbackslash\{\}`.
 */
export function escapeBibTeX(value) {
  const s = decodeEntities(value === null || value === undefined ? '' : String(value))
  return s.replace(/[\\{}&%$#_^~]/g, (ch) => BIB_ESC_MAP[ch])
}

function escapeBibTitle(title) {
  if (!title.includes('$') || title.split('$').length % 2 === 0) return escapeBibTeX(title)
  return title.split(/(\$[^$]+\$)/g).map((part, i) =>
    i % 2 && isTitleMath(part.slice(1, -1)) ? part : escapeBibTeX(part)
  ).join('')
}

export function makeBibKey(paper, usedKeys) {
  const first = (paper.authorList && paper.authorList[0]) || ''
  const parts = first.trim().split(/[\s,]+/).filter(Boolean)
  let last = parts.length > 0 ? parts[parts.length - 1] : 'ieee'
  last = last.toLowerCase().replace(/[^a-z0-9]/g, '') || 'ieee'
  let suffix = ''
  if (paper.doi) {
    const idx = paper.doi.lastIndexOf('.')
    suffix = (idx >= 0 ? paper.doi.slice(idx + 1) : paper.doi).replace(/[^a-zA-Z0-9]/g, '').slice(-8)
  }
  const base = `${last}${paper.year}${(paper.venue || '').toLowerCase()}${suffix ? '_' + suffix : ''}`
  if (!usedKeys) return base
  let key = base
  let n = 2
  while (usedKeys[key]) { key = `${base}_${n}`; n++ }
  usedKeys[key] = true
  return key
}

function cleanBibPages(pg) {
  if (!pg) return ''
  const s = String(pg).trim().replace(/^Early Access \((.+)\)$/i, '$1').replace(/\s+vol\.\s*\d+$/i, '')
  return /^\d+ pp\./i.test(s) ? s : s.replace(/[-–—]/g, '--')
}

function getBibVenueInfo(venue, year) {
  const y = Number(year) || 2026
  switch (venue) {
    case 'JSSC':
      return { isJournal: true, bib: 'IEEE Journal of Solid-State Circuits', ieee: 'IEEE J. Solid-State Circuits,' }
    case 'OJ-SSCS':
      return { isJournal: true, bib: 'IEEE Open Journal of the Solid-State Circuits Society', ieee: 'IEEE Open J. Solid-State Circuits Soc.,' }
    case 'TCAS-I':
      return y <= 2003
        ? { isJournal: true, bib: 'IEEE Transactions on Circuits and Systems I: Fundamental Theory and Applications', ieee: 'IEEE Trans. Circuits Syst. I, Fundam. Theory Appl.,' }
        : { isJournal: true, bib: 'IEEE Transactions on Circuits and Systems I: Regular Papers', ieee: 'IEEE Trans. Circuits Syst. I, Reg. Papers,' }
    case 'TCAS-II':
      return y <= 2003
        ? { isJournal: true, bib: 'IEEE Transactions on Circuits and Systems II: Analog and Digital Signal Processing', ieee: 'IEEE Trans. Circuits Syst. II, Analog Digit. Signal Process.,' }
        : { isJournal: true, bib: 'IEEE Transactions on Circuits and Systems II: Express Briefs', ieee: 'IEEE Trans. Circuits Syst. II, Exp. Briefs,' }
    case 'TMTT':
      return { isJournal: true, bib: 'IEEE Transactions on Microwave Theory and Techniques', ieee: 'IEEE Trans. Microw. Theory Techn.,' }
    case 'MWCL':
      if (y === 2000) return { isJournal: true, bib: 'IEEE Microwave and Guided Wave Letters', ieee: 'IEEE Microw. Guided Wave Lett.,' }
      return y <= 2022
        ? { isJournal: true, bib: 'IEEE Microwave and Wireless Components Letters', ieee: 'IEEE Microw. Wireless Compon. Lett.,' }
        : { isJournal: true, bib: 'IEEE Microwave and Wireless Technology Letters', ieee: 'IEEE Microw. Wireless Technol. Lett.,' }
    case 'JMW':
      return { isJournal: true, bib: 'IEEE Journal of Microwaves', ieee: 'IEEE J. Microw.,' }
    case 'ISSCC':
      return { isJournal: false, bib: 'IEEE International Solid-State Circuits Conference (ISSCC)', ieee: 'in IEEE Int. Solid-State Circuits Conf. (ISSCC) Dig. Tech. Papers,' }
    case 'CICC':
      return { isJournal: false, bib: 'IEEE Custom Integrated Circuits Conference (CICC)', ieee: 'in Proc. IEEE Custom Integr. Circuits Conf. (CICC),' }
    case 'VLSI':
      return { isJournal: false, bib: 'IEEE Symposium on VLSI Technology and Circuits', ieee: 'in Proc. IEEE Symp. VLSI Technol. Circuits,' }
    case 'VLSI-C':
      return { isJournal: false, bib: 'Symposium on VLSI Circuits', ieee: 'in Symp. VLSI Circuits Dig. Tech. Papers,' }
    case 'VLSI-T':
      return { isJournal: false, bib: 'Symposium on VLSI Technology', ieee: 'in Symp. VLSI Technol. Dig. Tech. Papers,' }
    case 'RFIC':
      return { isJournal: false, bib: 'IEEE Radio Frequency Integrated Circuits Symposium (RFIC)', ieee: 'in Proc. IEEE Radio Freq. Integr. Circuits Symp. (RFIC),' }
    case 'ESSERC':
      return y <= 2023
        ? { isJournal: false, bib: 'IEEE European Solid-State Circuits Conference (ESSCIRC)', ieee: 'in Proc. IEEE Eur. Solid-State Circuits Conf. (ESSCIRC),' }
        : { isJournal: false, bib: 'IEEE European Solid-State Electronics Research Conference (ESSERC)', ieee: 'in Proc. IEEE Eur. Solid-State Electron. Res. Conf. (ESSERC),' }
    case 'A-SSCC':
      return { isJournal: false, bib: 'IEEE Asian Solid-State Circuits Conference (A-SSCC)', ieee: 'in Proc. IEEE Asian Solid-State Circuits Conf. (A-SSCC),' }
    default:
      return { isJournal: JOURNAL_VENUES.has(venue), bib: formatVenueAbbr(venue, y), ieee: `in ${formatVenueAbbr(venue, y)},` }
  }
}

export function paperToBibTeX(paper, usedKeys) {
  const info = getBibVenueInfo(paper.venue, paper.year)
  const entryType = paper.isAgenda ? 'misc' : info.isJournal ? 'article' : 'inproceedings'
  const key = makeBibKey(paper, usedKeys)
  const authorStr = paper.authorList.length
    ? paper.authorList.map(escapeBibTeX).join(' and ')
    : ''
  const fields = []
  if (authorStr) fields.push(`  author    = {${authorStr}}`)
  fields.push(`  title     = {{${escapeBibTitle(paper.title)}}}`)
  if (paper.isAgenda) {
    fields.push(`  howpublished = {${escapeBibTeX(paper.venue + ' conference program, ' + paper.agendaSlot)}}`)
  } else if (info.isJournal) {
    fields.push(`  journal   = {${escapeBibTeX(info.bib)}}`)
  } else {
    fields.push(`  booktitle = {${escapeBibTeX(info.bib)}}`)
  }
  fields.push(`  year      = {${paper.year}}`)
  if (paper.volume) fields.push(`  volume    = {${paper.volume}}`)
  if (paper.issue) fields.push(`  number    = {${paper.issue}}`)
  const bp = paper.is_ea ? '' : cleanBibPages(paper.pages)
  if (bp) fields.push(`  pages     = {${escapeBibTeX(bp)}}`)
  if (paper.hasDoi) fields.push(`  doi       = {${paper.doi}}`)
  fields.push(`  url       = {${paper.ieeeUrl || paper.doiUrl}}`)
  const notes = []
  if (paper.isAgenda) notes.push(paper.doc_type)
  if (paper.section === 'tutorial') notes.push(paper.vol_type || 'Tutorial / Short Course')
  if (paper.is_ea) notes.push('Early Access')
  if (notes.length) fields.push(`  note      = {${escapeBibTeX(notes.join('; '))}}`)
  const kw = [...(paper.subtags || []), ...(paper.process || [])]
  if (kw.length) fields.push(`  keywords  = {${kw.map(escapeBibTeX).join(', ')}}`)
  return `@${entryType}{${key},\n${fields.join(',\n')}\n}`
}

export function toBibTeX(papers) {
  const used = Object.create(null)
  const blocks = papers.map((p) => paperToBibTeX(p, used))
  return blocks.join('\n\n') + (blocks.length ? '\n' : '')
}

function formatIEEEAuthors(list) {
  if (!list || list.length === 0) return ''
  if (list.length === 1) return list[0]
  if (list.length === 2) return `${list[0]} and ${list[1]}`
  if (list.length <= 6) return `${list.slice(0, -1).join(', ')}, and ${list[list.length - 1]}`
  return `${list[0]} et al.`
}

export function toIEEECitation(paper) {
  const parts = []
  const au = formatIEEEAuthors(paper.authorList)
  if (au) parts.push(`${au},`)
  parts.push(`"${formatCitationTitle(paper.title)},"`)
  if (paper.isAgenda) {
    parts.push(`${paper.venue} ${paper.year}, conference program, ${paper.agendaSlot} (${paper.doc_type}). [Online]. Available: ${paper.doiUrl}`)
    return parts.join(' ')
  }
  const info = getBibVenueInfo(paper.venue, paper.year)
  parts.push(info.ieee)
  if (paper.is_ea) parts.push('Early Access,')
  if (!info.isJournal) parts.push(`${paper.year},`)
  if (paper.volume) parts.push(`vol. ${paper.volume},`)
  if (paper.issue) parts.push(`no. ${paper.issue},`)
  if (paper.pages && !paper.is_ea) {
    const pages = paper.pages.replace(/\s+vol\.\s*\d+$/i, '')
    parts.push(`${formatPageRange(pages)},`)
  }
  if (info.isJournal) parts.push(`${paper.publication_date || paper.year},`)
  if (paper.isIeeeDocId) parts.push(`IEEE Xplore Doc. ${paper.arnumber}. [Online]. Available: ${paper.ieeeUrl}`)
  else if (!paper.hasDoi) parts.push(`[Online]. Available: ${paper.doiUrl}`)
  else parts.push(`doi: ${paper.doi}.`)
  return parts.join(' ').replace(/,\s*\./g, '.').replace(/\s+/g, ' ').trim()
}

export function toJSON(papers, { personal: userStore } = {}) {
  const items = papers.map((p) => {
    const entry = {
      venue: p.venue,
      year: p.year,
      section: p.section,
      vol_type: p.vol_type,
      doc_type: p.doc_type,
      is_ea: p.is_ea,
      pages: p.pages,
      title: p.title,
      authors: p.authorList,
      norm_aff: p.norm_aff,
      aff: p.aff_display || decodeEntities(p.aff),
      topic: p.topic,
      subtags: p.subtags,
      process: p.process,
      recordId: p.doi,
      doi: p.hasDoi ? p.doi : null,
      ieeeArticleNumber: p.arnumber,
      ieeeUrl: p.ieeeUrl,
      volume: p.volume,
      issue: p.issue,
      publicationNumber: p.publication_number,
      isNumber: p.is_number,
      publicationDate: p.publication_date,
      doiUrl: p.doiUrl,
      ...(p.isAgenda && { agendaSlot: p.agendaSlot, agendaUrl: p.doiUrl }),
      ...(p.candidateAff && { candidateAffiliation: { ...p.candidateAff, confirmed: false } }),
    }
    if (userStore) {
      const bm = Boolean(userStore.bookmarks && userStore.bookmarks[p.doi])
      const st = (userStore.status && userStore.status[p.doi]) || 'unread'
      const note = (userStore.notes && userStore.notes[p.doi]) || ''
      if (bm || st !== 'unread' || note) entry.user = { bookmarked: bm, status: st, note }
    }
    return entry
  })
  return JSON.stringify({
    schemaVersion: '2.2',
    exportedAt: new Date().toISOString(),
    count: items.length,
    papers: items,
  }, null, 2)
}

/* ---------- DOI-keyed User Store (localStorage + JSON Backup/Restore) ---------- */

export function createEmptyUserStore() {
  return {
    version: 1,
    density: 'comfort',
    stripExpanded: true,
    bookmarks: {},
    status: {},
    notes: {},
    noteCopies: {},
    folders: {},
    metrics: {},
    searches: [],
  }
}

function localFields(obj) {
  const folders = {}
  const metrics = {}
  for (const [key, value] of Object.entries(obj.folders || {})) {
    if (typeof value === 'string' && value.trim()) folders[key] = value.trim()
  }
  for (const [key, values] of Object.entries(obj.metrics || {})) {
    if (!values || typeof values !== 'object') continue
    const valid = Object.entries(values).filter(([, v]) => typeof v === 'string' && v.trim())
    if (valid.length) metrics[key] = Object.fromEntries(valid)
  }
  const searches = Array.isArray(obj.searches)
    ? obj.searches.filter(s => typeof s?.hash === 'string' && s.hash.startsWith('#') && typeof s.name === 'string')
    : []
  const noteCopies = {}
  for (const [id, list] of Object.entries(obj.noteCopies || {})) {
    if (Array.isArray(list)) {
      const copies = list.filter(text => typeof text === 'string' && text.trim())
      if (copies.length) noteCopies[id] = copies
    }
  }
  return { folders, metrics, searches, noteCopies }
}

export function loadUserStore() {
  const base = createEmptyUserStore()
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return base
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return base
    Object.assign(base, localFields(parsed))
    if (parsed.density === 'compact' || parsed.density === 'comfort') base.density = parsed.density
    if (typeof parsed.stripExpanded === 'boolean') base.stripExpanded = parsed.stripExpanded
    if (parsed.bookmarks && typeof parsed.bookmarks === 'object') {
      for (const [k, v] of Object.entries(parsed.bookmarks)) {
        if (v) base.bookmarks[k] = true
      }
    }
    if (parsed.status && typeof parsed.status === 'object') {
      for (const [k, v] of Object.entries(parsed.status)) {
        if (v === 'want' || v === 'reading' || v === 'done') base.status[k] = v
      }
    }
    if (parsed.notes && typeof parsed.notes === 'object') {
      for (const [k, v] of Object.entries(parsed.notes)) {
        if (typeof v === 'string' && v.length > 0) base.notes[k] = v
      }
    }
  } catch {
    // Restricted storage environment
  }
  return base
}

export function exportUserBackup(store) {
  return JSON.stringify({
    type: 'ieee_ssc_explorer_backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    preferences: {
      density: store.density,
      stripExpanded: Boolean(store.stripExpanded),
    },
    bookmarks: { ...(store.bookmarks || {}) },
    status: { ...(store.status || {}) },
    notes: { ...(store.notes || {}) },
    noteCopies: store.noteCopies,
    folders: store.folders,
    metrics: store.metrics,
    searches: store.searches,
  }, null, 2)
}

export function parseUserBackup(jsonText) {
  const obj = JSON.parse(String(jsonText))
  if (!obj || typeof obj !== 'object') throw new Error('备份文件格式无效')
  const bookmarks = {}
  const status = {}
  const notes = {}
  let cBm = 0, cSt = 0, cNt = 0
  if (obj.bookmarks && typeof obj.bookmarks === 'object') {
    for (const [k, v] of Object.entries(obj.bookmarks)) {
      if (v && typeof k === 'string') { bookmarks[k] = true; cBm++ }
    }
  }
  if (obj.status && typeof obj.status === 'object') {
    for (const [k, v] of Object.entries(obj.status)) {
      if (v === 'want' || v === 'reading' || v === 'done') { status[k] = v; cSt++ }
    }
  }
  if (obj.notes && typeof obj.notes === 'object') {
    for (const [k, v] of Object.entries(obj.notes)) {
      if (typeof v === 'string' && v.trim()) { notes[k] = v; cNt++ }
    }
  }
  return { bookmarks, status, notes, ...localFields(obj), counts: { bookmarks: cBm, status: cSt, notes: cNt } }
}

export function getSavedStats(store) {
  const all = new Set([...Object.keys(store?.folders || {}), ...Object.keys(store?.metrics || {}), ...Object.keys(store?.noteCopies || {})])
  let starred = 0, want = 0, reading = 0, done = 0, noted = 0
  for (const [k, v] of Object.entries(store?.bookmarks || {})) {
    if (v) { all.add(k); starred++ }
  }
  for (const [k, v] of Object.entries(store?.status || {})) {
    if (v === 'want') { all.add(k); want++ }
    else if (v === 'reading') { all.add(k); reading++ }
    else if (v === 'done') { all.add(k); done++ }
  }
  for (const [k, v] of Object.entries(store?.notes || {})) {
    if (v && v.trim()) { all.add(k); noted++ }
  }
  return { total: all.size, starred, want, reading, done, noted }
}

export function countActiveFilters(filters, totalVenues) {
  let n = 0
  if (filters.query && filters.query.trim()) n++
  if (filters.venues.length > 0 && filters.venues.length < totalVenues) n += filters.venues.length
  if (filters.yearRange[0] > 2000 || filters.yearRange[1] < 2026) n++
  if (!filters.hideNonTech) n++
  if (filters.recordScope && filters.recordScope !== 'all') n++
  if (filters.tutorialOnly) n++
  if (filters.eaOnly) n++
  if (filters.volTypes.length > 0) n += filters.volTypes.length
  if (filters.docTypes.length > 0) n += filters.docTypes.length
  if (filters.topics.length > 0) n += filters.topics.length
  if (filters.subtags.length > 0) n += filters.subtags.length
  if (filters.procs.length > 0) n += filters.procs.length
  if (filters.normAffs.length > 0) n += filters.normAffs.length
  if (filters.author) n++
  if (filters.papers?.length || (filters.tab === 'saved' && filters.folder)) n++
  return n
}

/* ---------- Offline Browser Utilities (file:/// safe) ---------- */

export async function copyOffline(text) {
  const value = String(text ?? '')
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(value)
      return true
    }
  } catch {
    // Fall back to execCommand below
  }
  try {
    const ta = document.createElement('textarea')
    ta.value = value
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.top = '-9999px'
    ta.style.left = '-9999px'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(ta)
    return ok
  } catch {
    return false
  }
}

export function downloadBlob(content, filename, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 1500)
}

export function makeTimestampSlug() {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`
}
