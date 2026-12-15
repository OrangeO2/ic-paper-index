import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { paperLookupPath, paperPath, publicLink, readRoute, routeHash } from './lib/routes.js'
import { useLibrary } from './lib/useLibrary.js'
import { ChoiceMenu } from './components/ChoiceMenu.jsx'
import { FilterBar } from './components/FilterBar.jsx'
import { CompareDialog } from './components/CompareDialog.jsx'
import { useIndex, usePacks } from './lib/useIndex.js'
import { QueryInput } from './components/QueryInput.jsx'
import { OpeningFilm } from './components/OpeningFilm.jsx'
import { DetailDrawer } from './components/DetailDrawer.jsx'
import { ErrorBoundary } from './components/ErrorBoundary.jsx'
import { InsightsView } from './components/InsightsView.jsx'
import { ShortcutsModal } from './components/ShortcutsModal.jsx'
import { VirtualPaperList } from './components/VirtualPaperList.jsx'
import {
  META_TOPICS,
  OPTICAL_ONLY_PROCS,
  OPTICAL_ONLY_SUBTAGS,
  OPTICAL_TOPICS,
  SEARCH_SCOPES,
  SORT_OPTIONS,
  TOPIC_DISPLAY_ORDER,
  TOPIC_META,
  computeAnalytics,
  expandPaper,
  countActiveFilters,
  createDefaultFilters,
  downloadBlob,
  escapeBibTeX,
  exportUserBackup,
  formatDocTypeLabel,
  formatVenueBreakdownNote,
  formatVolTypeLabel,
  getSavedStats,
  makeTimestampSlug,
  paperToBibTeX,
  parseQuery,
  parseUserBackup,
  toBibTeX,
  toCSV,
  toIEEECitation,
  toJSON,
} from './lib/paperEngine.js'
import {
  BarChartDiagram,
  DAKOTA_COMPONENT_IDS,
  DotGridBackground,
  DownloadPicker,
  EXCLUDED_DAKOTA_IDS,
  MorphingDockNavbar,
  RangeNavigator,
  SmartToggleSwitch,
  StatsSection,
  copyTextToClipboard,
} from './vendor_dakota/index.js'

const NON_TECH_TOPIC = '编辑部/索引/更正/评论'
const YEARS_2000_2026 = Array.from({ length: 27 }, (_, i) => 2000 + i)
const SEARCH_PHRASES = [
  'ISSCC 2025 SAR ADC',
  'OFC 2025 CPO',
  '硅光 铌酸锂 MZM',
  '13.56 MHz 整流器',
  '上海交通大学 LDO',
  '(buck OR boost) 28nm',
  'doherty PA venue:TMTT',
  'venue:cleo-all frequency comb',
  '(GAA OR CFET) venue:VLSI',
  'author:Makinwa year:2020-2026',
]

const VENUE_GROUP_DEFS = [
  { id: 'ALL', label: '全部', match: () => true },
  { id: 'CONF', label: '会议', match: (m) => m.group === 'conference' },
  { id: 'JOUR', label: '期刊', match: (m) => m.group === 'journal' },
  { id: 'SSCS', label: '固态电路', match: (m) => ['ISSCC', 'CICC', 'VLSI', 'VLSI-C', 'VLSI-T', 'ESSERC', 'A-SSCC', 'JSSC', 'OJ-SSCS'].includes(m.code) },
  { id: 'VLSI', label: 'VLSI 系列', match: (m) => ['VLSI', 'VLSI-C', 'VLSI-T'].includes(m.code) },
  { id: 'RFMW', label: '射频 / 微波', match: (m) => m.pack === 'rf' },
  { id: 'CAS', label: '电路与系统', match: (m) => ['TCAS-I', 'TCAS-II'].includes(m.code) },
  { id: 'OPTICS_CORE', label: '光通信与硅光', match: (m) => m.pack === 'optics_core' },
  { id: 'OPTICS_BROAD', label: '泛光学刊会', match: (m) => m.pack === 'optics_broad' },
  { id: 'CLEO', label: 'CLEO 系列', match: (m) => ['CLEO', 'CLEO-EU', 'CLEO-PR'].includes(m.code) },
]

