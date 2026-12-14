import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import SearchWorker from './search.worker.js?worker&inline'
import {
  createHydrationContext, hydrateShard, loadShardScript, shardMatches, runQueryAndFacets,
  computeAnalytics, createDefaultFilters, normalizeSearchText,
} from './paperEngine.js'
import { hydrateCorePaper } from './hydrateCorePaper.js'
import { availablePacks, preferredShards, selectRoutePacks } from './routes.js'

const PACK_PREFS = 'ic-paper-index:packs'

export function usePacks(manifest, initialRoute) {
  const packs = useMemo(() => availablePacks(manifest), [manifest])
  const defaults = useMemo(() => packs.filter(pack => pack.defaultEnabled).map(pack => pack.id), [packs])
  const [preferences, setPreferences] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(PACK_PREFS))
      if (Array.isArray(saved)) return saved.filter(id => packs.some(pack => pack.id === id))
    } catch { /* Storage can be unavailable in private or local browsing. */ }
    return defaults
  })

  const selection = useCallback(route => {
    const preferred = manifest ? preferredShards(route, manifest) : new Map()
    const active = manifest ? selectRoutePacks(route, manifest, preferences, preferred) : []
    return { preferred, active, explicit: route.packs !== undefined }
  }, [manifest, preferences])
  const [selected, setSelected] = useState(() => selection(initialRoute))
  const applyRoute = useCallback(route => setSelected(selection(route)), [selection])

  function togglePack(pack) {
    const active = packs.map(p => p.id).filter(id => id === pack ? !selected.active.includes(id) : selected.active.includes(id))
    setSelected({ ...selected, active, explicit: false })
    setPreferences(active)
    try { localStorage.setItem(PACK_PREFS, JSON.stringify(active)) } catch { /* The current tab still works. */ }
  }

  return {
    packs,
    activePacks: selected.active,
    preferred: selected.preferred,
    urlPacks: selected.explicit || selected.active.join(',') !== defaults.join(',') ? selected.active : undefined,
    applyRoute,
    togglePack,
  }
}

function initialIndex(manifest) {
  if (!manifest) return { allRows: [], sortedRows: [], queryResult: {}, zeroRecoveries: [], shardErrors: [] }
  const db = { ...manifest, normAffs: [] }
  return {
    db, allRows: [], sortedRows: [], hydrateMs: 0, shardsLoaded: 0, shardErrors: [], engineBackend: 'js', wasmMemoryBytes: 0,
    activeTotal: 0, queryResult: runQueryAndFacets([], createDefaultFilters(), db), lastQueryMs: 0,
    zeroRecoveries: [], analytics: computeAnalytics([], db),
  }
}

