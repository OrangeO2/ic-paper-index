import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { DetailDrawer } from './components/DetailDrawer.jsx'
import { ErrorBoundary } from './components/ErrorBoundary.jsx'
import { InsightsView } from './components/InsightsView.jsx'
import { ShortcutsModal } from './components/ShortcutsModal.jsx'
import { VirtualPaperList } from './components/VirtualPaperList.jsx'
import {
  QUICK_PRESETS,
  SEARCH_SCOPES,
  SORT_OPTIONS,
  TOPIC_DISPLAY_ORDER,
  TOPIC_META,
  applyPresetToggle,
  computeAnalytics,
  computeZeroResultRecoveries,
  countActiveFilters,
  createDefaultFilters,
  downloadBlob,
  escapeBibTeX,
  exportUserBackup,
  formatDocTypeLabel,
  formatVolTypeLabel,
  getSavedStats,
  hydrateDB,
  isPresetActive,
  loadUserStore,
  makeTimestampSlug,
  paperToBibTeX,
  parseQuery,
  parseUserBackup,
  runQueryAndFacets,
  saveUserStore,
  sortPapers,
  toBibTeX,
  toCSV,
  toIEEECitation,
  toJSON,
} from './lib/paperEngine.js'
import {
  BarChartDiagram,
  CMSFilterTabs,
  DAKOTA_COMPONENT_IDS,
  DotGridBackground,
  DownloadPicker,
  EXCLUDED_DAKOTA_IDS,
  MorphingDockNavbar,
  MultiSelectCombobox,
  RangeNavigator,
  SmartToggleSwitch,
  StatsSection,
  TypewriterSearch,
  copyTextToClipboard,
} from './vendor_dakota/index.js'

const PRESET_NON_ALL = QUICK_PRESETS.filter((p) => p.kind !== 'reset')
const ALL_VENUES = ['ISSCC', 'CICC', 'JSSC']
const NON_TECH_TOPIC = '编辑部/索引/更正/评论'
const YEARS_2000_2026 = Array.from({ length: 27 }, (_, i) => 2000 + i)
const SEARCH_PHRASES = [
  '(buck OR boost) 28nm',
  'delta-sigma ADC',
  'author:Makinwa year:2020-2026',
  '65nm active rectifier',
  'aff:KAIST proc:28nm',
]
const EXCLUDED_AFF_COMBO = new Set(['', '未获取', '无署名（编辑部）'])

