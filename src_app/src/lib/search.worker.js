import { SearchEngine } from './searchEngine.js'
import { hydrateCorePaper } from './hydrateCorePaper.js'
import {
  compareYearDesc, computeZeroResultRecoveries, createHydrationContext,
  parseQuery, runQueryAndFacets, sortPapers,
} from './paperEngine.js'
import { paperLookupPath, paperPath } from './routes.js'

const jsEngine = new SearchEngine()
const decoder = new TextDecoder()
let request
let timer
let wasmEngine
let wasmReady
let wasmLoadedPacks = new Set()
let wasmLoadingPacks = new Map()
let lastWasmResultIds = []
let lastJsResultIds = []
let wasmMode = false
let wasmMemory
let hydrationContext

function postQueryResult(serial, result, extra = {}) {
  const ids = Uint32Array.from(result.ids || [])
  self.postMessage({ type: 'query-result', serial, backend: wasmMode ? 'wasm' : 'js', ...result, ids, ...extra }, [ids.buffer])
}

function searchJs() {
  if (!request) return
  const result = jsEngine.query(request)
  lastJsResultIds = Array.from(result.ids || [])
  const normAffCountsByName = result.facets.normAffCounts.reduce((entries, count, index) => {
    if (count) entries.push([jsEngine.context.normAffs[index], count])
    return entries
  }, [])
  postQueryResult(request.serial, result, { normAffCountsByName, activeRows: result.total })
}

function queryOptions(input) {
  const filters = input.filters || {}
  const yearRange = filters.yearRange || []
  return {
    query: filters.query || '',
    regex: Boolean(filters.isRegex),
    scope: filters.scope || 'all',
    sort_by: input.sortBy || 'year',
    sort_dir: input.sortDir || 'desc',
    packs: input.activePacks || [],
    venues: filters.venues || [],
    year_min: yearRange.length ? yearRange[0] : null,
    year_max: yearRange.length ? yearRange[1] : null,
    topics: filters.topics || [],
    subtags: filters.subtags || [],
    processes: filters.procs || [],
    doc_types: filters.docTypes || [],
    vol_types: filters.volTypes || [],
    norm_affs: filters.normAffs || [],
    papers: filters.papers || [],
    author: filters.author || null,
    record_scope: filters.recordScope || 'all',
    tutorial_only: Boolean(filters.tutorialOnly || filters.tab === 'tutorials'),
    ea_only: Boolean(filters.eaOnly),
    subtag_and: filters.subtagMode === 'and',
    proc_and: filters.procMode === 'and',
    include_non_technical: !filters.hideNonTech,
    ids_only: true,
    limit: null,
    offset: 0,
  }
}

async function initializeWasm(config) {
  try {
    const module = await import(/* @vite-ignore */ config.moduleUrl)
    const wasmExports = await module.default(new URL(config.binaryUrl))
    wasmMemory = wasmExports.memory
    wasmEngine = new module.WasmSearchEngine()
  } catch (error) {
    wasmMode = false
    self.postMessage({ type: 'backend-fallback', message: String(error?.message || error) })
  }
}

async function loadWasmPack(packId) {
  if (wasmLoadedPacks.has(packId)) return
  if (wasmLoadingPacks.has(packId)) return wasmLoadingPacks.get(packId)
  const task = (async () => {
    await wasmReady
    const meta = request.manifest.packIndexes.find(pack => pack.id === packId)
    if (!meta) throw new Error(`Missing index for pack ${packId}`)
    const response = await fetch(new URL(`./${meta.file}`, request.baseUrl))
    if (!response.ok) throw new Error(`Index request failed for ${packId}: ${response.status}`)
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (bytes.length !== meta.bytes) throw new Error(`Index length mismatch for ${packId}`)
    if (wasmLoadedPacks.size === 0) wasmEngine.init(bytes)
    else wasmEngine.addShard(bytes)
    wasmLoadedPacks.add(packId)
  })()
  wasmLoadingPacks.set(packId, task)
  try {
    await task
  } finally {
    wasmLoadingPacks.delete(packId)
  }
}

async function ensureWasmPacks(packs) {
  await wasmReady
  if (!wasmMode) {
    await ensureJsPacks(packs)
    return
  }
  await Promise.all(packs.map(loadWasmPack))
}

const jsLoadedShards = new Set()
async function ensureJsPacks(packs) {
  const wanted = new Set(packs)
  for (const meta of request.manifest.shards.filter(shard => wanted.has(shard.pack))) {
    if (jsLoadedShards.has(meta.id)) continue
    const response = await fetch(new URL(`./${meta.file}`, request.baseUrl))
    if (!response.ok) throw new Error(`Shard request failed for ${meta.id}: ${response.status}`)
    const payload = await response.json()
    jsEngine.addShard(meta.id, payload)
    jsLoadedShards.add(meta.id)
  }
}

