import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react'
import { FormattedTitle, HighlightText } from '../lib/latex.jsx'
import {
  STATUS_LABELS,
  expandPaper,
  matchContext,
  formatDocTypeLabel,
  formatVenueAbbr,
  formatVolTypeLabel,
} from '../lib/paperEngine.js'
import { PaperRow0373 } from '../vendor_dakota/index.js'

const OVERSCAN = 8

/**
 * 60fps window-scrolled virtualized paper list built directly on Dakota `#0373` (`PaperRow0373`).
 * Maintains dynamic per-index height measurements via ResizeObserver so expanding rows inline
 * with `+` or switching between `comfortable` and `compact` densities never overlaps or jumps.
 */
export const VirtualPaperList = forwardRef(function VirtualPaperList(
  {
    rows,
    loading,
    emptyLibrary,
    scope,
    saved,
    onExplore,
    density, // 'comfort' | 'compact'
    parsedQuery,
    userStore,
    selectedIds,
    expandedIds,
    focusedIndex,
    onToggleExpand,
    onToggleSelect,
    onToggleBookmark,
    onOpenDetail,
    onCopyDOI,
    onCopyBib,
    onVisibleRange,
    onFilterAuthor,
    onFilterAff,
    onFilterTopic,
    onFilterSubtag,
    onFilterProc,
    onResetFilters,
    recoveries = [],
    onApplyRecovery,
    onOpenSyntax,
  },
  ref
) {
  const containerRef = useRef(null)
  const heightsRef = useRef(new Map()) // paper.id -> measured px height
  const [measureVer, setMeasureVer] = useState(0)
  const [viewport, setViewport] = useState({ scrollY: 0, viewH: 900, containerTop: 0 })

  const estRowH = density === 'compact' ? 68 : 94
  const rowDensityProp = density === 'compact' ? 'compact' : 'comfortable'

  // Reset cached row heights when density changes so estimates snap crisply
  useEffect(() => {
    heightsRef.current.clear()
    setMeasureVer((v) => v + 1)
  }, [density])

  // Track window scroll & resize with rAF throttling
  useEffect(() => {
    let raf = 0
    const sync = () => {
      raf = 0
      const el = containerRef.current
      const top = el ? el.getBoundingClientRect().top + window.scrollY : 0
      const sy = window.scrollY || 0
      const vh = window.innerHeight || 900
      setViewport((prev) =>
        prev.scrollY === sy && prev.viewH === vh && Math.abs(prev.containerTop - top) < 2
          ? prev
          : { scrollY: sy, viewH: vh, containerTop: top }
      )
    }
    const schedule = () => {
      if (!raf) raf = window.requestAnimationFrame(sync)
    }
    sync()
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule, { passive: true })
    // Re-sync container offset if elements above expand/collapse (filter tray, analytics strip)
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null
    if (ro && document.body) ro.observe(document.body)
    return () => {
      if (raf) window.cancelAnimationFrame(raf)
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      if (ro) ro.disconnect()
    }
  }, [])

  // Prefix-sum offsets for exact O(log N) binary search
  const { offsets, totalHeight } = useMemo(() => {
    const n = rows.length
    const off = new Float64Array(n + 1)
    const map = heightsRef.current
    for (let i = 0; i < n; i++) {
      const p = rows[i]
      const h = p ? map.get(p.id) : null
      const fallback = p && expandedIds.has(p.id) ? estRowH + 165 : estRowH
      off[i + 1] = off[i] + (h && h > 20 ? h : fallback)
    }
    return { offsets: off, totalHeight: off[n] }
  }, [rows, estRowH, expandedIds, measureVer])

  const findStartIdx = useCallback(
    (relY) => {
      const n = rows.length
      if (n === 0 || relY <= 0) return 0
      let lo = 0
      let hi = n - 1
      while (lo < hi) {
        const mid = (lo + hi) >>> 1
        if (offsets[mid + 1] <= relY) lo = mid + 1
        else hi = mid
      }
      return lo
    },
    [offsets, rows.length]
  )

  const relTop = Math.max(0, viewport.scrollY - viewport.containerTop)
  const relBot = Math.max(0, viewport.scrollY + viewport.viewH - viewport.containerTop)
  const rawStart = findStartIdx(relTop)
  const rawEnd = findStartIdx(relBot)
  const startIdx = Math.max(0, rawStart - OVERSCAN)
  const endIdx = Math.min(rows.length - 1, rawEnd + OVERSCAN)

  useEffect(() => {
    if (rows.length > 0) onVisibleRange?.(startIdx, endIdx)
  }, [startIdx, endIdx, rows.length, onVisibleRange])

  useImperativeHandle(
    ref,
    () => ({
      scrollToIndex(idx) {
        if (idx < 0 || idx >= rows.length) return
        const el = containerRef.current
        if (!el) return
        const top = el.getBoundingClientRect().top + window.scrollY + offsets[idx]
        const stickyPad = 120
        const rowH = offsets[idx + 1] - offsets[idx]
        const curTop = window.scrollY
        const curBot = curTop + window.innerHeight
        if (top - stickyPad < curTop) {
          window.scrollTo({ top: Math.max(0, top - stickyPad), behavior: 'auto' })
        } else if (top + rowH + 24 > curBot) {
          window.scrollTo({ top: Math.max(0, top + rowH - window.innerHeight + 36), behavior: 'auto' })
        }
      },
    }),
    [offsets, rows.length]
  )

  const observersRef = useRef(new Map()) // paperId -> { el, ro }
  const pendingFlushRef = useRef(0)

  const scheduleMeasureFlush = useCallback(() => {
    if (pendingFlushRef.current) return
    pendingFlushRef.current = window.requestAnimationFrame(() => {
      pendingFlushRef.current = 0
      setMeasureVer((v) => v + 1)
    })
  }, [])

  useEffect(() => {
    return () => {
      if (pendingFlushRef.current) window.cancelAnimationFrame(pendingFlushRef.current)
      observersRef.current.forEach(({ ro }) => ro.disconnect())
      observersRef.current.clear()
    }
  }, [])

  const measureRowRef = useCallback(
    (paperId) => (node) => {
      const prev = observersRef.current.get(paperId)
      if (prev && prev.el !== node) {
        prev.ro.disconnect()
        observersRef.current.delete(paperId)
      }
      if (!node) return
      const update = () => {
        const h = Math.ceil(node.getBoundingClientRect().height)
        if (h > 20 && heightsRef.current.get(paperId) !== h) {
          heightsRef.current.set(paperId, h)
          scheduleMeasureFlush()
        }
      }
      update()
      if (!observersRef.current.has(paperId) && typeof ResizeObserver !== 'undefined') {
        const ro = new ResizeObserver(update)
        ro.observe(node)
        observersRef.current.set(paperId, { el: node, ro })
      }
    },
    [scheduleMeasureFlush]
  )

  if (rows.length === 0 && loading) {
    return <div className="ex-loading" role="status">
      <span>正在加载题录…</span>
      {[0, 1, 2, 3].map(n => <div key={n} className="ex-loading-row" aria-hidden="true"><i /><i /></div>)}
    </div>
  }
  if (emptyLibrary) {
    return <div className="ex-empty">
      <h3 className="ex-empty-title">收藏第一篇论文</h3>
      <p className="ex-empty-sub">在论文列表点收藏，或在详情中添加笔记。之后可以在这里按文件夹、阅读状态和笔记内容检索。</p>
      <button className="ex-btn-sm is-primary" onClick={onExplore}>去找论文</button>
    </div>
  }
  if (rows.length === 0) {
    return (
      <div className="ex-empty" data-testid="empty-state">
        <h3 className="ex-empty-title">没有找到符合条件的论文</h3>
        <p className="ex-empty-sub">
          {recoveries.length > 0
            ? '试试放宽一个条件，括号内是可找到的记录数。'
            : '当前筛选下共 0 篇论文，可调整搜索词、放宽年份或重置全部条件。'}
        </p>
        {recoveries.length > 0 && (
          <div className="ex-recovery-list" data-testid="zero-recovery-list">
            {recoveries.map((rec) => (
              <button
                key={rec.id}
                type="button"
                className="ex-recovery-btn"
                data-testid={`recovery-${rec.id}`}
                data-recovery-count={rec.count}
                onClick={() => onApplyRecovery && onApplyRecovery(rec.patch)}
              >
                <span>{rec.label}</span><span className="ex-recovery-count tnum">{`（${rec.count.toLocaleString()} 条）`}</span>
              </button>
            ))}
          </div>
        )}
        <div className="ex-empty-actions">
          <button
            type="button"
            className="ex-btn-sm is-primary"
            data-testid="empty-reset-btn"
            onClick={onResetFilters}
          >
            重置全部筛选
          </button>
          {onOpenSyntax && (
            <button
              type="button"
              className="ex-link-btn"
              onClick={onOpenSyntax}
            >
              查看搜索语法
            </button>
          )}
        </div>
      </div>
    )
  }

  const visibleItems = []
  for (let i = startIdx; i <= endIdx; i++) {
    if (!rows[i]) {
      visibleItems.push(
        <div
          key={`pending-${i}`}
          className="ex-list-row-slot"
          aria-hidden="true"
          style={{ transform: `translateY(${offsets[i]}px)`, height: `${offsets[i + 1] - offsets[i]}px` }}
        />
      )
      continue
    }
    const paper = expandPaper(rows[i])
    const isExpanded = expandedIds.has(paper.id)
    const isSelected = selectedIds.has(paper.id)
    const isBookmarked = Boolean(userStore?.bookmarks?.[paper.doi])
    const status = userStore?.status?.[paper.doi] || 'unread'
    const hasNote = Boolean(userStore?.notes?.[paper.doi]?.trim())
    const isFocused = focusedIndex === i

    const matchLabel = matchContext(paper, parsedQuery, scope, saved && userStore.notes[paper.doi])
    const authorPreview =
      paper.authorList.length <= 4
        ? paper.authors
        : `${paper.authorList.slice(0, 3).join('; ')} et al. (${paper.authorList.length})`

    const metaLine = (
      <span>
        {paper.isAgenda && <strong className="ex-status-text">{paper.doc_type} · {paper.agendaSlot} · </strong>}
        {paper.candidateAff && <span title={paper.candidateAff.basis}>候选单位（待核）{paper.candidateAff.name} · </span>}
        {authorPreview && (
          <>
            <HighlightText text={authorPreview} parsedQuery={parsedQuery} field="authors" />
            {' · '}
          </>
        )}
        {paper.norm_aff && paper.norm_aff !== '未获取' && (
          <>
            <HighlightText text={paper.norm_aff} parsedQuery={parsedQuery} field="aff" />
            {' · '}
          </>
        )}
        <cite className="ex-venue-cite">{formatVenueAbbr(paper.venue, paper.year)}</cite>
        {paper.volume && !/\bvol\./i.test(paper.pages) && <span> · vol. {paper.volume}</span>}
        {paper.issue && <span> · no. {paper.issue}</span>}
        {paper.section === 'tutorial' && (
          <span> · {formatVolTypeLabel(paper.vol_type) || '会议短课'}</span>
        )}
        {paper.is_ea && <span> · Early Access</span>}
        {!paper.is_tech && !paper.isAgenda && <span> · {formatDocTypeLabel(paper.doc_type)}</span>}
        {paper.topicShort && <span> · {paper.topicShort}</span>}
        {matchLabel && <span className="ex-match"> · {matchLabel}</span>}
        {status !== 'unread' && (
          <span className="ex-status-text"> · {STATUS_LABELS[status]}</span>
        )}
        {userStore.folders[paper.doi] && <span className="ex-status-text"> · {userStore.folders[paper.doi]}</span>}
        {userStore.metrics[paper.doi] && <span className="ex-status-text"> · 有对比数据</span>}
        {hasNote && <span className="ex-status-text"> · 有笔记</span>}
      </span>
    )

    const rightMeta = (
      <span className="ex-mono-meta" style={{ fontSize: 11.5, color: '#4B5563', whiteSpace: 'nowrap' }}>
        <span style={{ color: '#111827', fontWeight: 500 }}>{paper.year}</span>
        {paper.pagesFormatted && (
          <span style={{ color: '#6B7280', marginLeft: 8 }}>{paper.pagesFormatted}</span>
        )}
      </span>
    )

    const expandedContent = isExpanded ? (
      <div className="ex-inline-detail">
        <div className="ex-inline-grid">
          <div>
            <div className="ex-inline-lbl">全部作者</div>
            <div className="ex-tag-list">
              {paper.authorList.length > 0 ? (
                paper.authorList.map((au, i) => (
                  <button
                    key={i}
                    type="button"
                    className="ex-plain-tag"
                    onClick={(e) => { e.stopPropagation(); onFilterAuthor(au) }}
                  >
                    <HighlightText text={au} parsedQuery={parsedQuery} field="authors" />
                  </button>
                ))
              ) : (
                <span className="ex-inline-val">—</span>
              )}
            </div>
          </div>
          <div>
            <div className="ex-inline-lbl">第一作者单位</div>
            <div className="ex-inline-val">
              {paper.norm_aff && paper.norm_aff !== '未获取' ? (
                <button
                  type="button"
                  className="ex-plain-tag"
                  style={{ marginRight: 6 }}
                  onClick={(e) => { e.stopPropagation(); onFilterAff(paper.norm_aff) }}
                >
                  <HighlightText text={paper.norm_aff} parsedQuery={parsedQuery} field="aff" />
                </button>
              ) : null}
              <span style={{ color: '#6B7280', fontSize: 12 }}>
                {paper.candidateAff ? (
                  <span>候选单位（待核）{paper.candidateAff.name} · {paper.candidateAff.basis}</span>
                ) : paper.aff_display ? (
                  <HighlightText text={paper.aff_display} parsedQuery={parsedQuery} field="aff" />
                ) : (
                  '—'
                )}
              </span>
            </div>
          </div>
        </div>

        {(paper.topic || paper.subtags.length > 0 || paper.process.length > 0) && (
          <div>
            <div className="ex-inline-lbl">主题与方向</div>
            <div className="ex-tag-list">
              {paper.topic && (
                <button
                  type="button"
                  className="ex-plain-tag"
                  onClick={(e) => { e.stopPropagation(); onFilterTopic(paper.topic) }}
                >
                  {paper.topic}
                </button>
              )}
              {paper.subtags.map((st) => (
                <button
                  key={st}
                  type="button"
                  className="ex-plain-tag"
                  onClick={(e) => { e.stopPropagation(); onFilterSubtag(st) }}
                >
                  {st}
                </button>
              ))}
              {paper.process.map((pr) => (
                <button
                  key={pr}
                  type="button"
                  className="ex-plain-tag is-mono"
                  onClick={(e) => { e.stopPropagation(); onFilterProc(pr) }}
                >
                  {pr}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="ex-inline-actions">
          <span className="ex-mono-meta" style={{ fontSize: 11.5, color: '#4B5563' }}>
            {paper.isAgenda ? `议程编号 ${paper.agendaSlot}` : paper.isIeeeDocId ? `IEEE 文档号 ${paper.arnumber}` : paper.hasDoi ? `DOI ${paper.doi}` : paper.doi}
          </span>
          {paper.doi && (
            <button
              type="button"
              className="ex-btn-sm"
              onClick={(e) => { e.stopPropagation(); onCopyDOI(paper) }}
            >
              {paper.isAgenda ? '复制议程链接' : paper.hasDoi ? '复制 DOI' : paper.isIeeeDocId ? '复制 IEEE 链接' : '复制题录链接'}
            </button>
          )}
          <button
            type="button"
            className="ex-btn-sm"
            onClick={(e) => { e.stopPropagation(); onCopyBib(paper) }}
          >
            复制 BibTeX
          </button>
          <button
            type="button"
            className="ex-btn-sm is-primary"
            onClick={(e) => { e.stopPropagation(); onOpenDetail(paper, i) }}
          >
            查看详情 →
          </button>
        </div>
      </div>
    ) : null

    visibleItems.push(
      <div
        key={paper.id}
        className="ex-list-row-slot"
        role="listitem" aria-posinset={i + 1} aria-setsize={rows.length}
        style={{ transform: `translateY(${offsets[i]}px)` }}
        ref={measureRowRef(paper.id)}
      >
        <PaperRow0373
          dataIndex={i}
          indexLabel={String(i + 1)}
          titleNode={
            <span className="ex-paper-title">
              <FormattedTitle title={paper.title} parsedQuery={parsedQuery} />
            </span>
          }
          metaLine={metaLine}
          rightMeta={rightMeta}
          expanded={isExpanded}
          onToggleExpand={() => onToggleExpand(paper.id)}
          onOpenDetail={() => onOpenDetail(paper, i)}
          bookmarked={isBookmarked}
          onToggleBookmark={() => onToggleBookmark(paper.doi)}
          showCheckbox={true}
          selected={isSelected}
          onToggleSelect={(checked) => onToggleSelect(paper.id, checked)}
          expandedContent={expandedContent}
          focused={isFocused}
          density={rowDensityProp}
        />
      </div>
    )
  }

  return (
    <div
      ref={containerRef}
      className="ex-list-viewport"
      role="list"
      aria-label="论文列表"
      data-virtual-list="true"
      data-total-rows={rows.length}
      data-rendered-rows={visibleItems.length}
    >
      <div className="ex-list-spacer" style={{ height: `${totalHeight}px` }}>
        {visibleItems}
      </div>
    </div>
  )
})
