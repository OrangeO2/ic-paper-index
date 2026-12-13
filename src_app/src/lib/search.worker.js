import {
  createHydrationContext, hydrateShard, parseQuery, runQueryAndFacets,
  sortPapers, computeAnalytics, computeZeroResultRecoveries,
} from './paperEngine.js'
import { relatedPapers } from './related.js'

let context, db, request
let loaded = 0, hydrateMs = 0, timer
const rows = []
const byDoi = new Map()
const errors = []
let inOrder = true

function search() {
  if (!request || !loaded) return
  const start = performance.now()
  if (!inOrder) {
    rows.sort((a, b) => b.year - a.year || a.venueId - b.venueId || a.sectionId - b.sectionId || a.id - b.id)
    inOrder = true
  }
  const { serial, filters, sortBy, sortDir, library, chart } = request
  const parsed = parseQuery(filters.query, filters.isRegex, filters.scope)
  const result = runQueryAndFacets(rows, filters, db, library, parsed)
  const sorted = sortPapers(result.rows, sortBy, sortDir, parsed, filters.scope)
  const ids = Uint32Array.from(sorted, row => row.id)
  const lastQueryMs = Math.round((performance.now() - start) * 10) / 10
  const suggestions = !ids.length && loaded === db.shards.length
    ? computeZeroResultRecoveries(rows, filters, library, parsed) : []
  const analytics = chart ? computeAnalytics(result.rows, db, {
    includeAgenda: filters.tab !== 'insights', summaryOnly: filters.tab !== 'insights',
  }) : null
  self.postMessage({ serial, ids, total: rows.length, loaded, errors, lastQueryMs, hydrateMs,
    suggestions, facets: result.facets, analytics }, [ids.buffer])
}

self.onmessage = ({ data }) => {
  if (data.type === 'init') {
    context = createHydrationContext(data.manifest)
    db = { ...data.manifest, normAffs: context.normAffs }
  } else if (data.type === 'related') {
    const paper = byDoi.get(data.key)
    self.postMessage({ type: 'related', key: data.key, items: paper ? relatedPapers(paper, rows) : [] })
  } else if (data.type === 'query') {
    request = data
    // Only the most recent queued input needs a result.
    clearTimeout(timer)
    timer = setTimeout(search, 0)
  } else if (data.type === 'shard') {
    const payload = data.bytes ? JSON.parse(new TextDecoder().decode(data.bytes)) : data.payload
    if (payload) {
      const t = performance.now()
      for (const p of hydrateShard(payload, context)) {
        rows.push(p)
        byDoi.set(p._doi, p)
      }
      inOrder = false
      hydrateMs += performance.now() - t
    } else errors.push(data.id)
    loaded++
    // Keep the first results for instant entry. During the film only update the count
    // until the final query, or until skipping triggers a normal query.
    if (request?.opening && loaded > 1 && loaded < db.shards.length && !errors.length) {
      self.postMessage({ type: 'progress', serial: request.serial, total: rows.length })
    } else if (!payload || loaded === 1 || loaded % 5 === 0 || loaded === db.shards.length || data.priority) {
      clearTimeout(timer)
      search()
    }
  }
}