function wasmFacets(coreFacets, manifest) {
  const dense = (labels, counts) => Int32Array.from(labels, label => counts?.[label] || 0)
  const venueYears = Object.create(null)
  for (const venue of manifest.venues) {
    const years = coreFacets.venueYears?.[venue] || {}
    venueYears[venue] = Array.from({ length: 27 }, (_, index) => years[2000 + index] || 0)
  }
  return {
    venueCounts: coreFacets.venues || {},
    matchedVenueCounts: coreFacets.matchedVenues || {},
    topicCounts: dense(manifest.topics, coreFacets.topics),
    docTypeCounts: dense(manifest.docTypes, coreFacets.docTypes),
    subtagCounts: dense(manifest.subtags, coreFacets.subtags),
    procCounts: dense(manifest.procs, coreFacets.procs),
    normAffCounts: new Int32Array(),
    volTypeCounts: coreFacets.volTypes || {},
    nonTechCount: coreFacets.nonTech || 0,
    agendaCount: coreFacets.agenda || 0,
    tutorialCount: coreFacets.tutorial || 0,
    eaCount: coreFacets.earlyAccess || 0,
    brushByVenueYear: venueYears,
    affiliations: coreFacets.affiliations || {},
  }
}

function searchSaved(current) {
  const { activePacks, filters, library, manifest, sortBy, sortDir } = current
  const keys = new Set(['bookmarks', 'status', 'notes', 'folders', 'metrics', 'noteCopies']
    .flatMap(key => Object.keys(library?.[key] || {})))
  const papers = [...keys].map(key => JSON.parse(wasmEngine.getPaper(key)))
    .filter(paper => paper && activePacks.includes(paper.pack))
    .map(paper => hydrateCorePaper(paper, hydrationContext, manifest))
    .sort(compareYearDesc)
  const db = { ...manifest, normAffs: hydrationContext.normAffs }
  const result = runQueryAndFacets(papers, filters, db, library)
  const ids = sortPapers(result.rows, sortBy, sortDir, result.parsedQuery, filters.scope).map(paper => paper.id)
  const normAffCountsByName = db.normAffs.flatMap((name, index) => {
    const count = result.facets.normAffCounts[index]
    return count ? [[name, count]] : []
  })
  return {
    ids, total: ids.length, facets: result.facets, normAffCountsByName,
    suggestions: ids.length ? [] : computeZeroResultRecoveries(papers, filters, library, result.parsedQuery),
  }
}

async function searchWasm() {
  const current = request
  if (!current) return
  try {
    await ensureWasmPacks(current.activePacks)
    if (!wasmMode) {
      if (request === current) searchJs()
      return
    }
    const started = performance.now()
    const options = queryOptions(current)
    if (current.chart) options.analytics = {
      include_agenda: current.filters.tab !== 'insights',
      summary_only: current.filters.tab !== 'insights',
    }
    const parsed = parseQuery(current.filters.query, current.filters.isRegex, current.filters.scope)
    let result
    if (!current.activePacks.length) {
      result = jsEngine.query(current)
      result.total = 0
    } else if (current.filters.tab === 'saved') result = searchSaved(current)
    else {
      result = JSON.parse(wasmEngine.query(JSON.stringify(options)))
      result.facets = wasmFacets(result.facets, current.manifest)
      if (!result.total && parsed.valid) {
        result.suggestions = computeZeroResultRecoveries([], current.filters, current.library, parsed,
          (filters, next) => next.valid ? JSON.parse(wasmEngine.query(JSON.stringify({
            ...queryOptions({ ...current, filters }), count_only: true,
          }))).total : 0)
      }
    }
    if (request !== current) return
    lastWasmResultIds = result.ids
    const stats = wasmLoadedPacks.size ? JSON.parse(wasmEngine.stats()) : { tokens: 0 }
    postQueryResult(current.serial, {
      ids: result.ids,
      total: result.total,
      loaded: current.manifest.shards.filter(shard => current.activePacks.includes(shard.pack)).length,
      expected: current.manifest.shards.filter(shard => current.activePacks.includes(shard.pack)).length,
      errors: [],
      hydrateMs: 0,
      lastQueryMs: Math.round((performance.now() - started) * 10) / 10,
      suggestions: result.suggestions || [],
      analytics: result.analytics,
      facets: result.facets,
      normAffCountsByName: result.normAffCountsByName,
    }, {
      activeRows: current.manifest.shards
        .filter(shard => current.activePacks.includes(shard.pack))
        .reduce((count, shard) => count + shard.count, 0),
      tokenCount: stats.tokens,
      wasmMemoryBytes: wasmMemory?.buffer?.byteLength || 0,
    })
  } catch (error) {
    if (request !== current) return
    wasmMode = false
    wasmEngine?.free()
    self.postMessage({ type: 'backend-fallback', message: String(error?.message || error) })
    try {
      await ensureJsPacks(current.activePacks)
      if (request === current) searchJs()
    } catch (fallbackError) {
      self.postMessage({ type: 'query-error', serial: current.serial, message: String(fallbackError?.message || fallbackError) })
    }
  }
}

