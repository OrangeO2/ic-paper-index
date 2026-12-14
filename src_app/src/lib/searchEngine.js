import {
  computeAnalytics, computeZeroResultRecoveries, createHydrationContext, hydrateShard,
  normalizeSearchText, parseQuery, runQueryAndFacets, shardMatches, sortPapers,
} from './paperEngine.js'
import { relatedPapers } from './related.js'
import { paperLookupPath, paperPath } from './routes.js'

// Each posting contains stable row IDs. Index the same normalized fields used by the
// matcher, including the identifiers that the all-fields matcher can compare directly.
function addTokens(postings, paper) {
  const fields = [paper._title, paper._authors, paper._aff, paper._doi, paper._tags,
    paper.arnumber, paper.related?.alias, normalizeSearchText(paper.related?.alias),
    paper.agendaSlot, normalizeSearchText(paper.agendaSlot)]
  for (const field of fields) {
    if (!field) continue
    for (const token of field.toLowerCase().match(/[a-z0-9]+/g) || []) {
      const ids = postings.get(token)
      if (!ids) postings.set(token, [paper.id])
      else if (ids[ids.length - 1] !== paper.id) ids.push(paper.id)
    }
  }
}

function atomCandidates(atom, scope, postings, capacity) {
  const field = atom.field || scope || 'all'
  if (atom.kind !== 'text' || !['all', 'title', 'authors', 'aff', 'tag', 'topic'].includes(field) ||
      atom.isDoi || atom.isWildcard || atom.isResolution || atom.isNumUnit ||
      !/^[a-z0-9]+(?: [a-z0-9]+)*$/.test(atom.norm)) return null

  let lists
  if (atom.isShortAcronym && atom.norm !== 'io') {
    lists = [postings.get(atom.norm), atom.norm !== 'gaa' && postings.get(atom.norm + 's')]
  } else if (atom.isPhrase && atom.re) {
    // The full matcher requires every whole token in the phrase. Use its rarest token.
    const terms = atom.norm.split(' ').map(term => postings.get(term) || [])
    lists = [terms.reduce((best, ids) => ids.length < best.length ? ids : best)]
  } else if (!atom.re && /^[a-z][a-z0-9]{2,}$/.test(atom.norm)) {
    // Plain text uses substring matching, including matches inside longer tokens.
    lists = []
    for (const [token, ids] of postings) if (token.includes(atom.norm)) lists.push(ids)
  } else return null

  const candidates = new Uint8Array(capacity)
  for (const ids of lists) if (ids) for (const id of ids) candidates[id] = 1
  return candidates
}

function candidatesFor(node, scope, postings, capacity) {
  if (!node || node.op === 'not') return null
  if (node.op === 'atom') return atomCandidates(node.atom, scope, postings, capacity)
  let result = null
  for (const child of node.items) {
    const next = candidatesFor(child, scope, postings, capacity)
    if (!next) {
      if (node.op === 'or') return null
      continue
    }
    if (!result) result = next
    else if (node.op === 'or') {
      for (let i = 0; i < capacity; i++) result[i] |= next[i]
    } else {
      for (let i = 0; i < capacity; i++) result[i] &= next[i]
    }
  }
  return result
}

// Worker backend contract. A replacement can hydrate one shard at a time and
// return the same stable IDs, query/facet results and related-paper evidence.
export class SearchEngine {
  init(manifest) {
    this.context = createHydrationContext(manifest)
    this.db = { ...manifest, normAffs: this.context.normAffs }
    this.shards = new Map(manifest.shards.map(shard => [shard.id, shard]))
    this.rows = new Map()
    this.byDoi = new Map()
    this.postings = new Map()
    this.capacity = manifest.meta.total
    this.years = new Uint16Array(this.capacity)
    this.venues = new Uint16Array(this.capacity)
    this.sections = new Uint8Array(this.capacity)
    this.hydrateMs = 0
    this.cached = null
  }

  addShard(id, payload) {
    const meta = this.shards.get(id)
    if (!meta || this.rows.has(id)) return
    this.cached = null
    if (!shardMatches(meta, payload)) {
      this.rows.set(id, null)
      return
    }
    const start = performance.now()
    const rows = hydrateShard(payload, this.context)
    this.rows.set(id, rows)
    for (const paper of rows) {
      this.byDoi.set(paper._doi, paper)
      this.years[paper.id] = paper.year
      this.venues[paper.id] = paper.venueId
      this.sections[paper.id] = paper.sectionId
      addTokens(this.postings, paper)
    }
    this.hydrateMs += performance.now() - start
  }

  status(activePacks) {
    const packs = new Set(activePacks)
    let expected = 0, loaded = 0, total = 0
    const errors = []
    for (const [id, meta] of this.shards) {
      if (activePacks && !packs.has(meta.pack)) continue
      expected++
      if (!this.rows.has(id)) continue
      loaded++
      const rows = this.rows.get(id)
      if (rows) total += rows.length
      else errors.push(id)
    }
    return { loaded, expected, total, errors }
  }

  getRows(activePacks) {
    const key = activePacks?.join(',')
    if (this.cached && this.cached.key === key) return this.cached.rows
    const packs = new Set(activePacks)
    const rows = []
    for (const [id, shard] of this.rows) {
      if (shard && (!activePacks || packs.has(this.shards.get(id).pack))) {
        for (const paper of shard) rows.push(paper)
      }
    }
    rows.sort(({ id: a }, { id: b }) => this.years[b] - this.years[a] ||
      this.venues[a] - this.venues[b] || this.sections[a] - this.sections[b] || a - b)
    this.cached = { key, rows }
    return rows
  }

  query({ filters, sortBy, sortDir, library, chart, activePacks }) {
    const start = performance.now()
    const rows = this.getRows(activePacks)
    const parsed = parseQuery(filters.query, filters.isRegex, filters.scope)
    // Notes are searched in the saved view. Regex and AST branches without a safe
    // token constraint go through the full matcher.
    const candidates = parsed.valid && !parsed.isRegex && filters.tab !== 'saved'
      ? candidatesFor(parsed.ast, filters.scope, this.postings, this.capacity) : null
    const result = runQueryAndFacets(candidates ? rows.filter(row => candidates[row.id]) : rows,
      filters, this.db, library, parsed)
    const sorted = sortPapers(result.rows, sortBy, sortDir, parsed, filters.scope)
    const ids = Uint32Array.from(sorted, row => row.id)
    const lastQueryMs = Math.round((performance.now() - start) * 10) / 10
    const status = this.status(activePacks)
    const suggestions = !ids.length && status.loaded === status.expected
      ? computeZeroResultRecoveries(rows, filters, library, parsed) : []
    const analytics = chart ? computeAnalytics(result.rows, this.db, {
      includeAgenda: filters.tab !== 'insights', summaryOnly: filters.tab !== 'insights',
    }) : null
    return { ids, ...status, lastQueryMs, hydrateMs: this.hydrateMs, suggestions, facets: result.facets, analytics }
  }

  related(key, activePacks) {
    const rows = this.getRows(activePacks)
    const path = paperLookupPath(key)
    const paper = this.byDoi.get(key.toLowerCase()) || rows.find(row => paperPath(row.doi) === path)
    return paper ? relatedPapers(paper, rows) : []
  }
}