export function useIndex(manifest, activePacks, preferred, filters, sortBy, sortDir, library, chart, drawerKey, opening) {
  const [state, setState] = useState(() => initialIndex(manifest))
  const [related, setRelated] = useState(null)
  const [error, setError] = useState('')
  const engine = useRef(null)
  const loader = useRef(null)
  const serial = useRef(0)
  const relatedSerial = useRef(0)
  const rpcSerial = useRef(0)
  const pendingRpc = useRef(new Map())
  const pendingRows = useRef(new Map())
  const byIdRef = useRef([])
  const rowsRef = useRef(state)
  const contextRef = useRef(null)
  const manifestRef = useRef(manifest)
  const remoteMode = useRef(false)
  const resultIds = useRef([])
  const indexById = useRef(new Map())
  const activePacksRef = useRef(activePacks)
  rowsRef.current = state
  manifestRef.current = manifest
  activePacksRef.current = activePacks
  const active = useRef(null)
  const request = useMemo(() => ({ activePacks, filters, sortBy, sortDir, library, chart, opening }),
    [activePacks, filters, sortBy, sortDir, library, chart, opening])

  const rpc = useCallback((type, payload = {}) => new Promise((resolve, reject) => {
    const worker = engine.current
    if (!worker) {
      reject(new Error('Search worker is not ready'))
      return
    }
    const requestId = ++rpcSerial.current
    pendingRpc.current.set(requestId, { resolve, reject })
    worker.postMessage({ type, requestId, ...payload })
  }), [])

  const getRowsByIds = useCallback(async (ids, operation = 'getRows') => {
    if (!remoteMode.current) {
      const byId = byIdRef.current
      const wanted = ids === null ? rowsRef.current.sortedRows : ids.map(id => byId[id])
      return wanted.filter(Boolean).map(row => row.read ? row.read(row.index) : row)
    }
    const result = await rpc(ids === null && operation === 'getRows' ? 'exportRows' : operation, {
      ids,
      activePacks: activePacksRef.current,
    })
    const ctx = contextRef.current
    return (result.rows || []).map(paper => hydrateCorePaper(paper, ctx, manifestRef.current))
  }, [rpc])

  const getPaper = useCallback(async key => {
    if (!remoteMode.current) {
      const rows = rowsRef.current.allRows
      const path = String(key || '').toLowerCase().replaceAll('/', '-')
      const row = rows.find(item => item._doi === String(key || '').toLowerCase()) ||
        rows.find(item => item.doi?.toLowerCase().replaceAll('/', '-') === path)
      return row ? (row.read ? row.read(row.index) : row) : null
    }
    const result = await rpc('getPaper', { key, activePacks: activePacksRef.current })
    return result.paper ? hydrateCorePaper(result.paper, contextRef.current, manifestRef.current) : null
  }, [rpc])

  const getRowAt = useCallback(async index => {
    if (!remoteMode.current) {
      const row = rowsRef.current.sortedRows[index]
      return row ? (row.read ? row.read(row.index) : row) : null
    }
    const id = resultIds.current[index]
    if (id === undefined) return null
    return (await getRowsByIds([id]))[0] || null
  }, [getRowsByIds])
  const rowIndexForId = useCallback(id => indexById.current.get(id) ?? -1, [])

  const loadVisibleRows = useCallback(async (start, end) => {
    if (!remoteMode.current || end < start) return
    const currentRows = rowsRef.current.sortedRows
    const source = active.current
    const ids = []
    for (let index = start; index <= end; index++) {
      const id = resultIds.current[index]
      if (id === undefined || currentRows[index] || pendingRows.current.get(id) === source) continue
      pendingRows.current.set(id, source)
      ids.push(id)
    }
    if (!ids.length) return
    try {
      const fetched = await getRowsByIds(ids)
      const mapped = new Map(fetched.map(row => [row.id, row]))
      setState(previous => {
        if (previous.source !== source) return previous
        const nextRows = previous.sortedRows.slice()
        for (const id of ids) {
          const index = indexById.current.get(id)
          const row = mapped.get(id)
          if (index !== undefined && row) nextRows[index] = row
        }
        return { ...previous, sortedRows: nextRows }
      })
    } finally {
      for (const id of ids) if (pendingRows.current.get(id) === source) pendingRows.current.delete(id)
    }
  }, [getRowsByIds])

  useEffect(() => {
    if (!manifest) return
    const ctx = createHydrationContext(manifest)
    contextRef.current = ctx
    const packByVenue = new Map(manifest.venueMeta.map(meta => [meta.code, meta.pack]))
    const byId = []
    const refs = []
    byIdRef.current = byId
    const started = new Set()
    const decoder = new TextDecoder()
    const abort = new AbortController()
    const remote = location.protocol !== 'file:' && manifest.packIndexes?.length && manifest.wasmAssets?.length
    remoteMode.current = Boolean(remote)
    resultIds.current = []
    indexById.current = new Map()
    pendingRows.current.clear()
    let activeIds = new Set()
    let priorities = new Map()
    let running = 0
    const worker = new SearchWorker()
    engine.current = worker
    const wasmJs = manifest.wasmAssets?.find(asset => asset.file.endsWith('.js'))
    const wasmBinary = manifest.wasmAssets?.find(asset => asset.file.endsWith('.wasm'))
    const pageUrl = location.href.split('#')[0]
    const assetUrl = file => new URL('./' + file, pageUrl).href
    worker.postMessage({
      type: 'init', manifest, baseUrl: pageUrl,
      ...(remote && wasmJs && wasmBinary ? { wasm: { moduleUrl: assetUrl(wasmJs.file), binaryUrl: assetUrl(wasmBinary.file) } } : {}),
    })
    worker.onerror = () => {
      for (const pending of pendingRpc.current.values()) pending.reject(new Error('Search worker failed'))
      pendingRpc.current.clear()
      setError('检索引擎加载失败，请刷新页面。')
    }
    worker.onmessage = ({ data }) => {
      if (data.type === 'rows' || data.type === 'paper') {
        const pending = pendingRpc.current.get(data.requestId)
        if (!pending) return
        pendingRpc.current.delete(data.requestId)
        if (data.error) pending.reject(new Error(data.error))
        else pending.resolve(data)
        return
      }
      if (data.type === 'backend-fallback') {
        return
      }
      if (data.type === 'related') {
        const items = (data.items || []).map(item => item.paper?.venue_id === undefined
          ? item : { ...item, paper: hydrateCorePaper(item.paper, ctx, manifest) })
        if (data.serial === relatedSerial.current) setRelated({ ...data, items })
        return
      }
      if (data.type === 'query-error') {
        if (data.serial === serial.current) setError(data.message || '检索失败。')
        return
      }
      if (data.serial !== serial.current) return
      if (data.type === 'progress') {
        setState(prev => ({ ...prev, openingCount: data.total }))
        return
      }
      const source = active.current
      let sortedRows
      let activeRows
      if (remote) {
        const ids = Array.from(data.ids || [])
        resultIds.current = ids
        indexById.current = new Map(ids.map((id, index) => [id, index]))
        sortedRows = new Array(ids.length)
        activeRows = []
        ctx.normAffs.length = 0
        ctx.normAffNorm.length = 0
        ctx.normAffMap.clear()
        const affCountsByName = data.normAffCountsByName || Object.entries(data.facets?.affiliations || {})
        const normAffCounts = new Int32Array(affCountsByName.length)
        for (let i = 0; i < affCountsByName.length; i++) {
          const [name, count] = affCountsByName[i]
          ctx.normAffMap.set(name, i)
          ctx.normAffs.push(name)
          ctx.normAffNorm.push(normalizeSearchText(name, false))
          normAffCounts[i] = count
        }
        const facets = { ...data.facets, normAffCounts }
        setState(prev => ({
          db: { ...manifest, normAffs: ctx.normAffs },
          allRows: activeRows,
          sortedRows, queryResult: { facets }, lastQueryMs: data.lastQueryMs,
          zeroRecoveries: data.suggestions || [], analytics: data.analytics,
          hydrateMs: Math.round(data.hydrateMs || 0),
          activeTotal: data.activeRows ?? data.total,
          shardsLoaded: data.loaded, shardErrors: data.errors || [], engineBackend: data.backend, source,
          wasmMemoryBytes: data.wasmMemoryBytes || 0,
        }))
        return
      }
      sortedRows = Array.from(data.ids, id => byId[id])
      const normAffCounts = new Int32Array(ctx.normAffs.length)
      for (const [name, count] of data.normAffCountsByName || []) {
        const index = ctx.normAffMap.get(name)
        if (index !== undefined) normAffCounts[index] = count
      }
      const facets = { ...data.facets, normAffCounts }
      const activeRowSet = new Set(source.activePacks)
      activeRows = refs.filter(row => activeRowSet.has(packByVenue.get(row.venue)))
      setState(prev => ({
        db: prev.db.normAffs === ctx.normAffs ? prev.db : { ...manifest, normAffs: ctx.normAffs },
        allRows: activeRows,
        sortedRows, queryResult: { facets }, lastQueryMs: data.lastQueryMs,
        zeroRecoveries: data.suggestions, analytics: data.analytics, hydrateMs: Math.round(data.hydrateMs),
        activeTotal: data.total, shardsLoaded: data.loaded, shardErrors: data.errors, source,
        engineBackend: data.backend,
        wasmMemoryBytes: 0,
      }))
    }

    function schedule() {
      if (abort.signal.aborted) return
      const pending = manifest.shards.filter(meta => activeIds.has(meta.pack) && !started.has(meta.id))
        .sort((a, b) => (priorities.get(b.id) || 0) - (priorities.get(a.id) || 0) || a.priority - b.priority)
      for (const meta of pending) {
        if (running >= 4) break
        started.add(meta.id)
        running++
        load(meta).finally(() => { running--; schedule() })
      }
    }

    async function load(meta) {
      let payload, bytes
      try {
        if (meta.file.endsWith('.json')) {
          const response = await fetch('./' + meta.file, {
            signal: abort.signal, priority: priorities.has(meta.id) ? 'high' : 'low',
          })
          if (!response.ok) throw Error(meta.id)
          bytes = await response.arrayBuffer()
          // Give input and paint a chance before decoding a large cached response.
          if (globalThis.scheduler?.yield) await globalThis.scheduler.yield()
          else await new Promise(resolve => setTimeout(resolve, 0))
          payload = JSON.parse(decoder.decode(bytes))
        } else payload = await loadShardScript(meta)
        if (abort.signal.aborted) return
        if (!shardMatches(meta, payload)) throw Error(meta.id)
        for (const row of hydrateShard(payload, ctx, true)) {
          byId[row.id] = row
          refs.push(row)
        }
      } catch {
        payload = null
        bytes = null
      }
      // Transfer the original HTTP buffer instead of cloning nested arrays.
      if (!abort.signal.aborted) worker.postMessage({
        type: 'shard', id: meta.id, pack: meta.pack, priority: priorities.has(meta.id),
        ...(bytes ? { bytes } : { payload }),
      }, bytes ? [bytes] : [])
    }

    loader.current = (packs, preferred) => {
      activeIds = new Set(packs)
      priorities = preferred
      if (!remote) schedule()
    }
    return () => {
      abort.abort()
      worker.terminate()
      engine.current = null
      loader.current = null
      for (const pending of pendingRpc.current.values()) pending.reject(new Error('Search worker stopped'))
      pendingRpc.current.clear()
      remoteMode.current = false
    }
  }, [manifest])

  useEffect(() => {
    active.current = request
    engine.current?.postMessage({ type: 'query', serial: ++serial.current, ...request })
  }, [manifest, request])

  useEffect(() => {
    loader.current?.(activePacks, preferred)
  }, [manifest, activePacks, preferred])

  useEffect(() => {
    const serial = ++relatedSerial.current
    if (drawerKey) engine.current?.postMessage({ type: 'related', key: drawerKey, serial, activePacks })
  }, [manifest, drawerKey, activePacks, state.shardsLoaded])

  const samePacks = state.source?.activePacks === activePacks
  return { ...state, error,
    related: related && related.key === drawerKey && related.serial === relatedSerial.current ? related.items : [],
    busy: state.source !== request,
    shardsLoaded: samePacks ? state.shardsLoaded : 0,
    shardErrors: samePacks ? state.shardErrors : [],
    shardsTotal: manifest?.shards.filter(meta => activePacks.includes(meta.pack)).length || 0,
    remoteMode: remoteMode.current,
    loadVisibleRows,
    getRowsByIds,
    getPaper,
    getRowAt,
    rowIndexForId,
  }
}
