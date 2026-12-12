import React, { useMemo, useState } from 'react'
import {
  VENUE_COLOR_FALLBACK,
  formatVenueBreakdownNote,
} from '../lib/paperEngine.js'
import {
  BarChartDiagram,
  CaseMetricCard,
  CommitGrid,
  RangeNavigator,
  SmartToggleSwitch,
} from '../vendor_dakota/index.js'

/**
 * View 2 · 论文统计 (Stats Bento)
 * Dynamically adapts to all loaded conference & journal venues.
 */
export function InsightsView({
  analytics,
  brushByVenueYear,
  baseTotal,
  db,
  filters,
  onChangeYearRange,
  onSelectHeatmapCell,
  onToggleTopic,
  onSelectVenueYear,
  onSelectRankItem,
  onResetFilters,
  onJumpToExplore,
  activeFilterCount,
}) {
  const venues = db?.venues || []
  const venueMetaList = db?.venueMeta || []
  const venueMetaByCode = useMemo(
    () => Object.fromEntries(venueMetaList.map((m) => [m.code, m])),
    [venueMetaList]
  )
  const venueSeries = useMemo(
    () =>
      venues.map((code) => ({
        key: code,
        label: venueMetaByCode[code]?.label || code,
        color: venueMetaByCode[code]?.color || VENUE_COLOR_FALLBACK[code] || '#18181B',
      })),
    [venues, venueMetaByCode]
  )

  const [heatMode, setHeatMode] = useState('count') // 'count' | 'share'
  const [venueBarMode, setVenueBarMode] = useState('stacked') // 'stacked' | 'grouped'
  const [rankDim, setRankDim] = useState('aff') // 'aff' | 'author' | 'subtag' | 'proc'
  const [rankTopN, setRankTopN] = useState('15') // '15' | '30'

  const { total, years, byVenue, byVenueYear, recent3Count, tutorialCount, eaCount, topics } = analytics

  const sharePct = baseTotal > 0 ? Math.min(100, (total / baseTotal) * 100) : 0
  const recent3Pct = total > 0 ? `${((recent3Count / total) * 100).toFixed(1)}%` : '0%'
  const topAff = analytics.topNormAffs[0]

  const corpusTotal = db?.meta?.publicationTotal || baseTotal
  const corpusTech = db?.meta?.technicalTotal || baseTotal
  const nonTechTotal = Math.max(0, corpusTotal - corpusTech)

  const brushSeries = useMemo(
    () =>
      years.map((_, i) => {
        let s = 0
        for (let v = 0; v < venues.length; v++) {
          const arr = brushByVenueYear?.[venues[v]]
          if (arr) s += arr[i] || 0
        }
        return s
      }),
    [years, venues, brushByVenueYear]
  )

  const brushBreakdown = useMemo(
    () =>
      years.map((y, i) => {
        const items = []
        for (let v = 0; v < venues.length; v++) {
          const code = venues[v]
          const val = brushByVenueYear?.[code]?.[i] || 0
          if (val > 0) items.push({ label: code, value: val })
        }
        items.sort((a, b) => b.value - a.value)
        const notes = []
        if (y === 2016) notes.push('CICC 2016 未举办')
        if (y === 2020 && venueMetaByCode.ESSERC) notes.push('ESSCIRC 2020 停办')
        if (y === 2022 && venueMetaByCode.VLSI) notes.push('VLSI 两会合并')
        return {
          year: y,
          items: items.slice(0, 6),
          note: notes.length ? notes.join(' · ') : undefined,
        }
      }),
    [years, venues, brushByVenueYear, venueMetaByCode]
  )

  // Dynamic Topics × 27 Years rows for #0693 CommitGrid
  const heatmapRows = useMemo(
    () =>
      topics.map((t) => ({
        id: t.name,
        label: t.name,
        shortLabel: t.short,
        total: t.total,
        values: t.byYear,
      })),
    [topics]
  )

  // Multi-venue yearly bar data for #2861 BarChartDiagram (vertical)
  const venueYearData = useMemo(
    () =>
      years.map((y, i) => {
        const row = {
          label: String(y),
          fullLabel: y === 2016 ? '2016（CICC 未举办）' : `${y} 年`,
          year: y,
        }
        for (let v = 0; v < venues.length; v++) {
          const code = venues[v]
          row[code] = byVenueYear?.[code]?.[i] || 0
        }
        if (y === 2016) row.note = 'CICC 2016 未举办'
        else if (y === 2020 && venueMetaByCode.ESSERC) row.note = 'ESSCIRC 2020 停办'
        return row
      }),
    [years, venues, byVenueYear, venueMetaByCode]
  )

  // Only show series with > 0 hits in current filter so bar chart stays clean
  const activeVenueSeries = useMemo(() => {
    const active = venueSeries.filter((s) => (byVenue?.[s.key] || 0) > 0)
    return active.length > 0 ? active : venueSeries
  }, [venueSeries, byVenue])

  const rankCap = rankTopN === '30' ? 30 : 15
  const rankData = useMemo(() => {
    const src =
      rankDim === 'aff'
        ? analytics.topNormAffs
        : rankDim === 'author'
        ? analytics.topAuthors
        : rankDim === 'subtag'
        ? analytics.topSubtags
        : analytics.topProcs
    return src.slice(0, rankCap).map((item) => ({
      label: item.name,
      fullLabel: item.name,
      value: item.total,
      note: formatVenueBreakdownNote(item.byVenue, venues, 4),
    }))
  }, [analytics, rankDim, rankCap, venues])

  const hitYears = years.filter((year, i) => analytics.totalByYear[i] > 0)
  const hitRange = hitYears.length === 0 ? '无出版记录'
    : hitYears.length === 1 ? String(hitYears[0]) : hitYears[0] + '–' + hitYears.at(-1)
  const activeYearSingle =
    filters.yearRange[0] === filters.yearRange[1] ? filters.yearRange[0] : null

  const venueBreakdownList = useMemo(() => {
    return venues
      .map((code) => ({
        name: venueMetaByCode[code]?.label || code,
        fullName: venueMetaByCode[code]?.fullName || code,
        code,
        val: byVenue?.[code] || 0,
        color: venueMetaByCode[code]?.color || VENUE_COLOR_FALLBACK[code] || '#18181B',
      }))
      .sort((a, b) => b.val - a.val)
  }, [venues, venueMetaByCode, byVenue])

  const leftHeroSlot = (
    <div className="ex-mini-venue-box" data-testid="stats-left-panel">
      <div className="ex-mv-head">
        <span className="ex-mv-title">各刊篇数（{venues.length} 刊）</span>
        <span className="ex-mv-sub">
          {hitRange}
        </span>
      </div>
      <div className="ex-mv-rows ex-mv-rows--scroll" role="region" tabIndex={0} aria-label="各刊篇数排行">
        {venueBreakdownList.map((v) => {
          const pct = total > 0 ? (v.val / total) * 100 : 0
          return (
            <div key={v.code} className="ex-mv-row" title={v.fullName}>
              <div className="ex-mv-meta">
                <span className="ex-mv-name">{v.name}</span>
                <span className="ex-mv-val">
                  {v.val.toLocaleString()} ({pct.toFixed(1)}%)
                </span>
              </div>
              <div className="ex-mv-track">
                <div
                  className="ex-mv-fill"
                  style={{ width: `${Math.max(pct > 0 ? 1.5 : 0, pct)}%`, backgroundColor: v.color }}
                />
              </div>
            </div>
          )
        })}
      </div>
      <div className="ex-mv-foot">
        <span>注：2016 CICC 未办 · 2020 ESSCIRC 停办</span>
        {activeFilterCount > 0 && (
          <button type="button" className="ex-link-btn" onClick={onResetFilters}>
            重置
          </button>
        )}
      </div>
    </div>
  )

  return (
    <section className="ex-insights" aria-label="论文统计" data-testid="insights-view">
      {/* Top full-width #1869 CaseMetricCard */}
      <CaseMetricCard
        preset="mono"
        size="compact"
        panelWidth="balanced"
        hover="none"
        entranceReveal={false}
        accentColor="#2563EB"
        progressColor="#18181B"
        category=""
        categoryStyle="hidden"
        title={
          activeFilterCount > 0
            ? `当前筛选结果（${hitRange}）`
            : `论文统计概览（${filters.yearRange[0]}–${filters.yearRange[1]}）`
        }
        description={`仅统计出版题录，当前筛选另有 ${analytics.excludedAgenda} 条会议议程。候选单位不计入机构排行。${filters.hideNonTech ? `已隐藏 ${nonTechTotal.toLocaleString()} 条非技术及重复题录。` : ''}`}
        resultBadge=""
        metricValue={total.toLocaleString()}
        metricLabel={
          filters.hideNonTech
            ? `占技术论文总数的 ${sharePct.toFixed(1)}%（共 ${baseTotal.toLocaleString()} 篇）`
            : `占全部出版题录的 ${sharePct.toFixed(1)}%（共 ${baseTotal.toLocaleString()} 条）`
        }
        showProgressBar={true}
        progressValue={Number(sharePct.toFixed(1))}
        progressLabel={`${sharePct.toFixed(1)}%`}
        stats={[
          { label: '2024–2026 近三年占比', value: `${recent3Pct} (${recent3Count.toLocaleString()})`, raw: true },
          { label: '发文最多单位', value: topAff ? `${topAff.name} (${topAff.total})` : '—', raw: true },
          { label: '会议短课 / Early Access', value: `${tutorialCount} / ${eaCount}`, raw: true },
        ]}
        showCTA={true}
        ctaText="查看论文列表"
        onAction={onJumpToExplore}
        leftSlot={leftHeroSlot}
      />

      {/* Airy Bento Grid */}
      <div className="ex-bento-grid">
        {/* #3048 Range Navigator (full width) */}
        <div className="ex-bento-card ex-bento-card--full">
          <div className="ex-bento-head">
            <div>
              <h3 className="ex-bento-title">年度发文趋势（2000–2026）</h3>
              <p className="ex-bento-sub">
                拖动下方滑块可筛选年份，双击恢复全部年份。
              </p>
            </div>
            <div className="ex-bento-controls">
              <span className="ex-pane-sub">
                {filters.yearRange[0]}–{filters.yearRange[1]}
              </span>
              {(filters.yearRange[0] > 2000 || filters.yearRange[1] < 2026) && (
                <button
                  type="button"
                  className="ex-btn-sm"
                  onClick={() => onChangeYearRange([2000, 2026])}
                >
                  重置
                </button>
              )}
            </div>
          </div>
          <RangeNavigator
            years={years}
            series={brushSeries}
            venueBreakdown={brushBreakdown}
            range={filters.yearRange}
            onChange={onChangeYearRange}
            onCommit={onChangeYearRange}
            showCicc2016Marker={true}
            cicc2016Note="2016 年 CICC 未举办"
            accent="#2563EB"
            height={210}
            navHeight={54}
            framed={false}
            unit="篇"
            showAxis={true}
            showCrosshair={true}
            showResetButton={false}
          />
        </div>

        {/* #0693 Commit Grid — 14 Topics × 27 Years Heatmap Matrix (full width) */}
        <div className="ex-bento-card ex-bento-card--full">
          <div className="ex-bento-head">
            <div>
              <h3 className="ex-bento-title">主题与年份分布（2000–2026）</h3>
              <p className="ex-bento-sub">
                点击格子可筛选对应年份与主题（*2016 年 CICC 未举办）。
              </p>
            </div>
            <div className="ex-bento-controls">
              <SmartToggleSwitch
                size="xs"
                ariaLabel="热力图度量"
                options={[
                  { value: 'count', label: '篇数' },
                  { value: 'share', label: '年占比 %' },
                ]}
                value={heatMode}
                onChange={(val) => setHeatMode(val)}
              />
              {(filters.topics.length > 0 || activeYearSingle !== null) && (
                <button type="button" className="ex-link-btn" onClick={onJumpToExplore}>
                  查看论文列表 →
                </button>
              )}
            </div>
          </div>
          <CommitGrid
            rows={heatmapRows}
            years={years}
            mode={heatMode}
            activeTopic={filters.topics}
            activeYear={activeYearSingle}
            onSelectCell={(topicId, year) => onSelectHeatmapCell(topicId, year)}
            onSelectRow={(topicId) => onToggleTopic(topicId)}
            onSelectCol={(year) =>
              onChangeYearRange(
                activeYearSingle === year ? [2000, 2026] : [year, year]
              )
            }
            baseColor="#2563EB"
            cellSize={22}
            gap={4}
            cornerRadius={4}
            labelWidth={136}
            showRowTotals={true}
            showLegend={true}
            highlightYear={2016}
            highlightNote="2016 年 CICC 未举办"
          />
        </div>

        {/* #2861 Bar Chart Diagram — Three-Venue Annual Comparison */}
        <div className="ex-bento-card" data-testid="stats-card-venue-bars">
          <div className="ex-bento-head">
            <div>
              <h3 className="ex-bento-title">各刊年度对比</h3>
              <p className="ex-bento-sub">
                点击柱条可按年份和刊物筛选
              </p>
            </div>
            <div className="ex-bento-controls">
              <SmartToggleSwitch
                size="xs"
                ariaLabel="柱图堆叠模式"
                options={[
                  { value: 'grouped', label: '分组' },
                  { value: 'stacked', label: '堆叠' },
                ]}
                value={venueBarMode}
                onChange={(val) => setVenueBarMode(val)}
              />
            </div>
          </div>
          <div className="ex-bento-body-grow">
            <BarChartDiagram
              data={venueYearData}
              series={activeVenueSeries}
              orientation="vertical"
              mode={venueBarMode}
              height={390}
              borderless={true}
              showGrid={true}
              showXAxis={true}
              showYAxis={true}
              showTooltip={true}
              showLegend={true}
              unit="篇"
              barRadius={2}
              barGap={1}
              xAxisFormatter={(lbl) => (Number(lbl) % 5 === 0 || lbl === '2026' ? lbl : '')}
              onBarClick={(item, seriesKey) => {
                if (item && item.year) onSelectVenueYear(item.year, seriesKey)
              }}
              emptyText="当前筛选无年度记录"
            />
          </div>
        </div>

        {/* #2861 Bar Chart Diagram — Multi-Dimensional Rankings (Horizontal) */}
        <div className="ex-bento-card" data-testid="stats-card-rankings">
          <div className="ex-bento-head">
            <div>
              <h3 className="ex-bento-title">发文排行</h3>
              <p className="ex-bento-sub">点击条目可筛选对应论文</p>
            </div>
            <div className="ex-bento-controls">
              <SmartToggleSwitch
                size="xs"
                ariaLabel="排行数量"
                options={[
                  { value: '15', label: 'Top 15' },
                  { value: '30', label: 'Top 30' },
                ]}
                value={rankTopN}
                onChange={(val) => setRankTopN(val)}
              />
            </div>
          </div>
          <div>
            <SmartToggleSwitch
              size="xs"
              ariaLabel="排行维度"
              options={[
                { value: 'aff', label: '单位' },
                { value: 'author', label: '作者' },
                { value: 'subtag', label: '细分方向' },
                { value: 'proc', label: '工艺' },
              ]}
              value={rankDim}
              onChange={(val) => setRankDim(val)}
            />
          </div>
          <div style={{ maxHeight: 480, overflowY: 'auto', overflowX: 'hidden', paddingRight: 4, flex: '1 1 auto' }}>
            <BarChartDiagram
              data={rankData}
              series={[{ key: 'value', label: '论文数', color: '#18181B' }]}
              orientation="horizontal"
              rowHeight={26}
              labelWidth={152}
              borderless={true}
              showGrid={true}
              showValues={true}
              showTooltip={true}
              showLegend={false}
              barRadius={4}
              unit="篇"
              activeLabel={
                rankDim === 'aff'
                  ? filters.normAffs
                  : rankDim === 'author'
                  ? filters.author
                  : rankDim === 'subtag'
                  ? filters.subtags
                  : filters.procs
              }
              onBarClick={(item) => {
                if (item && item.label) onSelectRankItem(rankDim, item.label)
              }}
              emptyText="当前筛选无排行数据"
            />
          </div>
        </div>
      </div>
    </section>
  )
}
