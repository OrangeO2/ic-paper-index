import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import SearchWorker from './search.worker.js?worker&inline'
import {
  createHydrationContext, hydrateShard, loadShardScript, shardMatches, runQueryAndFacets,
  computeAnalytics, createDefaultFilters,
} from './paperEngine.js'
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
    db, allRows: [], sortedRows: [], hydrateMs: 0, shardsLoaded: 0, shardErrors: [],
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
  const active = useRef(null)
  const request = useMemo(() => ({ activePacks, filters, sortBy, sortDir, library, chart, opening }),
    [activePacks, filters, sortBy, sortDir, library, chart, opening])

  useEffect(() => {
    if (!manifest) return
    const ctx = createHydrationContext(manifest)
    const packByVenue = new Map(manifest.venueMeta.map(meta => [meta.code, meta.pack]))
    const byId = []
    const refs = []
    const started = new Set()
    const decoder = new TextDecoder()
    const abort = new AbortController()
    let activeIds = new Set()
    let priorities = new Map()
    let running = 0
    const worker = new SearchWorker()
    engine.current = worker
    worker.postMessage({ type: 'init', manifest })
    worker.onerror = () => setError('检索引擎加载失败，请刷新页面。')
    worker.onmessage = ({ data }) => {
      if (data.type === 'related') {
        if (data.serial === relatedSerial.current) setRelated(data)
        return
      }
      if (data.serial !== serial.current) return
      if (data.type === 'progress') {
        setState(prev => ({ ...prev, openingCount: data.total }))
        return
      }
      const source = active.current
      const sortedRows = Array.from(data.ids, id => byId[id])
      const normAffCounts = new Int32Array(ctx.normAffs.length)
      for (const [name, count] of data.normAffCountsByName) {
        const index = ctx.normAffMap.get(name)
        if (index !== undefined) normAffCounts[index] = count
      }
      const facets = { ...data.facets, normAffCounts }
      const activeRowSet = new Set(source.activePacks)
      const activeRows = refs.filter(row => activeRowSet.has(packByVenue.get(row.venue)))
      setState(prev => ({
        db: prev.db.normAffs === ctx.normAffs ? prev.db : { ...manifest, normAffs: ctx.normAffs },
        allRows: activeRows,
        sortedRows, queryResult: { facets }, lastQueryMs: data.lastQueryMs,
        zeroRecoveries: data.suggestions, analytics: data.analytics, hydrateMs: Math.round(data.hydrateMs),
        activeTotal: data.total, shardsLoaded: data.loaded, shardErrors: data.errors, source,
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
      schedule()
    }
    return () => {
      abort.abort()
      worker.terminate()
      engine.current = null
      loader.current = null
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
    shardsTotal: manifest?.shards.filter(meta => activePacks.includes(meta.pack)).length || 0 }
}
