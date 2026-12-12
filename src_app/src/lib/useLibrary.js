import { useCallback, useEffect, useRef, useState } from 'react'
import { createEmptyUserStore, loadUserStore } from './paperEngine.js'

const fields = ['bookmarks', 'status', 'folders', 'notes', 'noteCopies']
const name = 'ic-paper-index-library'

function changes(before, after) {
  const edits = []
  const write = (key, old, value) => {
    if (old !== value) edits.push({ key, old, value })
  }
  function compare(prefix, a, b) {
    if (a === b) return
    for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) write([...prefix, id], a[id], b[id])
  }
  for (const field of ['density', 'stripExpanded']) write([field], before[field], after[field])
  for (const field of fields) compare([field], before[field], after[field])
  if (before.metrics !== after.metrics) {
    for (const id of new Set([...Object.keys(before.metrics), ...Object.keys(after.metrics)])) {
      compare(['metrics', id], before.metrics[id] || {}, after.metrics[id] || {})
    }
  }
  if (before.searches !== after.searches) {
    const byQuery = list => Object.fromEntries(list.map(s => [s.hash, s.name]))
    compare(['searches'], byQuery(before.searches), byQuery(after.searches))
  }
  return edits
}

function apply(store, { key: [field, id, column], value }) {
  if (field === 'searches') store.searches.push({ hash: id, name: value })
  else if (field === 'metrics') (store.metrics[id] ||= {})[column] = value
  else if (id === undefined) store[field] = value
  else store[field][id] = value
}

function openLibrary() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1)
    request.onupgradeneeded = () => {
      const target = request.result.createObjectStore('library', { keyPath: 'key' })
      // The old JSON is left intact. Only the database creation transaction imports it.
      const legacy = loadUserStore()
      for (const { key, value } of changes(createEmptyUserStore(), legacy)) target.put({ key, value })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function persist(db, edits) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('library', 'readwrite')
    const table = tx.objectStore('library')
    let conflict = false
    for (const { key, old, value } of edits) {
      if (key[0] === 'notes') {
        const read = table.get(key)
        read.onsuccess = () => {
          const saved = read.result?.value
          if (!saved || saved === old || saved === value) return
          conflict = true
          const copiesKey = ['noteCopies', key[1]]
          const copies = table.get(copiesKey)
          copies.onsuccess = () => {
            const list = copies.result?.value || []
            table.put({ key: copiesKey, value: [...new Set([...list, saved])] })
          }
        }
      }
      if (value === undefined) table.delete(key)
      else table.put({ key, value })
    }
    tx.oncomplete = () => resolve(conflict)
    tx.onabort = () => reject(tx.error)
  })
}

export function useLibrary() {
  const [library, render] = useState(createEmptyUserStore)
  const [saveFailed, setFailed] = useState(false)
  const current = useRef(library)
  const sync = useRef(null)

  useEffect(() => {
    let closed = false
    let pending = 0
    let revision = 0
    let stale = true
    let failed = false
    const opening = openLibrary()
    const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(name) : null

    function fail() {
      failed = true
      if (!closed) setFailed(true)
    }
    const editing = () => document.activeElement?.matches('.ex-drawer-note, .ex-cell input')
    async function refresh() {
      const db = await opening
      if (closed || failed || pending || !stale) return
      // Keep the current editor's base value until blur, so simultaneous drafts can be detected.
      if (editing()) return
      const ticket = ++revision
      const read = db.transaction('library').objectStore('library').getAll()
      read.onerror = fail
      read.onsuccess = () => {
        // Focus can enter an editor while the IndexedDB request is in flight.
        if (closed || failed || ticket !== revision || editing()) return
        const next = createEmptyUserStore()
        for (const item of read.result) apply(next, item)
        stale = false
        current.current = next
        render(next)
      }
    }
    const reload = () => { stale = true; refresh().catch(fail) }
    const afterEdit = () => { if (stale) refresh().catch(fail) }
    if (channel) channel.onmessage = reload
    window.addEventListener('focus', reload)
    window.addEventListener('pageshow', reload)
    document.addEventListener('focusout', afterEdit)
    sync.current = async edits => {
      pending++
      revision++
      try {
        const conflict = await persist(await opening, edits)
        if (conflict) stale = true
        if (!closed) channel?.postMessage('changed')
      } catch { fail() }
      finally {
        pending--
        afterEdit()
      }
    }
    refresh().catch(() => {
      if (!closed && !pending) render(current.current = loadUserStore())
      fail()
    })
    return () => {
      closed = true
      channel?.close()
      opening.then(db => db.close(), () => {})
      window.removeEventListener('focus', reload)
      window.removeEventListener('pageshow', reload)
      document.removeEventListener('focusout', afterEdit)
    }
  }, [])

  const update = useCallback(change => {
    const next = change(current.current)
    const edits = changes(current.current, next)
    if (!edits.length) return
    current.current = next
    render(next)
    sync.current(edits)
  }, [])
  return [library, update, saveFailed]
}
