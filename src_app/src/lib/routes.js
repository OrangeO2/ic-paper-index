import { createDefaultFilters, parseQuery, SEARCH_SCOPES, SORT_OPTIONS, venueAliasYears } from './paperEngine.js'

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
  const route = { filters: f, paper: p.get('paper') || null }
  if (p.has('packs')) route.packs = [...new Set(p.getAll('packs').flatMap(value => value.split(',')).filter(Boolean))]
  return route
}

// Only portable search parameters belong in the URL. Personal data stays on this device.
export function routeHash(f, paper = null, packs) {
  const defaults = createDefaultFilters()
  const p = new URLSearchParams()
  if (packs !== undefined) p.set('packs', packs.join(','))
  if (f.tab === 'saved') {
    p.set('tab', 'saved')
    return '#' + p
  }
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

export function paperLookupPath(key) {
  return /^p\/[a-z0-9._-]{2}\/[a-z0-9._-]+\.html$/i.test(key) ? key.toLowerCase() : paperPath(key)
}

// Also embedded in Pages' 404.html. Preserve every dash in the DOI suffix.
export function legacyPaperRedirect(pathname) {
  const match = pathname.match(/^(.*\/)p\/([a-z0-9._-]{2})\/([a-z0-9._-]+)\.html$/i)
  if (!match || match[3].slice(-2).toLowerCase() !== match[2].toLowerCase()) return null
  const [, root, bucket, slug] = match
  const doi = slug.replace(/^(10\.\d{4,9})-/, '$1/')
  return root + '#paper=' + encodeURIComponent(doi === slug ? 'p/' + bucket + '/' + slug + '.html' : doi)
}

export function availablePacks(manifest) {
  const nonempty = new Set(manifest?.shards.filter(shard => shard.count > 0).map(shard => shard.pack))
  return (manifest?.packs || []).filter(pack => nonempty.has(pack.id))
}

export function preferredShards({ filters, paper }, manifest) {
  const parsed = parseQuery(filters.query, filters.isRegex, filters.scope)
  const aliases = [...filters.venues.map(venue => venue.toLowerCase()),
    ...parsed.positiveAtoms.filter(atom => atom.kind === 'venue').map(atom => atom.norm)]
  const ids = [paper, ...filters.papers, ...parsed.positiveAtoms.filter(atom => atom.isDoi).map(atom => atom.norm)]
    .filter(Boolean).map(id => id.toLowerCase())
  const queryYears = parsed.positiveAtoms.filter(atom => atom.kind === 'year')
  const hints = new Map()
  for (const venue of manifest.venueMeta) {
    const ranges = aliases.map(alias => venueAliasYears(venue.code, alias, venue.aliases)).filter(Boolean)
    const matches = ids.filter(id => venue.doiPrefixes?.some(prefix => id.startsWith(prefix.toLowerCase())) ||
      id.startsWith('agenda:' + venue.code.toLowerCase() + ':') ||
      paperLookupPath(id).split('/')[2].startsWith('agenda-' + venue.code.toLowerCase() + '-'))
    if (ranges.length || matches.length) {
      const years = matches.map(id => Number(id.match(/[.:-](20\d{2})[.:-]/)?.[1])).filter(Number.isInteger)
      hints.set(venue.code, { ranges, years })
    }
  }
  const priorities = new Map()
  for (const shard of manifest.shards) {
    const hint = hints.get(shard.venue)
    if (!hint) continue
    const [lo, hi] = shard.yearRange
    const yearHint = hint.years.some(year => year >= lo && year <= hi)
    const [from, to] = filters.yearRange
    const matchesYears = hint.ranges.some(([min, max]) => lo <= Math.min(to, max) && hi >= Math.max(from, min)) &&
      (!queryYears.length || queryYears.some(atom => lo <= atom.max && hi >= atom.min))
    priorities.set(shard.id, yearHint || matchesYears ? 2 : 1)
  }
  return priorities
}

export function selectRoutePacks(route, manifest, preferences, preferred = preferredShards(route, manifest)) {
  const enabled = new Set(route.packs ?? preferences)
  for (const shard of manifest.shards) if (preferred.has(shard.id)) enabled.add(shard.pack)
  return availablePacks(manifest).filter(pack => enabled.has(pack.id)).map(pack => pack.id)
}

export function publicLink(filters, paper, packs) {
  const site = location.protocol === 'file:' ? 'https://orangeo2.github.io/ic-paper-index/' : location.href.split('#')[0]
  if (paper && window.PAPERS_MANIFEST?.previews === true) {
    return new URL(paperPath(paper), site).href
  }
  return site + routeHash(filters, paper, packs)
}
