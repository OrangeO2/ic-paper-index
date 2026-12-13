import { useEffect, useMemo, useRef, useState } from 'react'
import SearchWorker from './search.worker.js?worker&inline'
import {
  createHydrationContext, hydrateShard, loadShardScript, runQueryAndFacets, computeAnalytics,
  createDefaultFilters, VENUE_ALIAS_MAP,
} from './paperEngine.js'

function preferredSources(route, manifest) {
  const { filters, paper } = route
  const tokens = filters.query.toLowerCase().split(/[\s()|]+/).map(s => s.replace(/^(venue|v):/, ''))
  const key = (paper || filters.papers[0] || filters.query).toLowerCase()
  return new Set(manifest.venues.filter(venue => filters.venues.includes(venue) ||
    VENUE_ALIAS_MAP[venue]?.some(alias => tokens.includes(alias) || key.includes('/' + alias.replaceAll('-', '')) ||
      key.startsWith('agenda:' + alias + ':'))))
}

function initialIndex(manifest) {
  if (!manifest) return { allRows: [], sortedRows: [], queryResult: {}, zeroRecoveries: [], shardErrors: [] }
  const db = { ...manifest, normAffs: [] }
  return {
    db, allRows: [], sortedRows: [], hydrateMs: 0, shardsLoaded: 0, shardErrors: [],
    queryResult: runQueryAndFacets([], createDefaultFilters(), db), lastQueryMs: 0,
    zeroRecoveries: [], analytics: computeAnalytics([], db),
  }
}

export function useIndex(manifest, route, filters, sortBy, sortDir, library, chart, drawerKey, opening) {
  const [state, setState] = useState(() => initialIndex(manifest))
  const [related, setRelated] = useState(null)
  const [error, setError] = useState('')
  const engine = useRef(null)
  const serial = useRef(0)
  const active = useRef(null)
  const request = useMemo(() => ({ filters, sortBy, sortDir, library, chart, opening }),
    [filters, sortBy, sortDir, library, chart, opening])

  useEffect(() => {
    if (!manifest) return
    const ctx = createHydrationContext(manifest)
    const preferred = preferredSources(route, manifest)
    const shards = [...manifest.shards].sort((a, b) => Number(preferred.has(b.venue)) -
      Number(preferred.has(a.venue)) || a.priority - b.priority)
    const refs = []
    let cancelled = false
    let cursor = 0
    const worker = new SearchWorker()
    engine.current = worker
    worker.postMessage({ type: 'init', manifest })
    worker.onerror = () => setError('检索引擎加载失败，请刷新页面。')
    worker.onmessage = ({ data }) => {
      if (cancelled) return
      if (data.type === 'related') { setRelated(data); return }
      if (data.serial !== serial.current) return
      if (data.type === 'progress') {
        setState(prev => ({ ...prev, openingCount: data.total }))
        return
      }
      const source = active.current
      const sortedRows = Array.from(data.ids, id => refs[id])
      setState(prev => {
        const grew = prev.allRows.length !== data.total
        return {
          db: grew ? { ...manifest, normAffs: ctx.normAffs.slice(0, data.facets.normAffCounts.length) } : prev.db,
          allRows: grew ? refs.slice(0, data.total) : prev.allRows,
          sortedRows, queryResult: { facets: data.facets }, lastQueryMs: data.lastQueryMs,
          zeroRecoveries: data.suggestions, analytics: data.analytics, hydrateMs: Math.round(data.hydrateMs),
          shardsLoaded: data.loaded, shardErrors: data.errors, source,
        }
      })
    }

    async function load() {
      while (!cancelled && cursor < shards.length) {
        const meta = shards[cursor++]
        let payload, bytes
        try {
          if (meta.file?.endsWith('.json')) {
            const response = await fetch('./' + meta.file + '?v=' + encodeURIComponent(manifest.generatedAt), {
              priority: preferred.has(meta.venue) ? 'high' : 'low',
            })
            if (!response.ok) throw Error(meta.id)
            bytes = await response.arrayBuffer()
            if (cancelled) return
            // Keep input and paint responsive when many cached volumes arrive together.
            if (globalThis.scheduler?.yield) await globalThis.scheduler.yield()
            else await new Promise(resolve => setTimeout(resolve, 0))
            payload = JSON.parse(new TextDecoder().decode(bytes))
          } else {
            payload = await loadShardScript(meta)
          }
          if (cancelled) return
          if (payload?.venue !== meta.venue || payload?.rows?.length !== meta.count) throw Error(meta.id)
          for (const row of hydrateShard(payload, ctx, true)) refs.push(row)
        } catch {
          payload = null
          bytes = null
        }
        // Transfer the original HTTP buffer instead of cloning thousands of nested arrays.
        if (!cancelled) worker.postMessage({
          type: 'shard', id: meta.id, priority: preferred.has(meta.venue),
          ...(bytes ? { bytes } : { payload }),
        }, bytes ? [bytes] : [])
      }
    }
    // Let the browser schedule same-origin HTTP/2 streams. Local scripts still load in small groups.
    const slots = shards.some(meta => meta.file?.endsWith('.json')) ? shards.length : 4
    for (let i = 0; i < slots; i++) load()
    return () => {
      cancelled = true
      worker.terminate()
      engine.current = null
    }
  }, [manifest, route])

  useEffect(() => {
    active.current = request
    engine.current?.postMessage({ type: 'query', serial: ++serial.current, ...request })
  }, [request])

  useEffect(() => {
    if (drawerKey && state.shardsLoaded) engine.current?.postMessage({ type: 'related', key: drawerKey })
  }, [drawerKey, state.shardsLoaded])

  return { ...state, related: related && related.key === drawerKey ? related.items : [], error,
    busy: state.source !== request, shardsTotal: manifest?.shards.length || 0 }
}