function parseRows(ids) {
  return JSON.parse(wasmEngine.getRows(JSON.stringify(ids)))
}

self.onmessage = ({ data }) => {
  if (data.type === 'init') {
    request = { manifest: data.manifest, baseUrl: data.baseUrl }
    jsEngine.init(data.manifest)
    if (data.wasm) {
      wasmMode = true
      hydrationContext = createHydrationContext(data.manifest)
      wasmReady = initializeWasm(data.wasm)
    }
  } else if (data.type === 'related') {
    if (wasmMode) {
      Promise.resolve(wasmReady).then(() => ensureWasmPacks(data.activePacks)).then(() => {
        if (!wasmMode) return ensureJsPacks(data.activePacks).then(() => jsEngine.related(data.key, data.activePacks)
          .map(item => ({ ...item, paper: item.paper.read ? item.paper.read(item.paper.index) : item.paper })))
        return wasmLoadedPacks.size ? JSON.parse(wasmEngine.related(data.key, 4, JSON.stringify(data.activePacks))) : []
      }).then(items => {
        self.postMessage({ type: 'related', key: data.key, serial: data.serial, items })
      }).catch(error => self.postMessage({ type: 'related', key: data.key, serial: data.serial, items: [], error: String(error) }))
    } else {
        self.postMessage({ type: 'related', key: data.key, serial: data.serial,
          items: jsEngine.related(data.key, data.activePacks)
            .map(item => ({ ...item, paper: item.paper.read ? item.paper.read(item.paper.index) : item.paper })) })
    }
  } else if (data.type === 'query') {
    request = { ...data, manifest: data.manifest || request?.manifest, baseUrl: data.baseUrl || request?.baseUrl }
    clearTimeout(timer)
    if (wasmMode) void searchWasm()
    else if (request.manifest?.packIndexes?.length) {
      void ensureJsPacks(request.activePacks).then(searchJs).catch(error => {
        self.postMessage({ type: 'query-error', serial: request.serial, message: String(error?.message || error) })
      })
    } else timer = setTimeout(searchJs, 0)
  } else if (data.type === 'shard') {
    const payload = data.bytes ? JSON.parse(decoder.decode(data.bytes)) : data.payload
    jsEngine.addShard(data.id, payload)
    if (!request || !request.activePacks.includes(data.pack)) return
    const { loaded, expected, total, errors } = jsEngine.status(request.activePacks)
    if (request.opening && loaded > 1 && loaded < expected && !errors.length) {
      self.postMessage({ type: 'progress', serial: request.serial, total })
    } else if (!payload || loaded === 1 || loaded % 5 === 0 || loaded === expected || data.priority) {
      clearTimeout(timer)
      searchJs()
    }
  } else if (['getRows', 'batch', 'exportRows', 'allRows'].includes(data.type)) {
    const requestId = data.requestId
    Promise.resolve(wasmReady).then(() => {
      const ids = data.type === 'exportRows' && data.ids === null
        ? (wasmMode ? lastWasmResultIds : lastJsResultIds) : data.ids || []
      const all = data.type === 'allRows'
      let rows
      if (wasmMode) {
        const wanted = all && wasmLoadedPacks.size
          ? JSON.parse(wasmEngine.allIds(JSON.stringify(data.activePacks))) : ids
        rows = wanted.length ? parseRows(wanted) : []
      } else {
        const source = jsEngine.getRows(all ? data.activePacks : undefined)
        const byId = all ? null : new Map(source.map(row => [row.id, row]))
        rows = all ? source : ids.map(id => byId.get(id)).filter(Boolean)
        rows = rows.map(row => row.read ? row.read(row.index) : row)
      }
      self.postMessage({ type: 'rows', requestId, rows })
    }).catch(error => self.postMessage({ type: 'rows', requestId, error: String(error) }))
  } else if (data.type === 'getPaper') {
    const requestId = data.requestId
    if (wasmMode) {
      Promise.resolve(wasmReady).then(() => ensureWasmPacks(data.activePacks)).then(() => {
        const paper = wasmMode && wasmLoadedPacks.size
          ? JSON.parse(wasmEngine.getPaper(data.key)) : getJsPaper(data.key, data.activePacks)
        self.postMessage({ type: 'paper', requestId, paper: paper?.read ? paper.read(paper.index) : paper })
      }).catch(error => self.postMessage({ type: 'paper', requestId, paper: null, error: String(error) }))
    } else {
      const row = getJsPaper(data.key, data.activePacks)
      self.postMessage({ type: 'paper', requestId, paper: row ? (row.read ? row.read(row.index) : row) : null })
    }
  }
}

function getJsPaper(key, activePacks) {
  const rows = jsEngine.getRows(activePacks)
  const path = paperLookupPath(key)
  return rows.find(row => row._doi === key.toLowerCase() || paperPath(row.doi) === path) || null
}
