import { createDefaultFilters, SEARCH_SCOPES, SORT_OPTIONS } from './paperEngine.js'

const lists = ['venues', 'topics', 'subtags', 'procs', 'normAffs', 'docTypes', 'volTypes', 'papers']
const flags = ['hideNonTech', 'tutorialOnly', 'eaOnly']
const enums = {
  tab: ['explore', 'insights', 'saved'],
  scope: SEARCH_SCOPES.map(s => s.value),
  recordScope: ['all', 'published', 'agenda'],
  subtagMode: ['or', 'and'],
  procMode: ['or', 'and'],
}

export function readRoute(hash) {
  const f = createDefaultFilters()
  const p = new URLSearchParams(hash.replace(/^#/, ''))
  for (const [key, values] of Object.entries(enums)) {
    if (values.includes(p.get(key))) f[key] = p.get(key)
  }
  for (const key of lists) f[key] = [...new Set(p.getAll(key).filter(Boolean))]
  for (const key of flags) if (p.has(key)) f[key] = p.get(key) === '1'
  if (p.get('tab') === 'tutorials') f.tutorialOnly = true
  const years = (p.get('years') || '').split('-').map(Number)
  if (years.length === 2 && years.every(Number.isInteger) &&
      years[0] >= 2000 && years[0] <= years[1] && years[1] <= 2026) f.yearRange = years
  f.query = p.get('q') || ''
  f.author = p.get('author') || null
  const sort = p.get('sort')
  if (SORT_OPTIONS.some(s => s.value === sort)) {
    const [by, direction] = sort.split(':')
    f.sortBy = by
    f.sortDir = direction
  } else if (f.query) f.sortBy = 'relevance'
  return { filters: f, paper: p.get('paper') || null }
}

// Only portable search parameters belong in the URL. Personal data stays on this device.
export function routeHash(f, paper = null) {
  const defaults = createDefaultFilters()
  const p = new URLSearchParams()
  if (f.tab === 'saved') return '#tab=saved'
  if (f.tab !== 'explore') p.set('tab', f.tab)
  if (f.query.trim() && !f.isRegex) p.set('q', f.query.trim())
  for (const key of Object.keys(enums)) {
    if (key !== 'tab' && f[key] !== defaults[key]) p.set(key, f[key])
  }
  for (const key of lists) for (const val of f[key]) p.append(key, val)
  for (const key of flags) if (f[key] !== defaults[key]) p.set(key, f[key] ? '1' : '0')
  if (f.author) p.set('author', f.author)
  if (f.yearRange.join('-') !== '2000-2026') p.set('years', f.yearRange.join('-'))
  const sort = f.sortBy + ':' + f.sortDir
  if (sort !== (f.query.trim() ? 'relevance:desc' : 'year:desc')) p.set('sort', sort)
  if (paper) p.set('paper', paper)
  return p.size ? '#' + p : ''
}

export function paperPath(key) {
  const slug = key.toLowerCase().replace(/[^a-z0-9._-]+/g, '-')
  return 'p/' + slug.slice(-2) + '/' + slug + '.html'
}

export function publicLink(filters, paper) {
  const site = location.protocol === 'file:' ? 'https://orangeo2.github.io/ic-paper-index/' : location.href.split('#')[0]
  if (paper && (window.PAPERS_MANIFEST?.previews || location.protocol === 'file:')) {
    return new URL(paperPath(paper), site).href
  }
  return site + routeHash(filters, paper)
}