function readInitialRoute() {
  try {
    const h = (window.location.hash || '').replace(/^#/, '')
    const p = new URLSearchParams(h).get('tab')
    if (p === 'tutorials') return { tab: 'explore', tutorialOnly: true }
    if (p === 'explore' || p === 'insights' || p === 'saved') return { tab: p, tutorialOnly: false }
  } catch {
    // ignore
  }
  return { tab: 'explore', tutorialOnly: false }
}

export default function App() {
  const db = typeof window !== 'undefined' ? window.PAPERS_DB : null
  const { allRows, hydrateMs } = useMemo(() => {
    if (!db) return { allRows: [], hydrateMs: 0 }
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0
    const hydrated = hydrateDB(db)
    const t1 = typeof performance !== 'undefined' ? performance.now() : 0
    return { allRows: hydrated, hydrateMs: +(t1 - t0).toFixed(2) }
  }, [db])

  const [filters, setFilters] = useState(() => {
    const init = readInitialRoute()
    return {
      ...createDefaultFilters(),
      tab: init.tab,
      tutorialOnly: init.tutorialOnly,
    }
  })
  const [userStore, setUserStore] = useState(loadUserStore)
  const [showMoreFilters, setShowMoreFilters] = useState(false)
  const [stripChartDim, setStripChartDim] = useState('topic') // 'topic' | 'aff'
  const [expandedIds, setExpandedIds] = useState(() => new Set())
  const [selectedIds, setSelectedIds] = useState(() => new Set())
  const [focusedIndex, setFocusedIndex] = useState(-1)
  const [drawerPaperId, setDrawerPaperId] = useState(null)
  const [showShortcuts, setShowShortcuts] = useState(false)
  const [toastMsg, setToastMsg] = useState('')
  const [yearDraft, setYearDraft] = useState(() => [2000, 2026])

  const searchInputRef = useRef(null)
  const listRef = useRef(null)
  const restoreInputRef = useRef(null)
  const toastTimerRef = useRef(null)
  const hadQueryRef = useRef(false)
  const savedNonQuerySortRef = useRef({ sortBy: 'year', sortDir: 'desc' })
  const manualSortDuringQueryRef = useRef(false)

  const showToast = useCallback((msg) => {
    setToastMsg(msg)
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    toastTimerRef.current = setTimeout(() => setToastMsg(''), 2200)
  }, [])

  // Persist user preferences, bookmarks, status, and notes to localStorage
  useEffect(() => {
    saveUserStore(userStore)
  }, [userStore])

  // Keep numeric year inputs synced when brush updates filters.yearRange
  useEffect(() => {
    setYearDraft([filters.yearRange[0], filters.yearRange[1]])
  }, [filters.yearRange])

  // Auto-switch sort to `相关度` when a search query begins; restore prior sort when cleared.
  const hasQueryText = filters.query.trim().length > 0
  useEffect(() => {
    if (hasQueryText && !hadQueryRef.current) {
      manualSortDuringQueryRef.current = false
      setFilters((prev) => {
        if (prev.sortBy !== 'relevance') {
          savedNonQuerySortRef.current = { sortBy: prev.sortBy, sortDir: prev.sortDir }
        }
        return prev.sortBy === 'relevance' ? prev : { ...prev, sortBy: 'relevance', sortDir: 'desc' }
      })
    } else if (!hasQueryText && hadQueryRef.current) {
      manualSortDuringQueryRef.current = false
      const prevSort = savedNonQuerySortRef.current || { sortBy: 'year', sortDir: 'desc' }
      setFilters((prev) =>
        prev.sortBy === prevSort.sortBy && prev.sortDir === prevSort.sortDir
          ? prev
          : { ...prev, sortBy: prevSort.sortBy, sortDir: prevSort.sortDir }
      )
    }
    hadQueryRef.current = hasQueryText
  }, [hasQueryText])

  // Respond to external hash route jumps (#tab=explore|insights|saved; #tab=tutorials -> explore + tutorialOnly)
  useEffect(() => {
    const onHash = () => {
      const next = readInitialRoute()
      setFilters((prev) => {
        if (next.tutorialOnly) {
          if (prev.tab === 'explore' && prev.tutorialOnly && !prev.eaOnly) return prev
          return { ...prev, tab: 'explore', tutorialOnly: true, eaOnly: false }
        }
        return prev.tab === next.tab ? prev : { ...prev, tab: next.tab }
      })
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  // Single-pass query + disjunctive facets + relevance ranking (with timing telemetry)
  const parsedQuery = useMemo(
    () => parseQuery(filters.query, filters.isRegex),
    [filters.query, filters.isRegex]
  )

  const effectiveSortBy =
    hasQueryText && !hadQueryRef.current && !manualSortDuringQueryRef.current
      ? 'relevance'
      : !hasQueryText && filters.sortBy === 'relevance'
      ? (savedNonQuerySortRef.current?.sortBy || 'year')
      : filters.sortBy

  const effectiveSortDir =
    effectiveSortBy === 'relevance'
      ? 'desc'
      : !hasQueryText && filters.sortBy === 'relevance'
      ? (savedNonQuerySortRef.current?.sortDir || 'desc')
      : filters.sortDir

  const { queryResult, sortedRows, lastQueryMs } = useMemo(() => {
    if (!db) return { queryResult: { rows: [], facets: null }, sortedRows: [], lastQueryMs: 0 }
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0
    const qr = runQueryAndFacets(allRows, filters, db, userStore, parsedQuery)
    const sr = sortPapers(qr.rows, effectiveSortBy, effectiveSortDir, parsedQuery, filters.scope)
    const t1 = typeof performance !== 'undefined' ? performance.now() : 0
    return { queryResult: qr, sortedRows: sr, lastQueryMs: +(t1 - t0).toFixed(2) }
  }, [allRows, filters, db, userStore, parsedQuery, effectiveSortBy, effectiveSortDir])

  const zeroRecoveries = useMemo(() => {
    if (!db || sortedRows.length > 0) return []
    return computeZeroResultRecoveries(allRows, filters, userStore, parsedQuery)
  }, [db, sortedRows.length, allRows, filters, userStore, parsedQuery])

  const analytics = useMemo(() => {
    if (!db) return null
    return computeAnalytics(queryResult.rows, db)
  }, [queryResult.rows, db])

  const savedStats = useMemo(() => getSavedStats(userStore), [userStore])
  const activeFilterCount = useMemo(() => countActiveFilters(filters), [filters])

  const baseTotal = filters.hideNonTech
    ? (db?.meta?.technicalTotal ?? 17471)
    : (db?.meta?.total ?? 17923)

  // Keep drawer index in sync with current sortedRows
  const drawerIndex = useMemo(() => {
    if (drawerPaperId === null) return -1
    return sortedRows.findIndex((p) => p.id === drawerPaperId)
  }, [sortedRows, drawerPaperId])

  const drawerPaper = useMemo(() => {
    if (drawerPaperId === null) return null
    if (drawerIndex >= 0) return sortedRows[drawerIndex]
    return allRows[drawerPaperId] || null
  }, [drawerPaperId, drawerIndex, sortedRows, allRows])

  // Expose lightweight read-only diagnostic handle for QA & verification
  useEffect(() => {
    window.__EXPLORER_DIAG__ = {
      version: '2.1.0',
      corpusTotal: allRows.length,
      filteredCount: sortedRows.length,
      hydrateMs,
      lastQueryMs,
      hideNonTech: filters.hideNonTech,
      tutorialOnly: filters.tutorialOnly,
      venues: filters.venues,
      sortBy: effectiveSortBy,
      sortDir: effectiveSortDir,
      tab: filters.tab,
      yearRange: filters.yearRange,
      query: filters.query,
      scope: filters.scope,
      isRegex: filters.isRegex,
      regexValid: parsedQuery.valid,
      queryNotice: parsedQuery.notice || null,
      recoveryCount: zeroRecoveries.length,
      savedTotal: savedStats.total,
      dakotaComponents: DAKOTA_COMPONENT_IDS,
      excludedComponents: EXCLUDED_DAKOTA_IDS,
      helpers: {
        toCSV: (rows) => toCSV(rows || sortedRows, userStore),
        toBibTeX: (rows) => toBibTeX(rows || sortedRows),
        toJSON: (rows) => toJSON(rows || sortedRows, userStore),
        toIEEECitation,
        escapeBibTeX,
        getFilteredRows: () => sortedRows,
        getAllRows: () => allRows,
      },
    }
  }, [
    allRows, sortedRows, hydrateMs, lastQueryMs, filters,
    effectiveSortBy, effectiveSortDir, parsedQuery.valid, parsedQuery.notice,
    zeroRecoveries.length, savedStats.total, userStore,
  ])

  /* ---------- Filter & User Store Handlers ---------- */
  const setTab = useCallback((nextTab) => {
    if (nextTab === 'tutorials') {
      setFilters((prev) => ({
        ...prev,
        tab: 'explore',
        tutorialOnly: true,
        eaOnly: false,
      }))
      setFocusedIndex(-1)
      try {
        window.location.hash = 'tab=explore'
      } catch {
        // ignore
      }
      window.scrollTo({ top: 0, behavior: 'auto' })
      return
    }
    const target = nextTab === 'insights' || nextTab === 'saved' ? nextTab : 'explore'
    setFilters((prev) => ({
      ...prev,
      tab: target,
    }))
    setFocusedIndex(-1)
    try {
      window.location.hash = `tab=${target}`
    } catch {
      // ignore
    }
    window.scrollTo({ top: 0, behavior: 'auto' })
  }, [])

  const resetAllFilters = useCallback(() => {
    hadQueryRef.current = false
    manualSortDuringQueryRef.current = false
    savedNonQuerySortRef.current = { sortBy: 'year', sortDir: 'desc' }
    setFilters((prev) => ({
      ...createDefaultFilters(),
      tab: prev.tab,
    }))
    setSelectedIds(new Set())
    setExpandedIds(new Set())
    setFocusedIndex(-1)
  }, [])

  const toggleVenue = useCallback((val) => {
    if (val === 'MULTI') return
    setFilters((prev) => ({
      ...prev,
      venues: val === 'ALL' ? [] : [val],
    }))
  }, [])

  const toggleMultiVenue = useCallback((venueCode) => {
    setFilters((prev) => {
      const has = prev.venues.includes(venueCode)
      const rawNext = has
        ? prev.venues.filter((x) => x !== venueCode)
        : [...prev.venues, venueCode]
      const ordered = ALL_VENUES.filter((v) => rawNext.includes(v))
      // Selecting all 3 venues equals no restriction ("全部")
      return {
        ...prev,
        venues: ordered.length === ALL_VENUES.length ? [] : ordered,
      }
    })
  }, [])

  const toggleTopic = useCallback((topicName) => {
    const turningOnNonTech =
      topicName === NON_TECH_TOPIC &&
      !filters.topics.includes(topicName) &&
      filters.hideNonTech
    setFilters((prev) => {
      const has = prev.topics.includes(topicName)
      const nextTopics = has
        ? prev.topics.filter((t) => t !== topicName)
        : [...prev.topics, topicName]
      return {
        ...prev,
        topics: nextTopics,
        hideNonTech: !has && topicName === NON_TECH_TOPIC && prev.hideNonTech ? false : prev.hideNonTech,
      }
    })
    if (turningOnNonTech) showToast('已自动显示社论与勘误条目')
  }, [filters.topics, filters.hideNonTech, showToast])

  const toggleDocType = useCallback((dt) => {
    const nonTech = db?.meta?.nonTechnicalDocTypes || []
    const willAdd = !filters.docTypes.includes(dt)
    const autoShowNonTech = willAdd && nonTech.includes(dt) && filters.hideNonTech
    const autoClearEa = willAdd && dt === 'Tutorial / Short Course' && filters.eaOnly
    setFilters((prev) => {
      const has = prev.docTypes.includes(dt)
      const next = has ? prev.docTypes.filter((x) => x !== dt) : [...prev.docTypes, dt]
      const picksNonTech = next.some((x) => nonTech.includes(x))
      const picksTutorial = !has && dt === 'Tutorial / Short Course'
      return {
        ...prev,
        docTypes: next,
        hideNonTech: picksNonTech ? false : prev.hideNonTech,
        eaOnly: picksTutorial && prev.eaOnly ? false : prev.eaOnly,
      }
    })
    if (autoShowNonTech) showToast('已自动显示社论与勘误条目')
    else if (autoClearEa) showToast('已自动取消 Early Access 限制')
  }, [db, filters.docTypes, filters.hideNonTech, filters.eaOnly, showToast])

  const handleTogglePreset = useCallback((presetId) => {
    if (presetId === null || presetId === 'all') {
      setFilters((prev) => applyPresetToggle(prev, 'all'))
      return
    }
    setFilters((prev) => applyPresetToggle(prev, presetId))
  }, [])

  const handleChangeYearRange = useCallback((nextRange) => {
    const a = Math.max(2000, Math.min(2026, Math.round(nextRange[0])))
    const b = Math.max(2000, Math.min(2026, Math.round(nextRange[1])))
    const lo = Math.min(a, b)
    const hi = Math.max(a, b)
    setFilters((prev) =>
      prev.yearRange[0] === lo && prev.yearRange[1] === hi
        ? prev
        : { ...prev, yearRange: [lo, hi] }
    )
  }, [])

  const handleToggleBookmark = useCallback((doi) => {
    if (!doi) return
    setUserStore((prev) => {
      const nextBm = { ...prev.bookmarks }
      const turningOn = !nextBm[doi]
      if (turningOn) nextBm[doi] = true
      else delete nextBm[doi]
      showToast(turningOn ? '已加入收藏' : '已取消收藏')
      return { ...prev, bookmarks: nextBm }
    })
  }, [showToast])

  const handleSetStatus = useCallback((doi, status) => {
    if (!doi) return
    setUserStore((prev) => {
      const nextSt = { ...prev.status }
      if (!status || status === 'unread') delete nextSt[doi]
      else nextSt[doi] = status
      return { ...prev, status: nextSt }
    })
  }, [])

  const handleSetNote = useCallback((doi, noteText) => {
    if (!doi) return
    setUserStore((prev) => {
      const nextNotes = { ...prev.notes }
      if (!noteText) delete nextNotes[doi]
      else nextNotes[doi] = noteText
      return { ...prev, notes: nextNotes }
    })
  }, [])

  const handleToggleExpand = useCallback((paperId) => {
    setExpandedIds((prev) => {
      const next = new Set(prev)
      if (next.has(paperId)) next.delete(paperId)
      else next.add(paperId)
      return next
    })
  }, [])

  const handleToggleSelect = useCallback((paperId, checked) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (checked) next.add(paperId)
      else next.delete(paperId)
      return next
    })
  }, [])

  const handleOpenDetail = useCallback((paper, idx) => {
    setDrawerPaperId(paper.id)
    if (typeof idx === 'number' && idx >= 0) setFocusedIndex(idx)
  }, [])

  /* ---------- Cross-filter helpers (from row / drawer / charts) ---------- */
  const filterByAuthor = useCallback((au) => {
    setFilters((prev) => ({
      ...prev,
      tab: prev.tab === 'insights' ? 'explore' : prev.tab,
      author: prev.author === au ? null : au,
    }))
  }, [])

  const filterByAff = useCallback((aff) => {
    setFilters((prev) => ({
      ...prev,
      tab: prev.tab === 'insights' ? 'explore' : prev.tab,
      normAffs: prev.normAffs.includes(aff)
        ? prev.normAffs.filter((x) => x !== aff)
        : [...prev.normAffs, aff],
    }))
  }, [])

  const filterByTopic = useCallback((topic) => {
    const turningOnNonTech =
      topic === NON_TECH_TOPIC &&
      !filters.topics.includes(topic) &&
      filters.hideNonTech
    setFilters((prev) => {
      const has = prev.topics.includes(topic)
      return {
        ...prev,
        topics: has
          ? prev.topics.filter((x) => x !== topic)
          : [...prev.topics, topic],
        hideNonTech: !has && topic === NON_TECH_TOPIC && prev.hideNonTech ? false : prev.hideNonTech,
      }
    })
    if (turningOnNonTech) showToast('已自动显示社论与勘误条目')
  }, [filters.topics, filters.hideNonTech, showToast])

  const filterBySubtag = useCallback((st) => {
    setFilters((prev) => ({
      ...prev,
      tab: prev.tab === 'insights' ? 'explore' : prev.tab,
      subtags: prev.subtags.includes(st)
        ? prev.subtags.filter((x) => x !== st)
        : [...prev.subtags, st],
    }))
  }, [])

  const filterByProc = useCallback((pr) => {
    setFilters((prev) => ({
      ...prev,
      tab: prev.tab === 'insights' ? 'explore' : prev.tab,
      procs: prev.procs.includes(pr)
        ? prev.procs.filter((x) => x !== pr)
        : [...prev.procs, pr],
    }))
  }, [])

  const handleSelectHeatmapCell = useCallback((topicId, year) => {
    const autoShowNonTech =
      topicId === NON_TECH_TOPIC &&
      filters.hideNonTech &&
      !(
        filters.topics.length === 1 &&
        filters.topics[0] === topicId &&
        filters.yearRange[0] === year &&
        filters.yearRange[1] === year
      )
    setFilters((prev) => {
      const same =
        prev.topics.length === 1 &&
        prev.topics[0] === topicId &&
        prev.yearRange[0] === year &&
        prev.yearRange[1] === year
      return same
        ? { ...prev, topics: [], yearRange: [2000, 2026] }
        : {
            ...prev,
            topics: [topicId],
            yearRange: [year, year],
            hideNonTech: topicId === NON_TECH_TOPIC && prev.hideNonTech ? false : prev.hideNonTech,
          }
    })
    if (autoShowNonTech) showToast('已自动显示社论与勘误条目')
  }, [filters.hideNonTech, filters.topics, filters.yearRange, showToast])

  const handleSelectVenueYear = useCallback((year, venueKey) => {
    setFilters((prev) => {
      const vValid = venueKey === 'ISSCC' || venueKey === 'CICC' || venueKey === 'JSSC'
      const same =
        prev.yearRange[0] === year &&
        prev.yearRange[1] === year &&
        (!vValid || (prev.venues.length === 1 && prev.venues[0] === venueKey))
      if (same) return { ...prev, yearRange: [2000, 2026], venues: [] }
      return {
        ...prev,
        yearRange: [year, year],
        venues: vValid ? [venueKey] : prev.venues,
      }
    })
  }, [])

  const handleSelectRankItem = useCallback((dim, label) => {
    if (dim === 'aff') filterByAff(label)
    else if (dim === 'author') filterByAuthor(label)
    else if (dim === 'subtag') filterBySubtag(label)
    else if (dim === 'proc') filterByProc(label)
    setTab('explore')
  }, [filterByAff, filterByAuthor, filterBySubtag, filterByProc, setTab])

  /* ---------- Exports & Backup / Restore ---------- */
  const getExportTarget = useCallback(() => {
    if (selectedIds.size > 0) {
      const picked = sortedRows.filter((p) => selectedIds.has(p.id))
      if (picked.length > 0) return { rows: picked, tag: `selected_${picked.length}` }
    }
    return { rows: sortedRows, tag: `${filters.tab}_${sortedRows.length}` }
  }, [selectedIds, sortedRows, filters.tab])

  const handleExportCSV = useCallback(() => {
    const { rows, tag } = getExportTarget()
    if (!rows.length) { showToast('当前无可导出记录'); return }
    const csv = toCSV(rows, userStore)
    downloadBlob(csv, `ieee_ssc_${tag}_${makeTimestampSlug()}.csv`, 'text/csv;charset=utf-8')
    showToast(`已导出 ${rows.length.toLocaleString()} 条 CSV（UTF-8 BOM）`)
  }, [getExportTarget, userStore, showToast])

  const handleExportBib = useCallback(() => {
    const { rows, tag } = getExportTarget()
    if (!rows.length) { showToast('当前无可导出记录'); return }
    const bib = toBibTeX(rows)
    downloadBlob(bib, `ieee_ssc_${tag}_${makeTimestampSlug()}.bib`, 'application/x-bibtex;charset=utf-8')
    showToast(`已导出 ${rows.length.toLocaleString()} 条 BibTeX`)
  }, [getExportTarget, showToast])

  const handleExportJSON = useCallback(() => {
    const { rows, tag } = getExportTarget()
    if (!rows.length) { showToast('当前无可导出记录'); return }
    const json = toJSON(rows, userStore)
    downloadBlob(json, `ieee_ssc_${tag}_${makeTimestampSlug()}.json`, 'application/json;charset=utf-8')
    showToast(`已导出 ${rows.length.toLocaleString()} 条 JSON`)
  }, [getExportTarget, userStore, showToast])

  const handleBackupUser = useCallback(() => {
    const json = exportUserBackup(userStore)
    downloadBlob(json, `ieee_ssc_bookmarks_backup_${makeTimestampSlug()}.json`, 'application/json;charset=utf-8')
    showToast(`已备份 ${savedStats.total} 条收藏与笔记`)
  }, [userStore, savedStats.total, showToast])

  const handleRestoreFile = useCallback((e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const parsed = parseUserBackup(reader.result)
        setUserStore((prev) => ({
          ...prev,
          bookmarks: { ...prev.bookmarks, ...parsed.bookmarks },
          status: { ...prev.status, ...parsed.status },
          notes: { ...prev.notes, ...parsed.notes },
        }))
        showToast(
          `已合并恢复：${parsed.counts.bookmarks} 收藏 · ${parsed.counts.status} 状态 · ${parsed.counts.notes} 笔记`
        )
      } catch (err) {
        showToast(`恢复失败：${err?.message || '无效 JSON'}`)
      }
    }
    reader.readAsText(file, 'utf-8')
  }, [showToast])

  const handleBatchBookmark = useCallback(() => {
    const targets = sortedRows.filter((p) => selectedIds.has(p.id) && p.doi)
    if (!targets.length) return
    setUserStore((prev) => {
      const nextBm = { ...prev.bookmarks }
      for (const p of targets) nextBm[p.doi] = true
      return { ...prev, bookmarks: nextBm }
    })
    showToast(`已批量收藏 ${targets.length} 篇论文`)
  }, [sortedRows, selectedIds, showToast])

  /* ---------- Global Keyboard Shortcuts ---------- */
  useEffect(() => {
    const onKey = (e) => {
      const tag = (e.target?.tagName || '').toUpperCase()
      const inField = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (filters.tab === 'insights') setTab('explore')
        setTimeout(() => searchInputRef.current?.focus(), 20)
        return
      }

      if (e.key === 'Escape') {
        if (showShortcuts) { setShowShortcuts(false); return }
        if (drawerPaperId !== null) { setDrawerPaperId(null); return }
        if (showMoreFilters) { setShowMoreFilters(false); return }
        if (inField && e.target === searchInputRef.current) {
          e.target.blur()
        }
        return
      }

      if (inField || e.ctrlKey || e.metaKey || e.altKey) return

      if (e.key === '/') {
        e.preventDefault()
        if (filters.tab === 'insights') setTab('explore')
        setTimeout(() => searchInputRef.current?.focus(), 20)
        return
      }
      if (e.key === '?') {
        e.preventDefault()
        setShowShortcuts((v) => !v)
        return
      }
      if (filters.tab === 'insights' || sortedRows.length === 0) return

      if (e.key === 'j' || e.key === 'ArrowDown') {
        if (drawerPaperId !== null) return
        e.preventDefault()
        setFocusedIndex((prev) => {
          const next = Math.min(sortedRows.length - 1, prev + 1)
          listRef.current?.scrollToIndex(next)
          return next
        })
      } else if (e.key === 'k' || e.key === 'ArrowUp') {
        if (drawerPaperId !== null) return
        e.preventDefault()
        setFocusedIndex((prev) => {
          const next = Math.max(0, prev <= 0 ? 0 : prev - 1)
          listRef.current?.scrollToIndex(next)
          return next
        })
      } else if (e.key === 'Enter' && drawerPaperId === null && focusedIndex >= 0 && sortedRows[focusedIndex]) {
        e.preventDefault()
        setDrawerPaperId(sortedRows[focusedIndex].id)
      } else if (e.key.toLowerCase() === 'b') {
        const target =
          drawerPaper || (focusedIndex >= 0 ? sortedRows[focusedIndex] : null)
        if (target?.doi) {
          e.preventDefault()
          handleToggleBookmark(target.doi)
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [
    filters.tab,
    showShortcuts,
    drawerPaperId,
    showMoreFilters,
    sortedRows,
    focusedIndex,
    drawerPaper,
    handleToggleBookmark,
    setTab,
  ])

  /* ---------- Derived Component Option Lists ---------- */
  const facets = queryResult.facets

  const heroStats = useMemo(() => {
    const mv = facets?.matchedVenueCounts || { ISSCC: 0, CICC: 0, JSSC: 0 }
    const hasFilter = activeFilterCount > 0
    const primaryLabel =
      filters.tab === 'saved'
        ? hasFilter ? '筛选结果' : '已收藏'
        : hasFilter ? '筛选结果' : '全部论文'
    return [
      { value: sortedRows.length, label: primaryLabel },
      { value: mv.ISSCC, label: 'ISSCC' },
      { value: mv.CICC, label: 'CICC' },
      { value: mv.JSSC, label: 'JSSC' },
    ]
  }, [sortedRows.length, facets, filters.tab, activeFilterCount])

  const dockItems = useMemo(
    () => [
      { id: 'explore', label: '论文', icon: 'Search', tooltip: '论文列表' },
      { id: 'insights', label: '统计', icon: 'Chart', tooltip: '统计图表' },
      {
        id: 'saved',
        label: '收藏',
        icon: 'Bookmark',
        badge: savedStats.total > 0 ? savedStats.total : undefined,
        tooltip: `我的收藏 (${savedStats.total})`,
      },
    ],
    [savedStats.total]
  )

  const downloadItems = useMemo(() => {
    const countLabel =
      selectedIds.size > 0
        ? `已勾选 ${selectedIds.size} 篇`
        : `${sortedRows.length.toLocaleString()} 篇`
    return [
      {
        id: 'csv',
        label: '导出 CSV 表格 (.csv)',
        info: `${countLabel} · UTF-8 BOM`,
        badge: '默认',
        onSelect: handleExportCSV,
      },
      {
        id: 'bib',
        label: '导出 BibTeX 引文 (.bib)',
        info: countLabel,
        onSelect: handleExportBib,
      },
      {
        id: 'json',
        label: '导出 JSON 数据 (.json)',
        info: countLabel,
        onSelect: handleExportJSON,
      },
      {
        id: 'backup',
        label: '备份收藏与笔记 (.json)',
        info: `${savedStats.total} 条记录`,
        lineAbove: true,
        onSelect: handleBackupUser,
      },
      {
        id: 'restore',
        label: '恢复收藏备份 (.json)…',
        info: '按 DOI 合并',
        onSelect: () => restoreInputRef.current?.click(),
      },
    ]
  }, [
    selectedIds.size,
    sortedRows.length,
    savedStats.total,
    handleExportCSV,
    handleExportBib,
    handleExportJSON,
    handleBackupUser,
  ])

  const activePresetIds = useMemo(
    () => PRESET_NON_ALL.filter((p) => isPresetActive(filters, p)).map((p) => p.id),
    [filters]
  )

  const presetItems = useMemo(
    () => PRESET_NON_ALL.map((p) => ({ value: p.id, label: p.label })),
    []
  )

  const topicTabItems = useMemo(() => {
    if (!db || !facets) return []
    const idxMap = Object.fromEntries(db.topics.map((t, i) => [t, i]))
    return TOPIC_DISPLAY_ORDER.filter((t) => idxMap[t] !== undefined).map((t) => ({
      value: t,
      label: TOPIC_META[t]?.short || t,
      count: facets.topicCounts[idxMap[t]] || 0,
      title: t,
    }))
  }, [db, facets])

  const subtagComboItems = useMemo(() => {
    if (!db || !facets) return []
    return db.subtags
      .map((label, i) => ({ value: label, label, count: facets.subtagCounts[i] || 0 }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
  }, [db, facets])

  const procComboItems = useMemo(() => {
    if (!db || !facets) return []
    return db.procs
      .map((label, i) => ({ value: label, label, count: facets.procCounts[i] || 0 }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
  }, [db, facets])

  const affComboItems = useMemo(() => {
    if (!db || !facets) return []
    const out = []
    for (let i = 0; i < db.normAffs.length; i++) {
      const label = db.normAffs[i]
      if (EXCLUDED_AFF_COMBO.has(label)) continue
      out.push({ value: label, label, count: facets.normAffCounts[i] || 0 })
    }
    out.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    return out
  }, [db, facets])

  // Compact strip series & ranking data
  const stripBrushSeries = useMemo(() => {
    if (!facets) return YEARS_2000_2026.map(() => 0)
    const b = facets.brushByVenueYear
    return YEARS_2000_2026.map((_, i) => b.ISSCC[i] + b.CICC[i] + b.JSSC[i])
  }, [facets])

  const stripBrushBreakdown = useMemo(() => {
    if (!facets) return []
    const b = facets.brushByVenueYear
    return YEARS_2000_2026.map((y, i) => ({
      year: y,
      isscc: b.ISSCC[i],
      cicc: b.CICC[i],
      jssc: b.JSSC[i],
      note: y === 2016 ? 'CICC 2016 未举办 (0)' : undefined,
    }))
  }, [facets])

  const stripBarData = useMemo(() => {
    if (!analytics) return []
    if (stripChartDim === 'topic') {
      return analytics.topics
        .filter((t) => t.total > 0)
        .slice(0, 7)
        .map((t) => ({
          label: t.short,
          fullLabel: t.name,
          rawKey: t.name,
          value: t.total,
          note: `ISSCC ${t.isscc} · CICC ${t.cicc} · JSSC ${t.jssc}`,
        }))
    }
    return analytics.topNormAffs.slice(0, 7).map((a) => ({
      label: a.name,
      fullLabel: a.name,
      rawKey: a.name,
      value: a.total,
      note: `ISSCC ${a.isscc} · CICC ${a.cicc} · JSSC ${a.jssc}`,
    }))
  }, [analytics, stripChartDim])

  // Active dismissible filter chips
  const activeChips = useMemo(() => {
    const chips = []
    if (filters.query.trim()) {
      const sc = SEARCH_SCOPES.find((s) => s.value === filters.scope)?.label || '全部'
      chips.push({
        key: 'q',
        label: `${filters.isRegex ? '正则' : sc}: ${filters.query.trim()}`,
        onRemove: () => setFilters((p) => ({ ...p, query: '' })),
      })
    }
    for (const v of filters.venues) {
      chips.push({
        key: `v-${v}`,
        label: `刊物: ${v}`,
        onRemove: () => setFilters((p) => ({ ...p, venues: p.venues.filter((x) => x !== v) })),
      })
    }
    if (filters.yearRange[0] > 2000 || filters.yearRange[1] < 2026) {
      chips.push({
        key: 'yr',
        label: `年份: ${filters.yearRange[0]}–${filters.yearRange[1]}`,
        onRemove: () => setFilters((p) => ({ ...p, yearRange: [2000, 2026] })),
      })
    }
    if (!filters.hideNonTech) {
      chips.push({
        key: 'nontech',
        label: '含社论与勘误',
        onRemove: () => setFilters((p) => ({ ...p, hideNonTech: true })),
      })
    }
    if (filters.tutorialOnly) {
      chips.push({
        key: 'tut',
        label: '类型: 会议短课 / Tutorial',
        onRemove: () => setFilters((p) => ({ ...p, tutorialOnly: false, volTypes: [] })),
      })
    }
    if (filters.eaOnly) {
      chips.push({
        key: 'ea',
        label: '仅 Early Access',
        onRemove: () => setFilters((p) => ({ ...p, eaOnly: false })),
      })
    }
    if (filters.author) {
      chips.push({
        key: 'au',
        label: `作者: ${filters.author}`,
        onRemove: () => setFilters((p) => ({ ...p, author: null })),
      })
    }
    for (const t of filters.topics) {
      chips.push({
        key: `tp-${t}`,
        label: `主题: ${TOPIC_META[t]?.short || t}`,
        onRemove: () => setFilters((p) => ({ ...p, topics: p.topics.filter((x) => x !== t) })),
      })
    }
    for (const st of filters.subtags) {
      chips.push({
        key: `st-${st}`,
        label: `方向: ${st}`,
        onRemove: () => setFilters((p) => ({ ...p, subtags: p.subtags.filter((x) => x !== st) })),
      })
    }
    for (const pr of filters.procs) {
      chips.push({
        key: `pr-${pr}`,
        label: `工艺: ${pr}`,
        onRemove: () => setFilters((p) => ({ ...p, procs: p.procs.filter((x) => x !== pr) })),
      })
    }
    for (const af of filters.normAffs) {
      chips.push({
        key: `af-${af}`,
        label: `单位: ${af}`,
        onRemove: () => setFilters((p) => ({ ...p, normAffs: p.normAffs.filter((x) => x !== af) })),
      })
    }
    for (const dt of filters.docTypes) {
      chips.push({
        key: `dt-${dt}`,
        label: `类型: ${formatDocTypeLabel(dt)}`,
        onRemove: () => setFilters((p) => ({ ...p, docTypes: p.docTypes.filter((x) => x !== dt) })),
      })
    }
    for (const vt of filters.volTypes) {
      chips.push({
        key: `vt-${vt}`,
        label: `类别: ${formatVolTypeLabel(vt)}`,
        onRemove: () => setFilters((p) => ({ ...p, volTypes: p.volTypes.filter((x) => x !== vt) })),
      })
    }
    return chips
  }, [filters])

  // Graceful missing database screen
  if (!db) {
    return (
      <div className="ex-app" style={{ padding: 48, textAlign: 'center' }}>
        <h1 style={{ fontFamily: 'var(--font-serif)', fontWeight: 500 }}>
          未检测到离线数据库 papers_data.js
        </h1>
        <p style={{ color: '#6B7280' }}>
          请确认 <code>./data/papers_data.js</code> 与 <code>index.html</code> 位于同一目录结构下。
        </p>
      </div>
    )
  }

  const extraFilterBadge =
    filters.topics.length +
    filters.subtags.length +
    filters.procs.length +
    filters.normAffs.length +
    filters.docTypes.length +
    (filters.venues.length > 1 ? filters.venues.length : 0)

  const activeVenueValue =
    filters.venues.length === 0
      ? 'ALL'
      : filters.venues.length === 1
      ? filters.venues[0]
      : 'MULTI'
  const venueToggleOptions = [
    { value: 'ALL', label: '全部' },
    { value: 'ISSCC', label: 'ISSCC', count: facets.venueCounts.ISSCC },
    { value: 'CICC', label: 'CICC', count: facets.venueCounts.CICC },
    { value: 'JSSC', label: 'JSSC', count: facets.venueCounts.JSSC },
    ...(filters.venues.length > 1
      ? [{ value: 'MULTI', label: filters.venues.join(' + ') }]
      : []),
  ]
  const tutorialVolItems = Object.entries(facets?.volTypeCounts || {})
    .sort((a, b) => b[1] - a[1])
    .map(([v, c]) => ({ value: v, label: formatVolTypeLabel(v), count: c }))

  return (
    <div className="ex-app">
      {/* Hidden JSON restore file input */}
      <input
        ref={restoreInputRef}
        type="file"
        accept=".json,application/json"
        style={{ display: 'none' }}
        onChange={handleRestoreFile}
        aria-label="选择收藏备份 JSON 文件"
      />

      {/* Sticky Top Bar w/ #0974 Morphing Dock Navbar & #1007 Download Picker */}
      <header className="ex-topbar">
        <div className="ex-container ex-topbar-inner">
          <button
            type="button"
            className="ex-brand"
            onClick={() => setTab('explore')}
            title="返回论文列表"
          >
            <span className="ex-brand-en">IEEE 固态电路论文库</span>
            <span className="ex-brand-cn">ISSCC · CICC · JSSC（2000–2026）</span>
          </button>

          <div className="ex-dock-slot" data-dakota-id="0974">
            <ErrorBoundary label="MorphingDockNavbar #0974">
              <MorphingDockNavbar
                items={dockItems}
                activeId={filters.tab}
                onSelect={(id) => {
                  if (typeof id === 'string') setTab(id)
                }}
                theme="Slate"
                labels="All"
                iconSize={17}
                expansion={5}
                baseRadius={17}
                gap="8px"
                slotWidth={62}
              />
            </ErrorBoundary>
          </div>

          <div className="ex-topbar-actions" data-dakota-id="1007">
            <ErrorBoundary label="DownloadPicker #1007">
              <DownloadPicker
                trigger="split"
                label={selectedIds.size > 0 ? `导出 (${selectedIds.size})` : '导出 CSV'}
                icon={true}
                onPrimaryClick={handleExportCSV}
                items={downloadItems}
                menu={{ align: 'right', direction: 'down', minWidth: 256, zIndex: 900 }}
              />
            </ErrorBoundary>
            <button
              type="button"
              className="ex-icon-btn"
              onClick={() => setShowShortcuts(true)}
              title="快捷键与搜索语法 (?)"
              aria-label="快捷键与搜索语法"
              data-testid="shortcuts-btn"
            >
              ?
            </button>
          </div>
        </div>
      </header>

      {/* Hero KPI Band w/ subtle #0007 Dot Grid Background & live #0035 Stats Section */}
      <div className="ex-hero-band">
        <div className="ex-dotgrid-wrap" aria-hidden="true" data-dakota-id="0007">
          <ErrorBoundary label="DotGridBackground #0007">
            <DotGridBackground
              dotColor="#CBD5E1"
              dotSize={1.7}
              dotSpacing={28}
              orbitSpeed={0.5}
              impactRadius={84}
              scaleOnHover={1.35}
              enableRevolve={true}
              style={{ width: '100%', height: '100%', pointerEvents: 'none' }}
            />
          </ErrorBoundary>
        </div>

        <div className="ex-container ex-hero-stats" data-dakota-id="0035">
          <ErrorBoundary label="StatsSection #0035">
            <StatsSection
              stats={heroStats}
              triggerOnView={false}
              duration={0.22}
              separator={true}
              numberColor="#111827"
              labelColor="#6B7280"
              divider={true}
              dividerColor="#E5E7EB"
              background="transparent"
              minItemWidth={120}
              columnGap={20}
              rowGap={12}
              itemGap={4}
              paddingTop={8}
              paddingBottom={8}
              paddingLeft={0}
              paddingRight={0}
              font={{
                fontFamily: 'JetBrains Mono Variable',
                fontSize: '30px',
                fontWeight: 500,
                letterSpacing: '-0.03em',
                lineHeight: '1.1',
              }}
              labelFont={{
                fontFamily: 'Inter Variable',
                fontSize: '12px',
                fontWeight: 400,
                letterSpacing: '0.01em',
                lineHeight: '1.3',
              }}
            />
          </ErrorBoundary>
        </div>
      </div>

      {/* Main Content */}
      <main className="ex-main">
        <div className="ex-container">
          {filters.tab === 'insights' ? (
            <ErrorBoundary label="InsightsView">
              {activeChips.length > 0 && (
                <div className="ex-chips-bar" style={{ marginBottom: 16 }}>
                  {activeChips.map((ch) => (
                    <span key={ch.key} className="ex-chip">
                      <span>{ch.label}</span>
                      <button
                        type="button"
                        className="ex-chip-x"
                        onClick={ch.onRemove}
                        aria-label={`移除 ${ch.label}`}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                  <button type="button" className="ex-link-btn" onClick={resetAllFilters}>
                    重置
                  </button>
                </div>
              )}
              <InsightsView
                analytics={analytics}
                brushByVenueYear={facets.brushByVenueYear}
                baseTotal={baseTotal}
                filters={filters}
                onChangeYearRange={handleChangeYearRange}
                onSelectHeatmapCell={handleSelectHeatmapCell}
                onToggleTopic={toggleTopic}
                onSelectVenueYear={handleSelectVenueYear}
                onSelectRankItem={handleSelectRankItem}
                onResetFilters={resetAllFilters}
                onJumpToExplore={() => setTab('explore')}
                activeFilterCount={activeFilterCount}
              />
            </ErrorBoundary>
          ) : (
            <>
              {/* Saved context banner */}
              {filters.tab === 'saved' && (
                <div className="ex-view-banner" data-testid="saved-banner">
                  <SmartToggleSwitch
                    size="xs"
                    ariaLabel="收藏筛选"
                    options={[
                      { value: 'all', label: '全部', count: savedStats.total },
                      { value: 'starred', label: '星标', count: savedStats.starred },
                      { value: 'want', label: '想读', count: savedStats.want },
                      { value: 'reading', label: '精读中', count: savedStats.reading },
                      { value: 'done', label: '已读', count: savedStats.done },
                      { value: 'noted', label: '有笔记', count: savedStats.noted },
                    ]}
                    value={filters.savedFilter}
                    onChange={(val) => setFilters((p) => ({ ...p, savedFilter: val }))}
                  />
                  <div style={{ display: 'inline-flex', gap: 6 }}>
                    <button type="button" className="ex-btn-sm" onClick={handleBackupUser}>
                      备份 JSON
                    </button>
                    <button
                      type="button"
                      className="ex-btn-sm"
                      onClick={() => restoreInputRef.current?.click()}
                    >
                      恢复 JSON
                    </button>
                  </div>
                </div>
              )}

              {/* Search & Toolbar Section */}
              <section className="ex-search-section" aria-label="搜索与筛选">
                {/* Centered #2583 Typewriter Search + inline scope & regex */}
                <div className="ex-search-row" data-dakota-id="2583">
                  <div className="ex-search-input-wrap">
                    <ErrorBoundary label="TypewriterSearch #2583">
                      <TypewriterSearch
                        ref={searchInputRef}
                        value={filters.query}
                        onChange={(val) => setFilters((p) => ({ ...p, query: val }))}
                        onClear={() => setFilters((p) => ({ ...p, query: '' }))}
                        phrases={SEARCH_PHRASES}
                        focusedPlaceholder="支持 (括号) · OR / AND · -排除 · &quot;短语&quot; · 前缀* · author: / aff: / year: / proc:"
                        ariaLabel="搜索论文"
                        radius={12}
                        borderColor={!parsedQuery.valid ? '#DC2626' : '#E5E7EB'}
                        focusBorderColor={!parsedQuery.valid ? '#DC2626' : '#2563EB'}
                        background="#FFFFFF"
                        rightSlot={
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <select
                              aria-label="搜索范围"
                              data-testid="search-scope-select"
                              value={filters.scope}
                              onChange={(e) => setFilters((p) => ({ ...p, scope: e.target.value }))}
                              style={{
                                height: 26,
                                border: '1px solid #E5E7EB',
                                borderRadius: 6,
                                background: '#F7F7F8',
                                color: '#374151',
                                fontSize: 11.5,
                                fontFamily: 'var(--font-sans)',
                                padding: '0 6px',
                                cursor: 'pointer',
                                outline: 'none',
                              }}
                            >
                              {SEARCH_SCOPES.map((sc) => (
                                <option key={sc.value} value={sc.value}>
                                  {sc.label}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              aria-label="正则表达式模式"
                              aria-pressed={filters.isRegex}
                              data-testid="regex-toggle-btn"
                              title="切换正则表达式模式 (不区分大小写)"
                              onClick={() => setFilters((p) => ({ ...p, isRegex: !p.isRegex }))}
                              style={{
                                height: 26,
                                minWidth: 28,
                                padding: '0 6px',
                                borderRadius: 6,
                                border: `1px solid ${
                                  !parsedQuery.valid
                                    ? '#DC2626'
                                    : filters.isRegex
                                    ? '#18181B'
                                    : '#E5E7EB'
                                }`,
                                background: !parsedQuery.valid
                                  ? '#FEF2F2'
                                  : filters.isRegex
                                  ? '#18181B'
                                  : '#F7F7F8',
                                color: !parsedQuery.valid
                                  ? '#B91C1C'
                                  : filters.isRegex
                                  ? '#FFFFFF'
                                  : '#4B5563',
                                fontFamily: 'var(--font-mono)',
                                fontSize: 11,
                                fontWeight: 500,
                                cursor: 'pointer',
                              }}
                            >
                              .*
                            </button>
                          </div>
                        }
                      />
                    </ErrorBoundary>
                  </div>
                </div>

                {!parsedQuery.valid && (
                  <div className="ex-regex-error" role="alert" data-testid="regex-error">
                    正则表达式无效：{parsedQuery.error}（当前保留未过滤列表）
                  </div>
                )}

                {parsedQuery.valid && parsedQuery.notice && (
                  <div className="ex-query-notice" role="status" data-testid="query-notice">
                    <span>提示：{parsedQuery.notice}</span>
                    <button
                      type="button"
                      className="ex-link-btn"
                      onClick={() => setShowShortcuts(true)}
                    >
                      搜索语法
                    </button>
                  </div>
                )}

                {/* Monochrome horizontal toolbar */}
                <div className="ex-toolbar-row">
                  <div className="ex-toolbar-left" data-dakota-id="0941">
                    <SmartToggleSwitch
                      size="sm"
                      ariaLabel="刊物筛选"
                      options={venueToggleOptions}
                      value={activeVenueValue}
                      onChange={(val) => toggleVenue(val)}
                    />
                  </div>

                  <div className="ex-toolbar-right">
                    <button
                      type="button"
                      className={`ex-toggle-btn ${filters.hideNonTech ? 'is-on' : ''}`}
                      aria-pressed={filters.hideNonTech}
                      data-testid="toggle-hide-nontech"
                      onClick={() => setFilters((p) => ({ ...p, hideNonTech: !p.hideNonTech }))}
                      title="默认隐藏社论、勘误、评论与撤稿声明"
                    >
                      <span>隐藏社论与勘误</span>
                      <span className="ex-count-mono">({facets.nonTechCount})</span>
                    </button>

                    <button
                      type="button"
                      className={`ex-toggle-btn ${filters.tutorialOnly ? 'is-accent' : ''}`}
                      aria-pressed={filters.tutorialOnly}
                      data-testid="toggle-tutorial-only"
                      onClick={() =>
                        setFilters((p) => {
                          const nextOn = !p.tutorialOnly
                          return {
                            ...p,
                            tutorialOnly: nextOn,
                            ...(nextOn ? { eaOnly: false } : { volTypes: [] }),
                          }
                        })
                      }
                      title="仅看 ISSCC / CICC 官方 Tutorial 与 Short Course"
                    >
                      <span>会议短课</span>
                      <span className="ex-count-mono">({facets.tutorialCount})</span>
                    </button>

                    <button
                      type="button"
                      className={`ex-toggle-btn ${filters.eaOnly ? 'is-accent' : ''}`}
                      aria-pressed={filters.eaOnly}
                      data-testid="toggle-ea-only"
                      onClick={() =>
                        setFilters((p) => {
                          const nextOn = !p.eaOnly
                          return {
                            ...p,
                            eaOnly: nextOn,
                            ...(nextOn ? { tutorialOnly: false, volTypes: [] } : null),
                          }
                        })
                      }
                      title="IEEE Early Access 抢先发表"
                    >
                      <span>仅 Early Access</span>
                      <span className="ex-count-mono">({facets.eaCount})</span>
                    </button>

                    <button
                      type="button"
                      className={`ex-toggle-btn ${showMoreFilters || extraFilterBadge > 0 ? 'is-on' : ''}`}
                      aria-expanded={showMoreFilters}
                      data-testid="toggle-more-filters"
                      onClick={() => setShowMoreFilters((v) => !v)}
                    >
                      <span>{showMoreFilters ? '收起筛选' : '更多筛选'}</span>
                      {extraFilterBadge > 0 && (
                        <span className="ex-count-mono">· {extraFilterBadge}</span>
                      )}
                    </button>
                  </div>
                </div>

                {/* Inline ISSCC / CICC Tutorial & Short Course sub-type filter bar */}
                {filters.tutorialOnly && (
                  <div className="ex-short-courses-bar" data-testid="short-courses-bar">
                    <span className="ex-short-courses-lbl tnum">
                      专题讲座与短课（共 {facets.tutorialCount} 篇）：
                    </span>
                    {tutorialVolItems.length > 0 && (
                      <CMSFilterTabs
                        items={tutorialVolItems}
                        multiple={true}
                        selected={filters.volTypes}
                        showAll={true}
                        allLabel="全部"
                        overflowMode="wrap"
                        onToggle={(val) => {
                          if (val === null) {
                            setFilters((p) => ({ ...p, volTypes: [] }))
                          } else {
                            setFilters((p) => ({
                              ...p,
                              volTypes: p.volTypes.includes(val)
                                ? p.volTypes.filter((x) => x !== val)
                                : [...p.volTypes, val],
                            }))
                          }
                        }}
                        pillPaddingX={10}
                        pillPaddingY={3}
                      />
                    )}
                  </div>
                )}

                {/* Collapsible More Filters Tray: 3 × #2266 + 14 Topics #2782 + DocTypes + Years */}
                {showMoreFilters && (
                  <div className="ex-filter-tray" data-testid="more-filters-tray" data-dakota-id="2266">
                    <div className="ex-combo-grid">
                      <div className="ex-filter-field">
                        <div className="ex-field-head">
                          <span className="ex-field-label">
                            细分方向 <span className="ex-count-mono">· {db.subtags.length}</span>
                          </span>
                          <button
                            type="button"
                            className="ex-mode-mini"
                            data-testid="subtag-mode-btn"
                            onClick={() =>
                              setFilters((p) => ({
                                ...p,
                                subtagMode: p.subtagMode === 'or' ? 'and' : 'or',
                              }))
                            }
                            title="任一：满足所选任意一项 / 同时：同时满足全部所选项"
                          >
                            {filters.subtagMode === 'or' ? '任一' : '同时'}
                          </button>
                        </div>
                        <MultiSelectCombobox
                          items={subtagComboItems}
                          selected={filters.subtags}
                          onChange={(next) => setFilters((p) => ({ ...p, subtags: next }))}
                          placeholder="搜索或选择细分方向…"
                          maxRendered={80}
                        />
                      </div>

                      <div className="ex-filter-field">
                        <div className="ex-field-head">
                          <span className="ex-field-label">
                            工艺节点 <span className="ex-count-mono">· {db.procs.length}</span>
                          </span>
                          <button
                            type="button"
                            className="ex-mode-mini"
                            data-testid="proc-mode-btn"
                            onClick={() =>
                              setFilters((p) => ({
                                ...p,
                                procMode: p.procMode === 'or' ? 'and' : 'or',
                              }))
                            }
                            title="任一：满足所选任意一项 / 同时：同时满足全部所选项"
                          >
                            {filters.procMode === 'or' ? '任一' : '同时'}
                          </button>
                        </div>
                        <MultiSelectCombobox
                          items={procComboItems}
                          selected={filters.procs}
                          onChange={(next) => setFilters((p) => ({ ...p, procs: next }))}
                          placeholder="搜索 65nm / 28nm / BCD / GaN…"
                          maxRendered={80}
                        />
                      </div>

                      <div className="ex-filter-field">
                        <div className="ex-field-head">
                          <span className="ex-field-label">
                            单位 / 机构 <span className="ex-count-mono">· {affComboItems.length.toLocaleString()}</span>
                          </span>
                        </div>
                        <MultiSelectCombobox
                          items={affComboItems}
                          selected={filters.normAffs}
                          onChange={(next) => setFilters((p) => ({ ...p, normAffs: next }))}
                          placeholder="搜索 TU Delft / MIT / Tsinghua…"
                          maxRendered={80}
                        />
                      </div>
                    </div>

                    <div className="ex-filter-field">
                      <div className="ex-field-head">
                        <span className="ex-field-label">
                          主题分类（可多选）
                        </span>
                        {filters.topics.length > 0 && (
                          <button
                            type="button"
                            className="ex-link-btn"
                            onClick={() => setFilters((p) => ({ ...p, topics: [] }))}
                          >
                            重置
                          </button>
                        )}
                      </div>
                      <CMSFilterTabs
                        items={topicTabItems}
                        multiple={true}
                        selected={filters.topics}
                        showAll={true}
                        allLabel="全部主题"
                        overflowMode="wrap"
                        pillPaddingX={10}
                        pillPaddingY={4}
                        onToggle={(val) => {
                          if (val === null) setFilters((p) => ({ ...p, topics: [] }))
                          else toggleTopic(val)
                        }}
                      />
                    </div>

                    <div className="ex-tray-bottom">
                      <div className="ex-filter-field" data-testid="multi-venue-field">
                        <span className="ex-field-label">
                          刊物多选 <span className="ex-count-mono">· 可对比两刊</span>
                        </span>
                        <div className="ex-doc-checks">
                          {ALL_VENUES.map((v) => (
                            <label key={v} className="ex-check-lbl">
                              <input
                                type="checkbox"
                                data-testid={`venue-check-${v}`}
                                checked={filters.venues.includes(v)}
                                onChange={() => toggleMultiVenue(v)}
                              />
                              <span>{v}</span>
                              <span className="ex-count-mono">({facets.venueCounts[v].toLocaleString()})</span>
                            </label>
                          ))}
                        </div>
                      </div>

                      <div className="ex-filter-field" style={{ flex: '1 1 360px' }}>
                        <span className="ex-field-label">文献类型</span>
                        <div className="ex-doc-checks">
                          {db.docTypes.map((dt, i) => (
                            <label key={dt} className="ex-check-lbl">
                              <input
                                type="checkbox"
                                checked={filters.docTypes.includes(dt)}
                                onChange={() => toggleDocType(dt)}
                              />
                              <span>{formatDocTypeLabel(dt)}</span>
                              <span className="ex-count-mono">({facets.docTypeCounts[i]})</span>
                            </label>
                          ))}
                        </div>
                      </div>

                      <div className="ex-filter-field">
                        <div className="ex-field-head">
                          <span className="ex-field-label">年份范围</span>
                          <button
                            type="button"
                            className="ex-link-btn"
                            onClick={() => setShowShortcuts(true)}
                            style={{ fontSize: 11.5 }}
                          >
                            搜索语法
                          </button>
                        </div>
                        <div className="ex-year-inputs">
                          <input
                            type="number"
                            className="ex-year-input"
                            min={2000}
                            max={2026}
                            value={yearDraft[0]}
                            aria-label="起始年份"
                            onChange={(e) => setYearDraft([Number(e.target.value), yearDraft[1]])}
                            onBlur={() => handleChangeYearRange(yearDraft)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleChangeYearRange(yearDraft)
                            }}
                          />
                          <span style={{ color: '#9CA3AF' }}>–</span>
                          <input
                            type="number"
                            className="ex-year-input"
                            min={2000}
                            max={2026}
                            value={yearDraft[1]}
                            aria-label="结束年份"
                            onChange={(e) => setYearDraft([yearDraft[0], Number(e.target.value)])}
                            onBlur={() => handleChangeYearRange(yearDraft)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleChangeYearRange(yearDraft)
                            }}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Quick IC Preset Pills (#2782 CMS Filter Tabs) */}
                <div className="ex-presets-row" data-dakota-id="2782" data-testid="ic-presets">
                  <CMSFilterTabs
                    items={presetItems}
                    multiple={true}
                    selected={activePresetIds}
                    showAll={true}
                    allLabel="全部"
                    overflowMode="wrap"
                    pillPaddingX={11}
                    pillPaddingY={5}
                    onToggle={(val) => handleTogglePreset(val)}
                  />
                </div>
              </section>

              {/* Compact Collapsible Analytics Strip (DEFAULT EXPANDED) */}
              {filters.tab === 'explore' && (
                <section className="ex-strip-card" aria-label="年度趋势">
                  <div className={`ex-strip-head ${!userStore.stripExpanded ? 'is-collapsed' : ''}`}>
                    <div className="ex-strip-title-group">
                      <span className="ex-strip-title">年度趋势</span>
                      <span className="ex-strip-note">
                        {filters.yearRange[0]}–{filters.yearRange[1]} · 注：2016 年 CICC 未举办
                      </span>
                    </div>
                    <div className="ex-strip-ops">
                      <button
                        type="button"
                        className="ex-link-btn"
                        onClick={() => setTab('insights')}
                      >
                        更多统计图表 →
                      </button>
                      <button
                        type="button"
                        className="ex-btn-sm"
                        data-testid="toggle-strip-btn"
                        aria-expanded={userStore.stripExpanded}
                        onClick={() =>
                          setUserStore((prev) => ({
                            ...prev,
                            stripExpanded: !prev.stripExpanded,
                          }))
                        }
                      >
                        {userStore.stripExpanded ? '收起' : '展开'}
                      </button>
                    </div>
                  </div>

                  {userStore.stripExpanded && (
                    <div className="ex-strip-body">
                      <div className="ex-strip-pane" data-dakota-id="3048">
                        <div className="ex-pane-head">
                          <span className="ex-pane-label">2000–2026 年度发文量</span>
                          <span className="ex-pane-sub">
                            {filters.yearRange[0]}–{filters.yearRange[1]}
                          </span>
                        </div>
                        <div className="ex-strip-pane-body">
                          <ErrorBoundary label="RangeNavigator #3048">
                            <RangeNavigator
                              years={YEARS_2000_2026}
                              series={stripBrushSeries}
                              venueBreakdown={stripBrushBreakdown}
                              range={filters.yearRange}
                              onChange={handleChangeYearRange}
                              onCommit={handleChangeYearRange}
                              compact={true}
                              framed={false}
                              height={152}
                              navHeight={44}
                              accent="#2563EB"
                              unit="篇"
                              showCicc2016Marker={true}
                              cicc2016Note="2016 年 CICC 未举办"
                              showAxis={true}
                              showCrosshair={true}
                              showResetButton={false}
                            />
                          </ErrorBoundary>
                        </div>
                      </div>

                      <div className="ex-strip-pane" data-dakota-id="2861">
                        <div className="ex-pane-head">
                          <span className="ex-pane-label">点击可筛选</span>
                          <SmartToggleSwitch
                            size="xs"
                            ariaLabel="排行切换"
                            options={[
                              { value: 'topic', label: '按主题' },
                              { value: 'aff', label: '按单位' },
                            ]}
                            value={stripChartDim}
                            onChange={(val) => setStripChartDim(val)}
                          />
                        </div>
                        <div className="ex-strip-pane-body">
                          <ErrorBoundary label="BarChartDiagram #2861">
                            <BarChartDiagram
                              data={stripBarData}
                              series={[{ key: 'value', label: '论文数', color: '#18181B' }]}
                              orientation="horizontal"
                              rowHeight={28}
                              labelWidth={112}
                              borderless={true}
                              showGrid={true}
                              showValues={true}
                              showTooltip={true}
                              showLegend={false}
                              barRadius={4}
                              unit="篇"
                              activeLabel={
                                stripChartDim === 'topic'
                                  ? filters.topics.map((t) => TOPIC_META[t]?.short || t)
                                  : filters.normAffs
                              }
                              onBarClick={(item) => {
                                if (!item) return
                                if (stripChartDim === 'topic') filterByTopic(item.rawKey || item.fullLabel)
                                else filterByAff(item.rawKey || item.fullLabel)
                              }}
                              emptyText="暂无分布数据"
                            />
                          </ErrorBoundary>
                        </div>
                      </div>
                    </div>
                  )}
                </section>
              )}

              {/* Active Filter Dismiss Chips */}
              {activeChips.length > 0 && (
                <div className="ex-chips-bar" data-testid="active-chips">
                  {activeChips.map((ch) => (
                    <span key={ch.key} className="ex-chip">
                      <span>{ch.label}</span>
                      <button
                        type="button"
                        className="ex-chip-x"
                        onClick={ch.onRemove}
                        aria-label={`移除 ${ch.label}`}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                  <button
                    type="button"
                    className="ex-link-btn"
                    onClick={resetAllFilters}
                    data-testid="reset-filters-btn"
                  >
                    重置
                  </button>
                </div>
              )}

              {/* Batch Selection Bar */}
              {selectedIds.size > 0 && (
                <div className="ex-batch-bar" data-testid="batch-bar">
                  <span className="tnum">
                    已勾选 <strong>{selectedIds.size}</strong> 篇论文
                  </span>
                  <div className="ex-batch-ops">
                    <button type="button" className="ex-btn-sm" onClick={handleBatchBookmark}>
                      ★ 批量收藏
                    </button>
                    <button type="button" className="ex-btn-sm" onClick={handleExportCSV}>
                      导出 CSV
                    </button>
                    <button type="button" className="ex-btn-sm" onClick={handleExportBib}>
                      导出 BibTeX
                    </button>
                    <button type="button" className="ex-btn-sm" onClick={handleExportJSON}>
                      导出 JSON
                    </button>
                    <button
                      type="button"
                      className="ex-btn-sm"
                      onClick={() => setSelectedIds(new Set())}
                    >
                      取消勾选
                    </button>
                  </div>
                </div>
              )}

              {/* Results Count, Sort & Density (#0941) */}
              <div className="ex-results-bar">
                <div className="ex-results-left">
                  <span className="ex-results-count" data-testid="results-count">
                    {filters.tab === 'explore' ? (
                      sortedRows.length < baseTotal ? (
                        <>
                          筛选出 <strong>{sortedRows.length.toLocaleString()}</strong> 篇
                          <span style={{ color: '#6B7280', marginLeft: 4, fontSize: 12 }}>
                            （共 {baseTotal.toLocaleString()} 篇{!filters.hideNonTech ? '，含社论与勘误' : ''}）
                          </span>
                        </>
                      ) : !filters.hideNonTech ? (
                        <>
                          共 <strong>{sortedRows.length.toLocaleString()}</strong> 篇
                          <span style={{ color: '#6B7280', marginLeft: 4, fontSize: 12 }}>
                            （含社论与勘误）
                          </span>
                        </>
                      ) : (
                        <>
                          共 <strong>{sortedRows.length.toLocaleString()}</strong> 篇
                        </>
                      )
                    ) : (
                      <>
                        共 <strong>{sortedRows.length.toLocaleString()}</strong> 篇
                      </>
                    )}
                  </span>
                </div>

                <div className="ex-results-right">
                  <select
                    className="ex-sort-select"
                    aria-label="排序方式"
                    data-testid="sort-select"
                    value={`${effectiveSortBy}:${effectiveSortDir}`}
                    onChange={(e) => {
                      const [sb, sd] = e.target.value.split(':')
                      if (hasQueryText) {
                        manualSortDuringQueryRef.current = true
                      } else if (sb !== 'relevance') {
                        savedNonQuerySortRef.current = { sortBy: sb, sortDir: sd }
                      }
                      setFilters((p) => ({ ...p, sortBy: sb, sortDir: sd }))
                    }}
                  >
                    {SORT_OPTIONS.map((o) => (
                      <option
                        key={o.value}
                        value={o.value}
                        disabled={o.value === 'relevance:desc' && !hasQueryText}
                      >
                        {o.label}
                      </option>
                    ))}
                  </select>

                  <SmartToggleSwitch
                    size="xs"
                    ariaLabel="列表行高密度"
                    options={[
                      { value: 'comfort', label: '舒适' },
                      { value: 'compact', label: '紧凑' },
                    ]}
                    value={userStore.density}
                    onChange={(val) => setUserStore((p) => ({ ...p, density: val }))}
                  />
                </div>
              </div>

              {/* 60fps Virtualized #0373 Paper List */}
              <div data-dakota-id="0373">
                <ErrorBoundary label="VirtualPaperList #0373">
                  <VirtualPaperList
                    ref={listRef}
                    rows={sortedRows}
                    density={userStore.density}
                    parsedQuery={parsedQuery}
                    userStore={userStore}
                    selectedIds={selectedIds}
                    expandedIds={expandedIds}
                    focusedIndex={focusedIndex}
                    onToggleExpand={handleToggleExpand}
                    onToggleSelect={handleToggleSelect}
                    onToggleBookmark={handleToggleBookmark}
                    onOpenDetail={handleOpenDetail}
                    onCopyDOI={async (doi) => {
                      const ok = await copyTextToClipboard(doi)
                      showToast(ok ? `已复制 DOI: ${doi}` : '复制失败')
                    }}
                    onCopyBib={async (paper) => {
                      const ok = await copyTextToClipboard(paperToBibTeX(paper))
                      showToast(ok ? '已复制 BibTeX 引文' : '复制失败')
                    }}
                    onFilterAuthor={filterByAuthor}
                    onFilterAff={filterByAff}
                    onFilterTopic={filterByTopic}
                    onFilterSubtag={filterBySubtag}
                    onFilterProc={filterByProc}
                    onResetFilters={resetAllFilters}
                    recoveries={zeroRecoveries}
                    onApplyRecovery={(patch) =>
                      setFilters((prev) => ({ ...prev, ...patch }))
                    }
                    onOpenSyntax={() => setShowShortcuts(true)}
                  />
                </ErrorBoundary>
              </div>
            </>
          )}
        </div>
      </main>

      {/* Quiet Archival Footer */}
      <footer className="ex-footer">
        <div className="ex-container ex-footer-inner">
          <span>
            仅收录公开文献题录（不含 PDF 正文）· 本地离线运行 · 2016 年 CICC 未举办
          </span>
          <span className="ex-footer-mono">
            ISSCC 6,016 · CICC 3,589 · JSSC 8,318 · 共 17,923 条 · 按 ? 查看快捷键
          </span>
        </div>
      </footer>

      {/* Slide-Over Detail Drawer (#2321 + unmasked #1821) */}
      <DetailDrawer
        paper={drawerPaper}
        index={drawerIndex >= 0 ? drawerIndex : 0}
        total={sortedRows.length}
        open={drawerPaperId !== null}
        onClose={() => setDrawerPaperId(null)}
        onPrev={() => {
          if (drawerIndex > 0) {
            const nextIdx = drawerIndex - 1
            setDrawerPaperId(sortedRows[nextIdx].id)
            setFocusedIndex(nextIdx)
            listRef.current?.scrollToIndex(nextIdx)
          }
        }}
        onNext={() => {
          if (drawerIndex >= 0 && drawerIndex < sortedRows.length - 1) {
            const nextIdx = drawerIndex + 1
            setDrawerPaperId(sortedRows[nextIdx].id)
            setFocusedIndex(nextIdx)
            listRef.current?.scrollToIndex(nextIdx)
          }
        }}
        parsedQuery={parsedQuery}
        userStore={userStore}
        onToggleBookmark={handleToggleBookmark}
        onSetStatus={handleSetStatus}
        onSetNote={handleSetNote}
        onFilterAuthor={filterByAuthor}
        onFilterAff={filterByAff}
        onFilterTopic={filterByTopic}
        onFilterSubtag={filterBySubtag}
        onFilterProc={filterByProc}
        onToast={showToast}
      />

      {/* Shortcuts & Search Syntax Help Modal */}
      <ShortcutsModal
        open={showShortcuts}
        onClose={() => setShowShortcuts(false)}
        onRunExampleQuery={(q) => {
          setShowShortcuts(false)
          setFilters((prev) => ({
            ...prev,
            tab: 'explore',
            isRegex: false,
            scope: 'all',
            query: q,
          }))
        }}
      />

      {/* Subtle Bottom Toast */}
      {toastMsg && (
        <div className="ex-toast" role="status" aria-live="polite" data-testid="toast">
          {toastMsg}
        </div>
      )}
    </div>
  )
}