export default function App() {
  const manifest = window.PAPERS_MANIFEST
  const allVenues = manifest?.venues || []
  const venueMetaList = manifest?.venueMeta || []
  const venueMetaByCode = useMemo(
    () => Object.fromEntries(venueMetaList.map((m) => [m.code, m])),
    [venueMetaList]
  )

  const [initialRoute] = useState(() => readRoute(location.hash))
  const { packs, activePacks, preferred, urlPacks, applyRoute, togglePack } = usePacks(manifest, initialRoute)
  const activeVenueMeta = useMemo(() => venueMetaList.filter(m => activePacks.includes(m.pack)), [venueMetaList, activePacks])
  const activeCorpusTotal = manifest?.shards
    .filter(shard => activePacks.includes(shard.pack))
    .reduce((sum, shard) => sum + shard.count, 0) || 0
  const [filters, setFilters] = useState(initialRoute.filters)
  const exploreFilters = useRef(createDefaultFilters())
  const savedFilters = useRef({ ...createDefaultFilters(), tab: 'saved' })
  const [showSearchChart, setShowSearchChart] = useState(false)
  const [comparison, setComparison] = useState(null)
  const [userStore, setUserStore, saveFailed] = useLibrary()
  const [stripChartDim, setStripChartDim] = useState('topic') // 'topic' | 'aff'
  const [expandedIds, setExpandedIds] = useState(() => new Set())
  const [selectedIds, setSelectedIds] = useState(() => new Set())
  const [focusedIndex, setFocusedIndex] = useState(-1)
  const [drawerPaperId, setDrawerPaperId] = useState(initialRoute.paper)
  const [showShortcuts, setShowShortcuts] = useState(false)
  const [toastMsg, setToastMsg] = useState('')

  const searchInputRef = useRef(null)
  const listRef = useRef(null)
  const restoreInputRef = useRef(null)
  const toastTimerRef = useRef(null)
  const hadQueryRef = useRef(Boolean(initialRoute.filters.query))
  const savedNonQuerySortRef = useRef({ sortBy: 'year', sortDir: 'desc' })
  const manualSortDuringQueryRef = useRef(false)

  const showToast = useCallback((msg) => {
    setToastMsg(msg)
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    toastTimerRef.current = setTimeout(() => setToastMsg(''), 2200)
  }, [])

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

  // Replace partial queries while typing. Opening a paper creates one Back step.
  const lastPaper = useRef(initialRoute.paper)
  useEffect(() => {
    const hash = routeHash(filters, drawerPaperId, urlPacks)
    if (location.hash !== hash) {
      const push = !lastPaper.current && drawerPaperId && filters.tab !== 'saved'
      const url = location.href.split('#')[0] + hash
      if (push) history.pushState(null, '', url)
      else history.replaceState(null, '', url)
    }
    lastPaper.current = drawerPaperId
  }, [filters, drawerPaperId, urlPacks])
  useEffect(() => {
    const onHash = () => {
      const next = readRoute(location.hash)
      applyRoute(next)
      lastPaper.current = next.paper
      setDrawerPaperId(next.paper)
      hadQueryRef.current = !!next.filters.query
      setFilters(next.filters)
      setFocusedIndex(-1)
      setShowSearchChart(false)
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [applyRoute])

  function changePack(pack) {
    const turningOff = activePacks.includes(pack)
    const nextPacks = turningOff
      ? activePacks.filter(id => id !== pack)
      : packs.map(p => p.id).filter(id => id === pack || activePacks.includes(id))
    togglePack(pack)

    const nextHasOptics = nextPacks.some(id => id === 'optics_core' || id === 'optics_broad')
    const nextHasIcRf = nextPacks.some(id => id === 'ic' || id === 'rf')
    const optTopicSet = new Set(OPTICAL_TOPICS)
    const metaTopicSet = new Set(META_TOPICS)
    const optSubtagSet = new Set(OPTICAL_ONLY_SUBTAGS)
    const optProcSet = new Set(OPTICAL_ONLY_PROCS)

    if (turningOff) {
      setFilters(prev => ({
        ...prev,
        venues: prev.venues.filter(code => venueMetaByCode[code]?.pack !== pack),
        topics: prev.topics.filter(t => metaTopicSet.has(t) || (optTopicSet.has(t) ? nextHasOptics : nextHasIcRf)),
        subtags: nextHasOptics ? prev.subtags : prev.subtags.filter(t => !optSubtagSet.has(t)),
        procs: nextHasOptics ? prev.procs : prev.procs.filter(p => !optProcSet.has(p)),
      }))
    } else {
      const confCodes = activeVenueMeta.filter(m => m.group === 'conference').map(m => m.code)
      const jourCodes = activeVenueMeta.filter(m => m.group === 'journal').map(m => m.code)
      const isOnlyConf = confCodes.length > 0 && filters.venues.length === confCodes.length && confCodes.every(v => filters.venues.includes(v))
      const isOnlyJour = jourCodes.length > 0 && filters.venues.length === jourCodes.length && jourCodes.every(v => filters.venues.includes(v))
      if (isOnlyConf || isOnlyJour) {
        const targetGroup = isOnlyConf ? 'conference' : 'journal'
        const added = venueMetaList.filter(m => m.pack === pack && m.group === targetGroup).map(m => m.code)
        if (added.length) {
          setFilters(prev => ({ ...prev, venues: [...new Set([...prev.venues, ...added])] }))
        }
      }
    }
  }

  // Single-pass query + disjunctive facets + relevance ranking (with timing telemetry)
  const parsedQuery = useMemo(
    () => parseQuery(filters.query, filters.isRegex, filters.scope),
    [filters.query, filters.isRegex, filters.scope]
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

  const savedStore = filters.tab === 'saved' ? userStore : null
  const [narrow, setNarrow] = useState(() => matchMedia('(max-width: 720px)').matches)
  useEffect(() => {
    const media = matchMedia('(max-width: 720px)')
    const onChange = e => setNarrow(e.matches)
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])
  const focusedSearch = filters.tab === 'saved' || hasQueryText || filters.papers.length > 0
  const compactTools = focusedSearch || narrow
  const activeFilterCount = useMemo(
    () => countActiveFilters(filters, activeVenueMeta.length),
    [filters, activeVenueMeta.length]
  )
  const autoCollapseChart = compactTools || activeFilterCount > 0
  const stripExpanded = autoCollapseChart ? showSearchChart : userStore.stripExpanded
  const drawerKey = drawerPaperId?.toLowerCase()
  const wantChart = filters.tab === 'insights' || (filters.tab === 'explore' && stripExpanded)
  const [opening, setOpening] = useState(() => Boolean(window.__ORANGEO2_INTRO__))
  const { db, allRows, activeTotal, openingCount, hydrateMs, shardsLoaded, shardsTotal, shardErrors, queryResult, sortedRows,
    lastQueryMs, zeroRecoveries, analytics: computed, related, busy, error, engineBackend, wasmMemoryBytes, remoteMode, loadVisibleRows,
    getRowsByIds, getPaper, getRowAt, rowIndexForId } =
    useIndex(manifest, activePacks, preferred, filters, effectiveSortBy, effectiveSortDir, savedStore, wantChart, drawerKey, opening)
  const isLoadingShards = shardsLoaded < shardsTotal
  const incomplete = shardErrors.length > 0
  const skipOpening = useCallback(() => setOpening(false), [])
  const [homePrepared, setHomePrepared] = useState(false)
  const prepareHome = useCallback(() => setHomePrepared(true), [])
  const analytics = useMemo(() => computed || (db && wantChart ? computeAnalytics([], db) : null), [computed, db, wantChart])

  const savedStats = useMemo(() => getSavedStats(userStore), [userStore])
  const { publishedTotal, agendaTotal } = useMemo(() => {
    if (remoteMode) {
      let published = 0, agenda = 0
      for (const pack of activePacks) {
        const packVenues = activeVenueMeta.filter(meta => meta.pack === pack)
        const knownCount = packVenues.reduce((sum, meta) => sum + manifest.meta.byVenue[meta.code].total, 0)
        const packCount = manifest.shards.filter(shard => shard.pack === pack)
          .reduce((sum, shard) => sum + shard.count, 0)
        for (const meta of packVenues) {
          const counts = manifest.meta.byVenue[meta.code]
          agenda += counts.agenda
          published += filters.hideNonTech ? counts.technical : counts.annual + counts.tutorial
        }
        published += Math.max(0, packCount - knownCount)
      }
      return { publishedTotal: published, agendaTotal: agenda }
    }
    let publishedTotal = 0, agendaTotal = 0
    for (const row of allRows) {
      if (!activePacks.includes(venueMetaByCode[row.venue]?.pack)) continue
      if (row.isAgenda) agendaTotal++
      else if (!filters.hideNonTech || row.is_tech) publishedTotal++
    }
    return { publishedTotal, agendaTotal }
  }, [remoteMode, manifest, activeVenueMeta, filters.hideNonTech, allRows, activePacks, venueMetaByCode])
  const baseTotal = filters.recordScope === 'agenda' ? agendaTotal
    : filters.recordScope === 'published' ? publishedTotal : publishedTotal + agendaTotal

  // Keep drawer index in sync with current sortedRows
  const [remoteDrawerPaper, setRemoteDrawerPaper] = useState(null)
  const [remoteDrawerLoadedKey, setRemoteDrawerLoadedKey] = useState(null)
  useEffect(() => {
    let cancelled = false
    if (!remoteMode || !drawerKey) {
      setRemoteDrawerPaper(null)
      setRemoteDrawerLoadedKey(null)
      return () => { cancelled = true }
    }
    setRemoteDrawerPaper(null)
    setRemoteDrawerLoadedKey(null)
    getPaper(drawerKey).then(paper => {
      if (!cancelled) {
        setRemoteDrawerPaper(paper)
        setRemoteDrawerLoadedKey(drawerKey)
      }
    }).catch(() => {
      if (!cancelled) {
        setRemoteDrawerPaper(null)
        setRemoteDrawerLoadedKey(drawerKey)
      }
    })
    return () => { cancelled = true }
  }, [remoteMode, drawerKey, getPaper, shardsLoaded])

  const drawerIndex = useMemo(() => {
    if (!drawerKey) return -1
    if (remoteMode && remoteDrawerPaper) return rowIndexForId(remoteDrawerPaper.id)
    const index = sortedRows.findIndex(p => p?._doi === drawerKey)
    if (index >= 0) return index
    const path = paperLookupPath(drawerKey)
    return sortedRows.findIndex(p => p && paperPath(p.doi) === path)
  }, [sortedRows, drawerKey, remoteMode, remoteDrawerPaper, rowIndexForId])

  const drawerPaper = useMemo(() => {
    if (!drawerKey) return null
    if (remoteMode) return remoteDrawerPaper
    const path = paperLookupPath(drawerKey)
    const ref = drawerIndex >= 0 ? sortedRows[drawerIndex] : allRows.find(p => p._doi === drawerKey) ||
      allRows.find(p => paperPath(p.doi) === path)
    return ref ? expandPaper(ref) : null
  }, [drawerKey, drawerIndex, sortedRows, allRows, remoteMode, remoteDrawerPaper])

  useEffect(() => {
    document.title = drawerPaper
      ? drawerPaper.titlePlain + ' · ' + drawerPaper.venue + ' ' + drawerPaper.year
      : 'IEEE 集成电路与微波论文库 · IC & Microwave Paper Index（2000–2026）'
  }, [drawerPaper])
  const folderNames = useMemo(() => [...new Set(Object.values(userStore.folders))].sort(), [userStore.folders])
  useEffect(() => {
    if (remoteMode && remoteDrawerLoadedKey !== drawerKey) return
    if (drawerPaperId && !drawerPaper && !isLoadingShards && !busy) {
      showToast(incomplete ? '部分刊物未加载，请刷新后重试' : '未找到链接中的题录')
      setDrawerPaperId(null)
    }
  }, [remoteMode, remoteDrawerLoadedKey, drawerKey, drawerPaperId, drawerPaper, isLoadingShards, incomplete, busy, showToast])
  // Expose lightweight read-only diagnostic handle for QA & verification
  useEffect(() => {
    if (busy) return
    const getFilteredRows = () => remoteMode ? getRowsByIds(null) : sortedRows.map(expandPaper)
    const getAllRows = () => remoteMode ? getRowsByIds(null, 'allRows') : allRows.map(expandPaper)
    const exportDiagnostic = (format, rows) => rows ? format(rows)
      : remoteMode ? getFilteredRows().then(format) : format(getFilteredRows())
    window.__EXPLORER_DIAG__ = {
      version: '2.5.0',
      recordScope: filters.recordScope,
      agendaCount: queryResult.facets?.agendaCount || 0,
      corpusTotal: activeTotal,
      localRowCacheLength: allRows.length,
      shardsLoaded,
      shardsTotal,
      engineBackend,
      wasmMemoryBytes,
      baseTotal,
      activePacks,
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
        toCSV: rows => exportDiagnostic(toCSV, rows),
        toBibTeX: rows => exportDiagnostic(toBibTeX, rows),
        toJSON: rows => exportDiagnostic(toJSON, rows),
        toIEEECitation,
        escapeBibTeX,
        getFilteredRows,
        getAllRows,
      },
    }
    window.__PAPER_EXPLORER__ = {
      getAllRows,
      getAllRowCount: () => activeTotal,
      isBookmarked: doi => Boolean(userStore.bookmarks?.[doi]),
    }
  }, [
    allRows, sortedRows, activeTotal, activePacks, baseTotal, hydrateMs, lastQueryMs, filters,
    effectiveSortBy, effectiveSortDir, parsedQuery.valid, parsedQuery.notice,
    zeroRecoveries.length, savedStats.total, userStore, busy, remoteMode, engineBackend, wasmMemoryBytes, getRowsByIds,
  ])

  /* ---------- Filter & User Store Handlers ---------- */
  const setTab = useCallback((nextTab) => {
    const tab = nextTab === 'tutorials' ? 'explore' : nextTab
    let next = filters
    if (tab === 'saved' && filters.tab !== 'saved') {
      exploreFilters.current = filters
      next = savedFilters.current
    } else if (tab !== 'saved' && filters.tab === 'saved') {
      savedFilters.current = filters
      next = exploreFilters.current
    }
    hadQueryRef.current = Boolean(next.query.trim())
    setFilters({ ...next, tab, ...(nextTab === 'tutorials' ? { tutorialOnly: true, eaOnly: false } : {}) })
    setFocusedIndex(-1)
    setShowSearchChart(false)
    window.scrollTo({ top: 0, behavior: 'auto' })
  }, [filters])

  const copyLink = async (target, paper) => {
    const ok = await copyTextToClipboard(publicLink(target, paper, paper ? undefined : urlPacks))
    showToast(ok ? (paper ? '已复制单篇链接' : target.papers.length ? '已复制文献清单链接' : '已复制检索链接') : '复制失败，请检查剪贴板权限')
  }

  const hiddenSelected = useMemo(() => {
    if (!selectedIds.size) return 0
    if (!remoteMode) {
      return selectedIds.size - sortedRows.reduce((sum, row) => sum + Number(Boolean(row && selectedIds.has(row.id))), 0)
    }
    let inResult = 0
    for (const id of selectedIds) if (rowIndexForId(id) >= 0) inResult++
    return selectedIds.size - inResult
  }, [selectedIds, sortedRows, rowIndexForId, remoteMode])

  const searchHash = routeHash(filters, null, urlPacks)
  const pinned = userStore.searches.some(item => item.hash === searchHash)
  const togglePinned = () => {
    const name = [filters.query.trim(), ...filters.venues, ...filters.subtags, ...filters.procs,
      ...filters.topics, ...filters.docTypes, ...filters.normAffs, filters.author,
      filters.tutorialOnly && '会议短课', filters.eaOnly && '在线优先',
      filters.recordScope === 'published' && '出版题录', filters.recordScope === 'agenda' && '会议议程',
      filters.papers.length && ('清单 ' + filters.papers.length + ' 篇'),
      ...(filters.yearRange.join('-') !== '2000-2026' ? [filters.yearRange.join('–')] : [])]
      .filter(Boolean).join(' · ') || '自定义筛选'
    setUserStore(prev => ({ ...prev, searches: pinned
      ? prev.searches.filter(s => s.hash !== searchHash)
      : [...prev.searches, { name, hash: searchHash }] }))
    showToast(pinned ? '已移除保存的检索' : '已保存，可从首页或收藏页打开')
  }

  const resetAllFilters = useCallback(() => {
    hadQueryRef.current = false
    manualSortDuringQueryRef.current = false
    savedNonQuerySortRef.current = { sortBy: 'year', sortDir: 'desc' }
    setFilters((prev) => ({
      ...createDefaultFilters(),
      tab: prev.tab,
    }))
    setShowSearchChart(false)
    setSelectedIds(new Set())
    setExpandedIds(new Set())
    setFocusedIndex(-1)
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
    if (turningOnNonTech) showToast('已自动显示非技术与重复题录')
  }, [filters.topics, filters.hideNonTech, showToast])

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

  const assignFolder = useCallback((papers, value) => {
    const name = value.trim()
    setUserStore(prev => {
      const folders = { ...prev.folders }
      const bookmarks = { ...prev.bookmarks }
      for (const { doi } of papers) {
        if (name) { folders[doi] = name; bookmarks[doi] = true }
        else delete folders[doi]
      }
      return { ...prev, folders, bookmarks }
    })
    showToast(name ? '已加入「' + name + '」' : '已移出文件夹')
  }, [showToast])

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
    setDrawerPaperId(paper.doi)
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
    if (turningOnNonTech) showToast('已自动显示非技术与重复题录')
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
    if (autoShowNonTech) showToast('已自动显示非技术与重复题录')
  }, [filters.hideNonTech, filters.topics, filters.yearRange, showToast])

  const handleSelectVenueYear = useCallback((year, venueKey) => {
    setFilters((prev) => {
      const vValid = allVenues.includes(venueKey)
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
  }, [allVenues])

  const handleSelectRankItem = useCallback((dim, label) => {
    if (dim === 'aff') filterByAff(label)
    else if (dim === 'author') filterByAuthor(label)
    else if (dim === 'subtag') filterBySubtag(label)
    else if (dim === 'proc') filterByProc(label)
    window.scrollTo({ top: 0, behavior: 'auto' })
  }, [filterByAff, filterByAuthor, filterBySubtag, filterByProc])

  /* ---------- Exports & Backup / Restore ---------- */
  const getExportTarget = useCallback(async () => {
    if (selectedIds.size > 0) {
      const rows = await getRowsByIds([...selectedIds], 'batch')
      return { rows, tag: `selected_${rows.length}` }
    }
    if (busy || isLoadingShards) return { rows: [], tag: '' }
    const prefix = isLoadingShards || incomplete ? 'partial_' : ''
    const rows = await getRowsByIds(null, 'exportRows')
    return { rows, tag: `${prefix}${filters.tab}_${rows.length}` }
  }, [selectedIds, filters.tab, isLoadingShards, incomplete, busy, getRowsByIds])

  const handleExportCSV = useCallback(async (personal = false) => {
    const { rows, tag } = await getExportTarget()
    if (!rows.length) { showToast(busy || isLoadingShards ? '检索尚未完成，请稍后导出' : '当前无可导出记录'); return }
    const csv = toCSV(rows, personal === true ? { personal: userStore } : undefined)
    downloadBlob(csv, `ieee_ssc_${personal === true ? 'personal_' : ''}${tag}_${makeTimestampSlug()}.csv`, 'text/csv;charset=utf-8')
    showToast(`已导出 ${rows.length.toLocaleString()} 条 CSV（UTF-8 BOM）`)
  }, [getExportTarget, userStore, showToast])

  const handleExportBib = useCallback(async () => {
    const { rows, tag } = await getExportTarget()
    if (!rows.length) { showToast(busy || isLoadingShards ? '检索尚未完成，请稍后导出' : '当前无可导出记录'); return }
    const bib = toBibTeX(rows)
    downloadBlob(bib, `ieee_ssc_${tag}_${makeTimestampSlug()}.bib`, 'application/x-bibtex;charset=utf-8')
    showToast(`已导出 ${rows.length.toLocaleString()} 条 BibTeX`)
  }, [getExportTarget, showToast])

  const handleExportJSON = useCallback(async (personal = false) => {
    const { rows, tag } = await getExportTarget()
    if (!rows.length) { showToast(busy || isLoadingShards ? '检索尚未完成，请稍后导出' : '当前无可导出记录'); return }
    const json = toJSON(rows, personal === true ? { personal: userStore } : undefined)
    downloadBlob(json, `ieee_ssc_${personal === true ? 'personal_' : ''}${tag}_${makeTimestampSlug()}.json`, 'application/json;charset=utf-8')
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
          noteCopies: { ...prev.noteCopies, ...parsed.noteCopies },
          folders: { ...prev.folders, ...parsed.folders },
          metrics: { ...prev.metrics, ...parsed.metrics },
          searches: [...prev.searches, ...parsed.searches.filter(item => !prev.searches.some(s => s.hash === item.hash))],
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

  const handleBatchBookmark = useCallback(async () => {
    const targets = await getRowsByIds([...selectedIds], 'batch')
    const papers = targets.filter(p => p.doi)
    if (!papers.length) return
    setUserStore((prev) => {
      const nextBm = { ...prev.bookmarks }
      for (const p of papers) nextBm[p.doi] = true
      return { ...prev, bookmarks: nextBm }
    })
    showToast(`已批量收藏 ${papers.length} 条记录`)
  }, [selectedIds, getRowsByIds, setUserStore, showToast])

  /* ---------- Global Keyboard Shortcuts ---------- */
  useEffect(() => {
    const focusSearch = () => {
      if (filters.tab === 'insights') setTab('explore')
      if (drawerPaperId) setDrawerPaperId(null)
      window.scrollTo({ top: 0, behavior: 'instant' })
      requestAnimationFrame(() => {
        searchInputRef.current?.focus({ preventScroll: true })
        searchInputRef.current?.select()
      })
    }
    const onKey = (e) => {
      if (document.querySelector('dialog[open]') || e.isComposing) return
      const tag = (e.target?.tagName || '').toUpperCase()
      const inField = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        focusSearch()
        return
      }

      if (e.key === 'Escape') {
        if (showShortcuts) { setShowShortcuts(false); return }
        if (drawerPaperId !== null) { setDrawerPaperId(null); return }
        if (inField && e.target === searchInputRef.current) {
          e.target.blur()
        }
        return
      }

      if (inField || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key === 'Enter' && e.target.closest?.('button,a,[role=tablist]')) return

      if (e.key === '/') {
        e.preventDefault()
        focusSearch()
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
      } else if (e.key === 'Enter' && drawerPaperId === null && focusedIndex >= 0) {
        e.preventDefault()
        getRowAt(focusedIndex).then(row => { if (row?.doi) setDrawerPaperId(row.doi) })
      } else if (e.key.toLowerCase() === 'b') {
        const target =
          drawerPaper || (focusedIndex >= 0 ? sortedRows[focusedIndex] : null)
        if (target?.doi) {
          e.preventDefault()
          handleToggleBookmark(target.doi)
        } else if (focusedIndex >= 0) {
          e.preventDefault()
          getRowAt(focusedIndex).then(row => { if (row?.doi) handleToggleBookmark(row.doi) })
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [
    filters.tab,
    showShortcuts,
    drawerPaperId,
    sortedRows,
    getRowAt,
    focusedIndex,
    drawerPaper,
    handleToggleBookmark,
    setTab,
  ])

  /* ---------- Derived Component Option Lists ---------- */
  const facets = queryResult.facets

  const heroStats = useMemo(() => {
    const stats = filters.tab === 'insights'
    const mv = (stats ? analytics?.byVenue : facets?.matchedVenueCounts) || {}
    const withAgenda = !stats && facets?.agendaCount > 0
    let confTotal = 0
    let jourTotal = 0
    let activeVenuesCount = 0
    for (let i = 0; i < venueMetaList.length; i++) {
      const m = venueMetaList[i]
      const c = mv[m.code] || 0
      if (c > 0) activeVenuesCount++
      if (m.group === 'journal') jourTotal += c
      else confTotal += c
    }
    const hasFilter = activeFilterCount > 0
    const primaryLabel =
      filters.tab === 'saved'
        ? hasFilter ? '筛选结果' : '已收藏'
        : hasFilter ? '筛选结果' : withAgenda ? '全部记录' : '全部论文'
    return [
      { value: stats ? analytics?.total || 0 : sortedRows.length, label: primaryLabel },
      { value: confTotal, label: withAgenda ? '会议记录' : '会议论文' },
      { value: jourTotal, label: '期刊论文' },
      { value: activeVenuesCount, label: '命中刊物' },
    ]
  }, [sortedRows.length, facets, analytics, venueMetaList, filters.tab, activeFilterCount])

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
        ? `已勾选 ${selectedIds.size} 条`
        : `${sortedRows.length.toLocaleString()} 条`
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
        id: 'personal-csv',
        label: '个人 CSV（含笔记）',
        info: '含收藏与阅读状态',
        lineAbove: true,
        onSelect: () => handleExportCSV(true),
      },
      {
        id: 'personal-json',
        label: '个人 JSON（含笔记）',
        info: '含收藏与阅读状态',
        onSelect: () => handleExportJSON(true),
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

  const hasActiveOptics = activePacks.some(id => id === 'optics_core' || id === 'optics_broad')
  const hasActiveIcRf = activePacks.some(id => id === 'ic' || id === 'rf')

  const packMetaById = useMemo(() => {
    const out = {}
    for (const pack of packs) {
      const members = venueMetaList.filter(m => m.pack === pack.id)
      const paperCount = manifest?.shards
        .filter(s => s.pack === pack.id)
        .reduce((sum, s) => sum + s.count, 0) || 0
      out[pack.id] = {
        venueCount: members.length,
        paperCount,
        venues: members.map(m => m.code),
      }
    }
    return out
  }, [packs, venueMetaList, manifest])

  const topicTabItems = useMemo(() => {
    if (!db || !facets) return []
    const idxMap = Object.fromEntries(db.topics.map((t, i) => [t, i]))
    const optSet = new Set(OPTICAL_TOPICS)
    const metaSet = new Set(META_TOPICS)
    const selected = new Set(filters.topics)
    const ordered = [
      ...TOPIC_DISPLAY_ORDER.filter(t => !optSet.has(t) && !metaSet.has(t)),
      ...OPTICAL_TOPICS,
      ...META_TOPICS,
    ]
    return ordered
      .filter((t) => idxMap[t] !== undefined)
      .map((t) => ({
        value: t,
        label: TOPIC_META[t]?.short || t,
        count: facets.topicCounts[idxMap[t]] || 0,
        title: t,
        domain: optSet.has(t) ? 'optics' : metaSet.has(t) ? 'meta' : 'ic',
      }))
      .filter((item) => {
        if (selected.has(item.value) || item.count > 0) return true
        if (item.domain === 'optics') return hasActiveOptics
        if (item.domain === 'ic') return hasActiveIcRf
        if (item.value === '编辑部/索引/更正/评论') return !filters.hideNonTech
        return true
      })
  }, [db, facets, filters.topics, filters.hideNonTech, hasActiveOptics, hasActiveIcRf])

  const subtagComboItems = useMemo(() => {
    if (!db || !facets) return []
    const optOnly = new Set(OPTICAL_ONLY_SUBTAGS)
    const selected = new Set(filters.subtags)
    return db.subtags
      .map((label, i) => ({ value: label, label, count: facets.subtagCounts[i] || 0 }))
      .filter(item => selected.has(item.value) || item.count > 0 || (hasActiveOptics && optOnly.has(item.value)) || (hasActiveIcRf && !optOnly.has(item.value)))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
  }, [db, facets, filters.subtags, hasActiveOptics, hasActiveIcRf])

  const procComboItems = useMemo(() => {
    if (!db || !facets) return []
    const optOnly = new Set(OPTICAL_ONLY_PROCS)
    const selected = new Set(filters.procs)
    return db.procs
      .map((label, i) => ({ value: label, label, count: facets.procCounts[i] || 0 }))
      .filter(item => selected.has(item.value) || item.count > 0 || (hasActiveOptics && optOnly.has(item.value)) || (hasActiveIcRf && !optOnly.has(item.value)))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
  }, [db, facets, filters.procs, hasActiveOptics, hasActiveIcRf])

  // Compact strip series & ranking data
  const stripBrushSeries = useMemo(() => {
    if (!facets) return YEARS_2000_2026.map(() => 0)
    const b = facets.brushByVenueYear || {}
    return YEARS_2000_2026.map((_, i) => {
      let s = 0
      for (let v = 0; v < allVenues.length; v++) {
        const arr = b[allVenues[v]]
        if (arr) s += arr[i] || 0
      }
      return s
    })
  }, [facets, allVenues])

  const stripBrushBreakdown = useMemo(() => {
    if (!facets) return []
    const b = facets.brushByVenueYear || {}
    return YEARS_2000_2026.map((y, i) => {
      const items = []
      for (let v = 0; v < allVenues.length; v++) {
        const code = allVenues[v]
        const val = b[code]?.[i] || 0
        if (val > 0) items.push({ label: code, value: val })
      }
      items.sort((a, b2) => b2.value - a.value)
      const notes = []
      if (y === 2016) notes.push('CICC 2016 未举办')
      if (y === 2020 && venueMetaByCode.ESSERC) notes.push('ESSCIRC 2020 停办')
      if (y === 2022 && venueMetaByCode.VLSI) notes.push('VLSI 两会合并')
      return {
        year: y,
        items: items.slice(0, 6),
        note: notes.length ? notes.join(' · ') : undefined,
      }
    })
  }, [facets, allVenues, venueMetaByCode])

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
          note: formatVenueBreakdownNote(t.byVenue, allVenues, 4),
        }))
    }
    return analytics.topNormAffs.slice(0, 7).map((a) => ({
      label: a.name,
      fullLabel: a.name,
      rawKey: a.name,
      value: a.total,
      note: formatVenueBreakdownNote(a.byVenue, allVenues, 4),
    }))
  }, [analytics, stripChartDim, allVenues])

  // Active dismissible filter chips
  const venueGroups = useMemo(() => VENUE_GROUP_DEFS.map(({ id, label, match }) => ({
    value: id, label, venues: id === 'ALL' ? [] : activeVenueMeta.filter(match).map(m => m.code),
  })).filter(group => group.value === 'ALL' || group.venues.length), [activeVenueMeta])
  const activeVenueGroup = venueGroups.find(group =>
    group.venues.length === filters.venues.length && group.venues.every(v => filters.venues.includes(v)))
  const activeChips = useMemo(() => {
    const chips = []
    const q = filters.query.trim()
    if (q && (filters.tab === 'insights' || filters.isRegex)) {
      chips.push({ key: 'q', label: q, onRemove: () => setFilters(p => ({ ...p, query: '' })) })
    } else if (q) {
      for (const { start, without, label } of parsedQuery.recognized) {
        chips.push({
          key: 'term-' + start, label,
          onRemove: () => setFilters(p => ({ ...p, query: without })),
        })
      }
    }
    if (filters.papers.length) {
      chips.push({ key: 'papers', label: '文献清单 · ' + filters.papers.length,
        onRemove: () => setFilters(p => ({ ...p, papers: [] })) })
    }
    if (filters.tab === 'saved' && filters.folder) {
      chips.push({ key: 'folder', label: '文件夹 · ' + filters.folder,
        onRemove: () => setFilters(p => ({ ...p, folder: '' })) })
    }
    if (filters.venues.length && activeVenueGroup) {
      chips.push({ key: 'group', label: '来源 · ' + activeVenueGroup.label,
        onRemove: () => setFilters(p => ({ ...p, venues: [] })) })
    } else for (const v of filters.venues) {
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
    if (filters.recordScope !== 'all') {
      chips.push({
        key: 'recordScope',
        label: filters.recordScope === 'agenda' ? '仅会议议程' : '仅出版题录',
        onRemove: () => setFilters((p) => ({ ...p, recordScope: 'all' })),
      })
    }
    if (!filters.hideNonTech) {
      chips.push({
        key: 'nontech',
        label: '含非技术与重复项',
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
  }, [filters, parsedQuery, activeVenueGroup])

  // Graceful missing database screen
  if (!manifest || !db) {
    return (
      <div className="ex-app" style={{ padding: 48, textAlign: 'center' }}>
        <h1 style={{ fontFamily: 'var(--font-serif)', fontWeight: 500 }}>
          未检测到离线数据库清单 data/manifest.js
        </h1>
        <p style={{ color: '#6B7280' }}>
          请确认 <code>./data/manifest.js</code> 与 <code>./data/venues/*.js</code> 和{' '}
          <code>index.html</code> 位于同一目录结构下。
        </p>
      </div>
    )
  }

  // Start indexing right away. Keep expensive widgets out of the first video frame.
  const showOpening = opening && isLoadingShards && !error && !incomplete
  const film = <OpeningFilm loading={showOpening} loaded={openingCount ?? (remoteMode ? activeTotal : allRows.length)}
    total={activeCorpusTotal} onSkip={skipOpening} onPrepare={prepareHome} />
  if (showOpening && !homePrepared) return <div className="ex-app">{film}</div>

  return (
    <div className={`ex-app${focusedSearch ? ' is-searching' : ''}`}>
      {film}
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
      <h1 className="ex-sr-only">IEEE 集成电路与微波论文库</h1>
      <header className="ex-topbar">
        <div className="ex-container ex-topbar-inner">
          <button
            type="button"
            className="ex-brand"
            onClick={() => setTab('explore')}
            title="返回论文列表"
          >
            <img className="ex-site-mark" src="./data/brand/OrangeO2-Mark.svg" width="38" height="34" alt="O²" />
            <span className="ex-brand-text">
              <span className="ex-brand-en">集成电路 · 射频 · 光子学论文库</span>
              <span className="ex-brand-short">IC · RF · 光学论文库</span>
              <span className="ex-brand-cn">
                {isLoadingShards && !error
                  ? <span data-testid="shard-progress">加载题录 {shardsLoaded}/{shardsTotal}</span>
                  : activeVenueMeta.length < venueMetaList.length
                  ? `已启用 ${activeVenueMeta.length} / ${venueMetaList.length} 刊（2000–2026）`
                  : `${activeVenueMeta.length} 刊（2000–2026）`}
              </span>
            </span>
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
                icon={!narrow}
                onPrimaryClick={() => handleExportCSV()}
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

      {error && <div role="alert" className="ex-regex-error">{error}</div>}
      {incomplete && (
        <div role="alert" className="ex-regex-error" data-testid="incomplete-data">
          未完整载入 {shardErrors.join('、')}。已载入 {activeTotal.toLocaleString()} / {activeCorpusTotal.toLocaleString()} 条，检索与统计仅覆盖这些条目。
        </div>
      )}
      {saveFailed && (
        <div role="alert" className="ex-regex-error" data-testid="storage-error">
          本地保存失败。请在关闭页面前导出收藏与笔记备份。
        </div>
      )}

      {/* Hero KPI Band w/ subtle #0007 Dot Grid Background & live #0035 Stats Section */}
      {!focusedSearch && <div className="ex-hero-band">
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
      </div>}

      {/* Main Content */}
      <main className="ex-main">
        <div className="ex-container">
          {filters.tab === 'insights' ? (
            <ErrorBoundary label="InsightsView">
              {activeChips.length > 0 && (
                <div className="ex-chips-bar" style={{ marginBottom: 16 }}>
                  {filters.subtags.length > 1 && <span className="ex-filter-key">
                    {filters.subtagMode === 'and' ? '同时满足各方向' : '满足任一方向'}
                  </span>}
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
                baseTotal={publishedTotal}
                db={db}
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
                  <ChoiceMenu label="收藏文件夹" value={filters.folder}
                    options={[{ value: '', label: '全部文件夹' }, ...folderNames.map(name => ({ value: name, label: name }))]}
                    onChange={folder => setFilters(p => ({ ...p, folder }))} />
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
                      <QueryInput
                        ref={searchInputRef}
                        value={filters.query}
                        onChange={(val) => {
                          if (!hasQueryText) {
                            setShowSearchChart(false)
                          }
                          setFocusedIndex(-1)
                          setFilters(p => ({ ...p, query: val }))
                        }}
                        onClear={() => setFilters((p) => ({ ...p, query: '' }))}
                        phrases={filters.tab === 'saved' ? ['搜索收藏中的题录和笔记'] : SEARCH_PHRASES}
                        focusedPlaceholder={filters.tab === 'saved' ? '搜索收藏中的题录和笔记' : '试试 2025 ISSCC SAR ADC、OFC 硅光 CPO、无线供电或 DOI 链接'}
                        ariaLabel="搜索论文"
                        radius={12}
                        borderColor={!parsedQuery.valid ? '#DC2626' : '#E5E7EB'}
                        focusBorderColor={!parsedQuery.valid ? '#DC2626' : '#2563EB'}
                        background="#FFFFFF"
                        rightSlot={
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <ChoiceMenu compact label="搜索范围" testId="search-scope-select" value={filters.scope}
                              onChange={scope => setFilters(p => ({ ...p, scope }))}
                              options={SEARCH_SCOPES.map(sc => ({ ...sc, label: sc.value === 'all'
                                ? (filters.tab === 'saved' ? (narrow ? '含笔记' : '题录和笔记') : (narrow ? '全部' : sc.label))
                                : (narrow ? sc.label.replace('仅', '') : sc.label) }))} />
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

                {userStore.searches.length > 0 && (!hasQueryText || filters.tab === 'saved') && (
                  <div className="ex-pins">
                    <span>已保存的检索</span>
                    {userStore.searches.map(item => <div className="ex-pin" key={item.hash}>
                      <a title={item.name} href={item.hash}>{item.name}</a>
                      <button className="ex-chip-x" onClick={() => setUserStore(prev => ({
                        ...prev, searches: prev.searches.filter(s => s.hash !== item.hash)
                      }))} aria-label={'删除检索 ' + item.name}>×</button>
                    </div>)}
                  </div>
                )}
                <FilterBar key={filters.tab} filters={filters} setFilters={setFilters}
                  db={db} venues={activeVenueMeta} facets={facets}
                  packs={packs} activePacks={activePacks} packMeta={packMetaById} isLoadingShards={isLoadingShards}
                  onPackChange={changePack} total={sortedRows.length}
                  groups={venueGroups} activeGroup={activeVenueGroup}
                  topicItems={topicTabItems} subtagItems={subtagComboItems} procItems={procComboItems}
                  toggleTopic={toggleTopic} onYears={handleChangeYearRange}
                  onReset={() => setFilters(p => ({
                    ...createDefaultFilters(), tab: p.tab, query: p.query, isRegex: p.isRegex, scope: p.scope,
                    sortBy: p.sortBy, sortDir: p.sortDir, papers: p.papers, savedFilter: p.savedFilter, folder: p.folder,
                  }))} />
                {compactTools && (hasQueryText || (filters.tab === 'explore' && activeFilterCount > 0)) && (
                  <div className="ex-search-tools-inline">
                    {filters.tab === 'explore' && <>
                      <button className="ex-link-btn" aria-expanded={showSearchChart}
                        onClick={() => setShowSearchChart(v => !v)}>{showSearchChart ? '收起趋势' : '年度趋势'}</button>
                      {!filters.isRegex && activeFilterCount > 0 && <>
                        <button className="ex-link-btn" aria-pressed={pinned}
                          onClick={togglePinned}>{pinned ? '已保存' : '保存检索'}</button>
                        <button className="ex-link-btn" onClick={() => copyLink(filters)}>复制检索链接</button>
                      </>}
                    </>}
                    {hasQueryText && <button className="ex-link-btn" onClick={resetAllFilters}>重置</button>}
                  </div>
                )}
              </section>

              {/* Compact Collapsible Analytics Strip (DEFAULT EXPANDED) */}
              {filters.tab === 'explore' && (!compactTools || stripExpanded) && (
                <section className="ex-strip-card" aria-label="年度趋势">
                  <div className={`ex-strip-head ${!stripExpanded ? 'is-collapsed' : ''}`}>
                    <div className="ex-strip-title-group">
                      <span className="ex-strip-title">年度趋势</span>
                      <span className="ex-strip-note">
                        {filters.yearRange[0]}–{filters.yearRange[1]} · 注：2016 CICC 未举办 · 2020 ESSCIRC 停办 · 2022 起 VLSI 合并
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
                        aria-expanded={stripExpanded}
                        onClick={() =>
                          autoCollapseChart ? setShowSearchChart(v => !v) : setUserStore((prev) => ({
                            ...prev,
                            stripExpanded: !prev.stripExpanded,
                          }))
                        }
                      >
                        {stripExpanded ? '收起' : '展开'}
                      </button>
                    </div>
                  </div>

                  {stripExpanded && (
                    <div className="ex-strip-body">
                      <div className="ex-strip-pane" data-dakota-id="3048">
                        <div className="ex-pane-head">
                          <span className="ex-pane-label">2000–2026 各年命中记录</span>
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
                              unit="条"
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
                              series={[{ key: 'value', label: '记录数', color: '#18181B' }]}
                              orientation="horizontal"
                              rowHeight={28}
                              labelWidth={112}
                              borderless={true}
                              showGrid={true}
                              showValues={true}
                              showTooltip={true}
                              showLegend={false}
                              barRadius={4}
                              unit="条"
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
                  {filters.subtags.length > 1 && <span className="ex-filter-key">
                    {filters.subtagMode === 'and' ? '同时满足各方向' : '满足任一方向'}
                  </span>}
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
                  {!hasQueryText && <button type="button" className="ex-link-btn" onClick={resetAllFilters}
                    data-testid="reset-filters-btn">重置</button>}
                </div>
              )}

              {/* Batch Selection Bar */}
              {selectedIds.size > 0 && (
                <div className="ex-batch-bar" data-testid="batch-bar">
                  <span className="tnum">
                    已勾选 <strong>{selectedIds.size}</strong> 条{hiddenSelected > 0 && `，其中 ${hiddenSelected} 条不在当前结果中`}
                  </span>
                  <div className="ex-batch-ops">
                    <button type="button" className="ex-btn-sm is-primary"
                      onClick={async () => setComparison((await getExportTarget()).rows)}>论文对比</button>
                    <button type="button" className="ex-btn-sm" onClick={async () => {
                      const rows = (await getExportTarget()).rows
                      copyLink({ ...createDefaultFilters(), papers: rows.map(p => p.doi),
                        hideNonTech: rows.every(p => p.is_tech || p.isAgenda) })
                    }}>复制清单链接</button>
                    <form className="ex-folder-form" onSubmit={async e => {
                      e.preventDefault()
                      const name = e.currentTarget.elements.folder.value.trim()
                      if (name) assignFolder((await getExportTarget()).rows, name)
                    }}>
                      <input name="folder" aria-label="批量收藏文件夹" list="ex-folders" maxLength={64} placeholder="文件夹名称" />
                      <button type="submit" className="ex-btn-sm">加入文件夹</button>
                    </form>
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
              <div className="ex-results-bar" aria-busy={busy || isLoadingShards}>
                <div className="ex-results-left">
                  <span className="ex-results-count" data-testid="results-count" role="status" aria-atomic="true" aria-busy={busy || isLoadingShards}>
                    {isLoadingShards && <span className="ex-loading-hint">载入中 · </span>}
                    {facets.agendaCount > 0 ? (
                      <>
                        共 <strong>{sortedRows.length.toLocaleString()}</strong> 条
                        <span className="ex-count-mono" data-testid="agenda-count">
                          {' '}（出版题录 {(sortedRows.length - facets.agendaCount).toLocaleString()} · 会议议程 {facets.agendaCount}）
                        </span>
                      </>
                    ) : filters.tab === 'explore' ? (
                      sortedRows.length < baseTotal ? (
                        <>
                          筛选出 <strong>{sortedRows.length.toLocaleString()}</strong> 条
                          <span style={{ color: '#6B7280', marginLeft: 4, fontSize: 12 }}>
                            （共 {baseTotal.toLocaleString()} 条{!filters.hideNonTech ? '，含非技术与重复项' : ''}）
                          </span>
                        </>
                      ) : !filters.hideNonTech ? (
                        <>
                          共 <strong>{sortedRows.length.toLocaleString()}</strong> 条
                          <span style={{ color: '#6B7280', marginLeft: 4, fontSize: 12 }}>
                            （含非技术与重复项）
                          </span>
                        </>
                      ) : (
                        <>
                          共 <strong>{sortedRows.length.toLocaleString()}</strong> 条
                        </>
                      )
                    ) : (
                      <>
                        共 <strong>{sortedRows.length.toLocaleString()}</strong> 条
                      </>
                    )}
                  </span>
                </div>

                <div className="ex-results-right">
                  {narrow && !activeFilterCount && filters.tab === 'explore' && !stripExpanded &&
                    <button type="button" className="ex-btn-sm" onClick={() => setShowSearchChart(true)}>年度趋势</button>}
                  {!compactTools && activeFilterCount > 0 && !filters.isRegex && <>
                    <button className="ex-btn-sm" aria-pressed={pinned} onClick={togglePinned}>{pinned ? '已保存' : '保存检索'}</button>
                    <button className="ex-btn-sm" onClick={() => copyLink(filters)}>复制检索链接</button>
                  </>}
                  {!narrow && selectedIds.size === 0 && sortedRows.length > 0 &&
                    <span className="ex-count-mono">勾选论文可对比</span>}
                  <ChoiceMenu label="排序方式" testId="sort-select" value={effectiveSortBy + ':' + effectiveSortDir}
                    options={SORT_OPTIONS.map(o => ({ ...o, disabled: o.value === 'relevance:desc' && !hasQueryText }))}
                    onChange={value => {
                      const [sortBy, sortDir] = value.split(':')
                      if (hasQueryText) manualSortDuringQueryRef.current = true
                      else if (sortBy !== 'relevance') savedNonQuerySortRef.current = { sortBy, sortDir }
                      setFilters(p => ({ ...p, sortBy, sortDir }))
                    }} />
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
                        onVisibleRange={loadVisibleRows}
                    scope={filters.scope}
                    saved={filters.tab === 'saved'}
                    loading={isLoadingShards || busy}
                    emptyLibrary={filters.tab === 'saved' && savedStats.total === 0}
                    onExplore={() => setTab('explore')}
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
                    onCopyDOI={async (paper) => {
                      const ok = await copyTextToClipboard(paper.hasDoi ? paper.doi : paper.doiUrl)
                      showToast(ok ? (paper.hasDoi ? '已复制 DOI' : '已复制题录链接') : '复制失败')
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
          <img className="ex-wordmark" src="./data/brand/OrangeO2-Signature.svg" alt="OrangeO²" width="132" height="32" loading="lazy" />
          <span>
            仅收录公开文献题录（不含 PDF 正文）· 按刊物分片离线运行 · 2016 CICC 未办 · 2020 ESSCIRC 停办
          </span>
          <span className="ex-footer-mono">
            覆盖 {activeVenueMeta.length} 刊 · 共 {activeCorpusTotal.toLocaleString()} 条 · 按 ? 查看快捷键
          </span>
        </div>
      </footer>

      <datalist id="ex-folders">{folderNames.map(name => <option key={name} value={name} />)}</datalist>
      {comparison && <CompareDialog papers={comparison} metrics={userStore.metrics} onClose={() => setComparison(null)}
        onChange={(doi, field, value) => setUserStore(prev => {
          const metrics = { ...prev.metrics }
          const entry = { ...metrics[doi] }
          if (value) entry[field] = value
          else delete entry[field]
          if (Object.keys(entry).length) metrics[doi] = entry
          else delete metrics[doi]
          return { ...prev, metrics }
        })} />}

      {/* Slide-Over Detail Drawer (#2321 + unmasked #1821) */}
      <DetailDrawer
        paper={drawerPaper}
        index={drawerIndex}
        related={related}
        onRelated={p => setDrawerPaperId(p.doi)}
        folderNames={folderNames}
        onFolder={assignFolder}
        onShare={paper => copyLink(createDefaultFilters(), paper.doi)}
        total={sortedRows.length}
        open={Boolean(drawerPaper)}
        onClose={() => setDrawerPaperId(null)}
        onPrev={() => {
          if (drawerIndex > 0) {
            const nextIdx = drawerIndex - 1
            getRowAt(nextIdx).then(row => {
              if (row?.doi) setDrawerPaperId(row.doi)
              setFocusedIndex(nextIdx)
              listRef.current?.scrollToIndex(nextIdx)
            })
          }
        }}
        onNext={() => {
          if (drawerIndex >= 0 && drawerIndex < sortedRows.length - 1) {
            const nextIdx = drawerIndex + 1
            getRowAt(nextIdx).then(row => {
              if (row?.doi) setDrawerPaperId(row.doi)
              setFocusedIndex(nextIdx)
              listRef.current?.scrollToIndex(nextIdx)
            })
          }
        }}
        parsedQuery={parsedQuery}
        userStore={userStore}
        onToggleBookmark={handleToggleBookmark}
        onSetStatus={handleSetStatus}
        onSetNote={handleSetNote}
        onResolveNotes={(doi, note) => setUserStore(prev => {
          const noteCopies = { ...prev.noteCopies }
          delete noteCopies[doi]
          const notes = { ...prev.notes }
          if (note) notes[doi] = note
          else delete notes[doi]
          return { ...prev, notes, noteCopies }
        })}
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
        manifest={manifest || db}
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
