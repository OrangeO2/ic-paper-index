// Expand complete terms only. Quoted text and field-specific searches keep their scope.
const institutions = [
  ['Shanghai Jiao Tong University', 'SJTU', '上海交通大学', '上海交大', '上交'],
  ['Tsinghua University', 'THU', '清华大学', '清华'],
  ['Peking University', 'PKU', '北京大学', '北大'],
  ['Fudan University', '复旦大学', '复旦'],
  ['Zhejiang University', 'ZJU', '浙江大学', '浙大'],
  ['University of Science and Technology of China', 'USTC', '中国科学技术大学', '中科大'],
  ['UESTC', '电子科技大学'],
  ['Southeast University', '东南大学', '东南'],
  ["Xi'an Jiaotong University", '西安交通大学', '西安交大', '西交'],
  ['Huazhong University of Science and Technology', 'HUST', '华中科技大学', '华科'],
  ['University of Macau', '澳门大学', '澳大'], ['HKUST', '香港科技大学', '港科大'],
  ['CUHK', '香港中文大学'], ['TU Delft', '代尔夫特理工大学', '代尔夫特'],
  ['NUS', '新加坡国立大学'], ['NTU (Singapore)', '南洋理工大学'],
  ['NTU (Taiwan)', '台湾大学'], ['NTHU (Taiwan)', '台湾清华大学'],
  ['Chinese Academy of Sciences', '中国科学院', '中科院'], ['Xidian University', '西电', '西安电子科技大学'],
  ['KAIST', '韩国科学技术院'], ['Seoul National University', '首尔大学'],
  ['UC Berkeley', 'UCB', '加州大学伯克利分校', '伯克利'],
  ['Stanford University', '斯坦福大学', '斯坦福'],
  ['MIT', '麻省理工学院', '麻省理工'],
  ['TSMC', '台积电'], ['Intel', '英特尔'], ['Samsung', '三星'],
  ['Qualcomm', '高通'], ['Texas Instruments', '德州仪器'], ['Analog Devices', '亚德诺'],
]
const orgNames = new Map(institutions.flatMap(([name, ...aliases]) =>
  aliases.map(alias => [alias.toLowerCase(), name])))

const terms = [
  [['无线充电', '无线供电', '无线电能传输', '无线功率传输', '无线能量传输'], ['WPT', 'wireless power', 'wireless charging']],
  [['低功耗'], ['low power', 'ultralow power']], [['超低功耗'], ['ultra low power', 'ultralow power']],
  [['电源管理'], ['power management', 'PMIC']],
  [['开关电容'], ['switched capacitor']], [['全数字锁相环'], ['ADPLL', 'all digital PLL']],
  [['噪声整形'], ['noise shaping', 'noise shaped']], [['时间交织'], ['time interleaved', 'time interleaving']],
  [['整流器', '整流电路'], ['rectifier', 'rectification']],
  [['有源整流器', '有源整流'], ['active rectifier']],
  [['无源整流器', '无源整流'], ['passive rectifier']],
  [['锁相环'], ['PLL', 'phase locked loop']],
  [['压控振荡器'], ['VCO', 'voltage controlled oscillator']],
  [['模数转换器', '模数转换', '模数转换电路'], ['ADC', 'analog to digital']],
  [['数模转换器', '数模转换'], ['DAC', 'digital to analog']],
  [['逐次逼近', '逐次逼近型'], ['SAR', 'successive approximation']],
  [['逐次逼近型模数转换器', '逐次逼近模数转换器'], ['SAR ADC', 'successive approximation ADC']],
  [['低压差稳压器', '低压差线性稳压器', '低压差稳压'], ['LDO', 'low dropout']],
  [['运算放大器', '运放'], ['opamp', 'operational amplifier']],
  [['跨导放大器', '运算跨导放大器'], ['OTA', 'transconductance amplifier']],
  [['带隙基准', '带隙基准源'], ['bandgap', 'band gap']],
  [['比较器'], ['comparator']], [['电荷泵'], ['charge pump']],
  [['降压转换器', '降压变换器'], ['buck']], [['升压转换器', '升压变换器'], ['boost']],
  [['低噪声放大器', '低噪放'], ['LNA', 'low noise amplifier']],
  [['功率放大器', '功放'], ['PA', 'power amplifier']],
  [['毫米波'], ['mmwave', 'millimeter wave']], [['收发机'], ['transceiver']],
  [['存内计算', '存算一体'], ['CIM', 'in memory computing', 'compute in memory']],
  [['能量采集', '能量收集'], ['energy harvesting', 'energy harvester']],
]
const translations = new Map(terms.flatMap(([aliases, words]) => aliases.map(alias => [alias, words])))

export function resolveTerm(raw, field) {
  if (field === 'all' || field === 'aff') {
    const name = orgNames.get(raw.toLowerCase())
    if (name) return { field: 'aff', words: [name], label: name }
  }
  if (field === 'all' || field === 'title' || field === 'tag') {
    const words = translations.get(raw)
    if (words?.[0] === 'WPT' && field !== 'title') return { field: 'tag', words: ['WPT'], label: 'WPT' }
    if (words?.[0] === 'PLL' && (field === 'all' || field === 'title')) {
      return { field: 'title', words: [...words, 'ADPLL', 'DPLL'], label: '题名 PLL / DPLL / ADPLL' }
    }
    if (field === 'all' && ['PA', 'LNA', 'OTA', 'VCO', 'ADC', 'DAC'].includes(words?.[0])) {
      return { field: 'title', words, label: '题名 ' + words[0] }
    }
    if (words) return { words: [...words, raw], label: words[0] }
  }
}

export function paperIdentifier(raw) {
  const doi = raw.match(/^(?:https?:\/\/)?(?:dx\.)?doi\.org\/(10\.\d{4,9}(?:\/|%2f)[^?#\s]+)/i)
  if (doi) {
    try { return decodeURIComponent(doi[1]).replace(/[.,，。]+$/, '') } catch { return null }
  }
  const ieee = raw.match(/^(?:https?:\/\/)?ieeexplore\.ieee\.org\/(?:(?:abstract\/)?document\/|stamp\/stamp\.jsp\?(?:[^#]*&)?arnumber=)(\d+)(?=[/?&#]|$)/i)
  return ieee?.[1]
}

// Shift the decimal point, keeping significant digits intact.
export function equivalentRates(norm) {
  const match = norm.match(/^(\d+)(?:\.(\d+))?([kmgt]?)(hz|s\/s|b\/s)$/)
  if (!match) return []
  const [, whole, fraction = '', prefix, unit] = match
  const prefixes = ['', 'k', 'm', 'g', 't']
  const digits = whole + fraction
  if (!/[1-9]/.test(digits)) return []
  const result = []
  for (let i = 0; i < prefixes.length; i++) {
    const point = whole.length + 3 * (prefixes.indexOf(prefix) - i)
    const raw = point <= 0 ? '0.' + '0'.repeat(-point) + digits
      : point < digits.length ? digits.slice(0, point) + '.' + digits.slice(point)
      : digits + '0'.repeat(point - digits.length)
    const num = raw.replace(/^0+(?=\d)/, '').replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '')
    if (+num < 0.001 || +num > 1000000) continue
    const variant = num + prefixes[i] + unit
    if (variant !== norm) result.push(variant)
  }
  return result
}
