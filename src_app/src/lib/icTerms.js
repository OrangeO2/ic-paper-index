import rules from './searchRules.json' with { type: 'json' }

const orgNames = new Map(rules.institutions.flatMap(([name, ...aliases]) =>
  aliases.map(alias => [alias.toLowerCase(), name])))
const translations = new Map(rules.translations.flatMap(([aliases, words]) =>
  aliases.map(alias => [alias, words])))

// Expand complete terms only. Quoted text and field-specific searches keep their scope.
export function resolveTerm(raw, field) {
  if (rules.institutionFields.includes(field)) {
    const name = orgNames.get(raw.toLowerCase())
    if (name) return { field: 'aff', words: [name], label: name }
  }
  if (rules.translationFields.includes(field)) {
    const words = translations.get(raw)
    if (!words) return
    const route = rules.routing[words[0]]
    if (route?.scopes.includes(field)) {
      return { field: route.field, words: route.words || [...words, ...(route.append || [])], label: route.label }
    }
    return { words: [...words, raw], label: words[0] }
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
