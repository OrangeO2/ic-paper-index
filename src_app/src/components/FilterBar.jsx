import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { AnimatePresence, MotionConfig, motion, useReducedMotion } from 'framer-motion'
import { CMSFilterTabs, MultiSelectCombobox, SmartToggleSwitch } from '../vendor_dakota/index.js'
import { activeQuickPresets, applyPresetToggle, isPresetActive, formatDocTypeLabel, formatVolTypeLabel } from '../lib/paperEngine.js'
import { Chevron } from './ChoiceMenu.jsx'

const scopeOptions = [
  { value: 'all', label: '含会议议程' },
  { value: 'published', label: '仅出版题录' },
  { value: 'agenda', label: '仅会议议程' },
]
const years = [
  { value: '2000-2026', label: '全部年份' },
  { value: '2026-2026', label: '2026' },
  { value: '2024-2026', label: '近三年' },
  { value: '2022-2026', label: '近五年' },
  { value: '2017-2026', label: '近十年' },
]
const icons = {
  venues: 'M4 4h4v16H4zM8 4h4v16H8zM14 5l4-1 3 15-4 1z',
  topics: 'M12 3 2 8l10 5 10-5zM2 12l10 5 10-5M2 16l10 5 10-5',
  years: 'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2M7 3v4M17 3v4M3 10h18M8 15h3',
  records: 'M5 3h10l4 4v14H5zM14 3v5h5M9 12h6M9 16h4',
  more: 'M3 7h4m4 0h10M3 17h10m4 0h4M7 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0M13 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
}
function Row({ label, children }) {
  return <div className="ex-filter-row">
    <span className="ex-filter-key">{label}</span>
    <div className="ex-filter-value">{children}</div>
  </div>
}

export function MatchMode({ value, onChange, label }) {
  return <SmartToggleSwitch size="xs" ariaLabel={label} value={value} onChange={onChange}
    options={[{ value: 'or', label: '满足任一' }, { value: 'and', label: '同时满足' }]} />
}

const PACK_COLORS = {
  ic: '#18181B',
  rf: '#DC2626',
  optics_core: '#0284C7',
  optics_broad: '#7C3AED',
}
const isOpticalPack = pack => pack === 'optics_core' || pack === 'optics_broad'

function PackBar({ packs, activePacks, packMeta, isLoadingShards, onPackChange }) {
  if (!packs.length) return null
  return <div className="ex-pack-bar" role="group" aria-label="领域分包">
    {packs.map(pack => {
      const active = activePacks.includes(pack.id)
      const meta = packMeta?.[pack.id]
      const countText = meta
        ? (active ? `${meta.venueCount}刊` : `+${meta.venueCount}刊`)
        : ''
      const preview = meta?.venues?.length
        ? `含 ${meta.venues.slice(0, 6).join('、')}${meta.venues.length > 6 ? ' 等' : ''} ${meta.venueCount} 刊（${meta.paperCount.toLocaleString()} 条）`
        : pack.label
      const tip = (active ? '已启用，点击收起 · ' : '点击按需加载 · ') + preview
      return <button key={pack.id} type="button" className="ex-pack-pill"
        data-testid={'pack-' + pack.id} aria-pressed={active} title={tip}
        onClick={() => onPackChange(pack.id)}>
        <span className="ex-pack-state" aria-hidden="true">
          {active ? <span className="ex-venue-dot" style={{ backgroundColor: PACK_COLORS[pack.id] || '#18181B' }} /> : '+'}
        </span>
        <span className="ex-pack-label">{pack.label}</span>
        {countText && <span className="ex-count-mono">{countText}</span>}
      </button>
    })}
    {isLoadingShards && <span className="ex-pack-loading" role="status" aria-live="polite">加载分包中…</span>}
  </div>
}

function SourceFilters({ filters, groups, activeGroup, venues, facets, update }) {
  const selected = filters.venues
  function toggle(code) {
    const next = selected.includes(code) ? selected.filter(v => v !== code) : [...selected, code]
    update({ venues: next.length === venues.length ? [] : next })
  }
  function toggleSubset(codes) {
    if (!codes.length) return
    if (!selected.length) {
      update({ venues: codes.length === venues.length ? [] : codes })
      return
    }
    const allIn = codes.every(c => selected.includes(c))
    const next = allIn
      ? selected.filter(c => !codes.includes(c))
      : [...new Set([...selected, ...codes])]
    update({ venues: next.length === venues.length ? [] : next })
  }
  const typeValues = new Set(['ALL', 'CONF', 'JOUR'])
  const typeGroups = groups.filter(g => typeValues.has(g.value))
  const seriesGroups = groups.filter(g => !typeValues.has(g.value))
  const typeValue = activeGroup && typeValues.has(activeGroup.value) ? activeGroup.value : 'custom'
  const typeOptions = typeValue === 'custom'
    ? [...typeGroups, { label: '自选', value: 'custom' }]
    : typeGroups

  return <div data-testid="venue-pill-bar">
    {venues.length > 0 && <>
    <Row label="快速筛选">
      <div className="ex-source-quick-head">
        <SmartToggleSwitch size="sm" className="ex-segments ex-venue-groups" ariaLabel="刊物分组筛选"
          value={typeValue} options={typeOptions}
          onChange={value => {
            const group = typeGroups.find(g => g.value === value)
            if (group) update({ venues: group.venues })
          }} />
        {selected.length > 0 && <span className="ex-source-selection-meta">
          已选 <strong>{selected.length}</strong> / {venues.length} 刊
          <button type="button" className="ex-link-btn" onClick={() => update({ venues: [] })}>清空</button>
        </span>}
      </div>
      {seriesGroups.length > 1 && <div className="ex-venue-pills ex-series-pills" role="group" aria-label="学科与会议系列">
        {seriesGroups.map(g => {
          const isActive = activeGroup?.value === g.value
          return <button key={g.value} type="button" className="ex-venue-pill ex-series-pill"
            aria-pressed={isActive}
            onClick={() => update({ venues: isActive ? [] : g.venues })}>
            {g.label}
            <span className="ex-count-mono">{g.venues.length}</span>
          </button>
        })}
      </div>}
    </Row>
    {['conference', 'journal'].filter(type => venues.some(m => m.group === type)).map(type => {
      const list = venues.filter(m => m.group === type)
      const listCodes = list.map(m => m.code)
      const allInRow = selected.length > 0 && listCodes.every(c => selected.includes(c))
      const icList = list.filter(m => !isOpticalPack(m.pack))
      const optList = list.filter(m => isOpticalPack(m.pack))
      const splitDomains = icList.length > 0 && optList.length > 0
      const subgroups = splitDomains
        ? [
            { id: 'ic', label: '电学 / 射频', items: icList },
            { id: 'optics', label: '光通信 / 光子学', items: optList },
          ]
        : [{ id: 'all', label: '', items: list }]
      return (
        <Row key={type} label={<span className="ex-row-key-stack">
          <span>{type === 'conference' ? '会议' : '期刊'}</span>
          <button type="button" className="ex-mini-toggle"
            aria-pressed={allInRow}
            title={allInRow ? '取消本组已选' : `勾选全部${type === 'conference' ? '会议' : '期刊'}`}
            onClick={() => toggleSubset(listCodes)}>
            {allInRow ? '取消全选' : '全选'}
          </button>
        </span>}>
          <div className="ex-domain-groups">
            {subgroups.map(sub => {
              const subCodes = sub.items.map(m => m.code)
              const subAllIn = selected.length > 0 && subCodes.every(c => selected.includes(c))
              return <div key={sub.id} className="ex-domain-subgroup">
                {sub.label && <button type="button" className="ex-subgroup-head"
                  data-testid={`venue-subgroup-${type}-${sub.id}`}
                  aria-pressed={subAllIn}
                  title={`一键${subAllIn ? '取消' : '选中'}全部${sub.label}${type === 'conference' ? '会议' : '期刊'}`}
                  onClick={() => toggleSubset(subCodes)}>
                  <span>{sub.label}</span>
                  <span className="ex-count-mono">{sub.items.length}刊</span>
                </button>}
                <div className="ex-venue-pills">
                  {sub.items.map(m => (
                    <button key={m.code} type="button" aria-pressed={selected.includes(m.code)}
                      className="ex-venue-pill" data-testid={'venue-pill-' + m.code}
                      onClick={() => toggle(m.code)} title={[m.fullName || m.code, m.note].filter(Boolean).join(' · ')}>
                      <span className="ex-venue-dot" style={{ backgroundColor: m.color }} />
                      {m.label || m.code}
                      <span className="ex-count-mono">{(facets.venueCounts[m.code] || 0).toLocaleString()}</span>
                    </button>
                  ))}
                </div>
              </div>
            })}
          </div>
        </Row>
      )
    })}
    </>}
  </div>
}

function ResearchFilters({ filters, update, topicItems, subtagItems, toggleTopic, activePacks }) {
  const presets = activeQuickPresets(activePacks).filter(p => p.kind === 'subtags')
  const icPresets = presets.filter(p => p.domain !== 'optics')
  const optPresets = presets.filter(p => p.domain === 'optics')
  const splitPresets = icPresets.length > 0 && optPresets.length > 0

  const icTopics = topicItems.filter(t => t.domain === 'ic')
  const optTopics = topicItems.filter(t => t.domain === 'optics')
  const metaTopics = topicItems.filter(t => t.domain === 'meta')
  const splitTopics = icTopics.length > 0 && optTopics.length > 0
  const hasOptics = activePacks.some(isOpticalPack)

  function handlePresetToggle(id) {
    const next = applyPresetToggle(filters, id)
    update({ subtags: next.subtags, subtagMode: filters.subtags.length ? filters.subtagMode : 'or' })
  }

  return <>
    {presets.length > 0 && <Row label="常用方向">
      <div data-testid="ic-presets" className="ex-domain-groups">
        {splitPresets ? <>
          <div className="ex-domain-subgroup">
            <span className="ex-subgroup-label">电学 / 射频</span>
            <CMSFilterTabs items={icPresets.map(p => ({ value: p.id, label: p.label }))}
              multiple selected={icPresets.filter(p => isPresetActive(filters, p)).map(p => p.id)}
              showAll={false} pillPaddingX={10} pillPaddingY={5} onToggle={handlePresetToggle} />
          </div>
          <div className="ex-domain-subgroup">
            <span className="ex-subgroup-label">光通信 / 光子学</span>
            <CMSFilterTabs items={optPresets.map(p => ({ value: p.id, label: p.label }))}
              multiple selected={optPresets.filter(p => isPresetActive(filters, p)).map(p => p.id)}
              showAll={false} pillPaddingX={10} pillPaddingY={5} onToggle={handlePresetToggle} />
          </div>
        </> : (
          <CMSFilterTabs items={presets.map(p => ({ value: p.id, label: p.label }))}
            multiple selected={presets.filter(p => isPresetActive(filters, p)).map(p => p.id)}
            showAll={false} pillPaddingX={10} pillPaddingY={5} onToggle={handlePresetToggle} />
        )}
      </div>
    </Row>}
    <Row label="细分方向">
      <MultiSelectCombobox items={subtagItems} selected={filters.subtags}
        onChange={subtags => update({ subtags })}
        placeholder={hasOptics ? '查找细分方向，如 SAR ADC、硅光、CPO、TFLN…' : '查找细分方向，如比较器、SAR ADC、WPT…'} />
      {filters.subtags.length > 1 && <MatchMode label="组合方向" value={filters.subtagMode}
        onChange={subtagMode => update({ subtagMode })} />}
    </Row>
    <Row label="主题分类">
      <div className="ex-domain-groups" data-testid="topic-filter-groups">
        {splitTopics ? <>
          <div className="ex-domain-subgroup">
            <span className="ex-subgroup-label">电学 / 射频</span>
            <CMSFilterTabs items={icTopics} multiple selected={filters.topics} showAll={false}
              pillPaddingX={10} pillPaddingY={4} onToggle={toggleTopic} />
          </div>
          <div className="ex-domain-subgroup">
            <span className="ex-subgroup-label">光通信 / 光子学</span>
            <CMSFilterTabs items={optTopics} multiple selected={filters.topics} showAll={false}
              pillPaddingX={10} pillPaddingY={4} onToggle={toggleTopic} />
          </div>
          {metaTopics.length > 0 && <div className="ex-domain-subgroup">
            <CMSFilterTabs items={metaTopics} multiple selected={filters.topics} showAll={false}
              pillPaddingX={10} pillPaddingY={4} onToggle={toggleTopic} />
          </div>}
        </> : (
          <CMSFilterTabs items={topicItems} multiple selected={filters.topics} showAll={false}
            pillPaddingX={10} pillPaddingY={4} onToggle={toggleTopic} />
        )}
      </div>
    </Row>
  </>
}

function YearFilters({ range, onYears }) {
  const [draft, setDraft] = useState(range)
  useEffect(() => setDraft(range), [range])
  const value = range.join('-')
  function commit() {
    if (draft.some(d => d === '' || !Number.isFinite(Number(d)))) setDraft(range)
    else {
      onYears(draft.map(Number))
      setDraft(range)
    }
  }
  return <>
    <Row label="常用年份">
      <SmartToggleSwitch className="ex-segments" size="sm" ariaLabel="常用年份"
        options={years.some(y => y.value === value) ? years : [...years, { value, label: '自选' }]}
        value={value} onChange={key => onYears(key.split('-').map(Number))} />
    </Row>
    <Row label="起止年份">
      <div className="ex-year-inputs">
        {['起始年份', '结束年份'].map((label, index) => (
          <React.Fragment key={label}>
            {index > 0 && <span>—</span>}
            <input aria-label={label} className="ex-year-input" type="number" min="2000" max="2026"
              value={draft[index]} onChange={e => setDraft(draft.map((v, i) => i === index ? e.target.value : v))}
              onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} />
          </React.Fragment>
        ))}
      </div>
    </Row>
  </>
}

function RecordFilters({ filters: f, update, facets, db }) {
  const agenda = f.recordScope === 'agenda'
  const subset = f.tutorialOnly ? 'tutorial' : f.eaOnly ? 'early' : 'all'
  const nonTech = db.meta.nonTechnicalDocTypes
  const volumes = Object.entries(facets.volTypeCounts).map(([value, count]) =>
    ({ value, count, label: formatVolTypeLabel(value) }))
  const types = db.docTypes.map((value, i) => ({
    value, label: formatDocTypeLabel(value), count: facets.docTypeCounts[i],
  })).filter(item => {
    if (f.docTypes.includes(item.value)) return true
    const agendaType = /^(官方议程|会议(?:报告|教程)（仅见议程）)/.test(item.value)
    return agenda ? agendaType : f.recordScope === 'all' || !agendaType
  })
  return <>
    <Row label="收录范围">
      <div data-testid="record-scope">
        <SmartToggleSwitch size="sm" ariaLabel="收录范围" value={f.recordScope} options={scopeOptions}
          onChange={recordScope => {
            if (f.recordScope === recordScope) return
            update({ recordScope, docTypes: [], ...(recordScope === 'agenda'
              ? { tutorialOnly: false, eaOnly: false, volTypes: [] } : {}) })
          }} />
      </div>
    </Row>
    {!agenda && <Row label="专项筛选">
      <SmartToggleSwitch size="sm" className="ex-segments" ariaLabel="专项筛选" value={subset}
        options={[
          { value: 'all', label: '不限' },
          { value: 'tutorial', label: '会议短课', count: facets.tutorialCount },
          { value: 'early', label: '在线优先', count: facets.eaCount, title: 'IEEE Early Access' },
        ]}
        onChange={value => {
          if (value !== subset) update({
            tutorialOnly: value === 'tutorial', eaOnly: value === 'early', volTypes: [], docTypes: [],
          })
        }} />
    </Row>}
    {f.tutorialOnly && volumes.length > 0 && <Row label="短课类别">
      <CMSFilterTabs items={volumes} multiple selected={f.volTypes} showAll={false}
        onToggle={(_, volTypes) => update({ volTypes })} />
    </Row>}
    {subset === 'all' && <Row label="文献类型">
      <MultiSelectCombobox items={types} selected={f.docTypes} placeholder="不限类型，可多选"
        onChange={docTypes => update({ docTypes,
          hideNonTech: f.hideNonTech && !docTypes.some(t => nonTech.includes(t)) })} />
    </Row>}
    {!agenda && <Row label="结果清理">
      <button type="button" className="ex-clean-switch" role="switch" aria-checked={f.hideNonTech}
        data-testid="toggle-hide-nontech" onClick={() => update({ hideNonTech: !f.hideNonTech,
          docTypes: f.hideNonTech ? f.docTypes : f.docTypes.filter(t => !nonTech.includes(t)) })}>
        <span className="ex-switch-track" aria-hidden="true" />
        隐藏非技术与重复项
        <span className="ex-count-mono">{facets.nonTechCount.toLocaleString()}</span>
      </button>
    </Row>}
  </>
}

export function FilterBar({ filters: f, setFilters, venues, groups, activeGroup, facets, db,
  topicItems, subtagItems, procItems, toggleTopic, onYears, onReset, total, packs, activePacks, packMeta, isLoadingShards, onPackChange }) {
  const [panel, setPanel] = useState(null)
  const [height, setHeight] = useState(0)
  const root = useRef(null)
  const body = useRef(null)
  const id = useId()
  const reduced = useReducedMotion()
  const update = patch => setFilters(prev => ({ ...prev, ...patch }))
  const tabs = [
    ['venues', '刊物来源', '来源', f.venues.length],
    ['topics', '研究方向', '方向', f.topics.length + f.subtags.length],
    ['years', '年份范围', '年份', f.yearRange[0] !== 2000 || f.yearRange[1] !== 2026],
    ['records', '收录范围', '收录', f.recordScope !== 'all' || !f.hideNonTech || f.tutorialOnly || f.eaOnly || f.docTypes.length],
    ['more', '工艺与单位', '工艺与单位', f.procs.length + f.normAffs.length],
  ]
  const active = tabs.some(t => t[3])
  const affItems = React.useMemo(() => {
    if (panel !== 'more') return []
    return db.normAffs.map((label, i) => ({ value: label, label, count: facets.normAffCounts[i] || 0 }))
      .filter(({ label }) => label && label !== '未获取' && label !== '无署名（编辑部）')
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
  }, [db, facets, panel])

  useLayoutEffect(() => {
    if (!panel) { setHeight(0); return }
    const el = body.current
    const measure = () => setHeight(el.offsetHeight)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [panel])

  useEffect(() => {
    if (!panel) return
    const closeOutside = e => {
      if (root.current?.contains(e.target) || e.target.closest('[data-combobox-dropdown]')) return
      setPanel(null)
    }
    const escape = e => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('[role=dialog]')) return
      e.stopPropagation()
      close()
    }
    document.addEventListener('click', closeOutside, true)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('click', closeOutside, true)
      document.removeEventListener('keydown', escape)
    }
  }, [panel, reduced])

  function close() {
    const activeButton = root.current.querySelector('.ex-filter-trigger[aria-expanded="true"]')
    activeButton?.focus({ preventScroll: true })
    if (root.current.getBoundingClientRect().top < 0) {
      window.scrollTo({ top: 0, behavior: reduced ? 'instant' : 'smooth' })
    }
    setPanel(null)
  }

  return <MotionConfig reducedMotion="user"><div className="ex-filters" ref={root}>
    <PackBar packs={packs} activePacks={activePacks} packMeta={packMeta}
      isLoadingShards={isLoadingShards} onPackChange={onPackChange} />
    <div className="ex-filter-rail" role="group" aria-label="论文筛选">
      {tabs.map(([key, label, short, applied]) => (
        <button type="button" key={key} id={id + key} className="ex-filter-trigger"
          aria-label={label} aria-expanded={panel === key} aria-controls={panel === key ? id + '-panel-' + key : undefined}
          data-applied={Boolean(applied)} data-testid={'filter-' + key}
          onClick={() => setPanel(panel === key ? null : key)}>
          {panel === key && <motion.span className="ex-filter-glide" layoutId={id + '-glide'}
            transition={reduced ? { duration: 0 } : { type: 'spring', stiffness: 420, damping: 36 }} />}
          <svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" strokeWidth="1.65"
            strokeLinecap="round" strokeLinejoin="round" fill="none" aria-hidden="true">
            <path d={icons[key]} />
          </svg>
          <span className="ex-wide-label">{label}</span><span className="ex-small-label">{short}</span>
          <Chevron open={panel === key} />
        </button>
      ))}
    </div>
    <motion.div className="ex-filter-stage" initial={false} animate={{ height }}
      transition={reduced ? { duration: 0 } : { duration: .24, ease: [.22, .75, .2, 1] }}>
      <AnimatePresence initial={false} mode="popLayout">
        {panel && <motion.section key={panel} id={id + '-panel-' + panel} ref={body} aria-labelledby={id + panel}
          initial={{ y: -5, opacity: 0 }} animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -3, pointerEvents: 'none' }}
          transition={reduced ? { duration: 0 } : { duration: .17, ease: [.2, 0, 0, 1] }}>
          <div className="ex-filter-sheet">
            {panel === 'venues' && <SourceFilters filters={f} groups={groups} activeGroup={activeGroup}
              venues={venues} facets={facets} update={update} />}
            {panel === 'topics' && <ResearchFilters filters={f} update={update}
              topicItems={topicItems} subtagItems={subtagItems} toggleTopic={toggleTopic} activePacks={activePacks} />}
            {panel === 'years' && <YearFilters range={f.yearRange} onYears={onYears} />}
            {panel === 'records' && <RecordFilters filters={f} update={update} facets={facets} db={db} />}
            {panel === 'more' && <>
              <Row label={activePacks.some(isOpticalPack) ? '工艺与平台' : '工艺节点'}>
                <MultiSelectCombobox items={procItems} selected={f.procs} onChange={procs => update({ procs })}
                  placeholder={activePacks.some(isOpticalPack) ? '搜索 28 nm、GaN、SiPh、SiN、TFLN…' : '搜索 65 nm、28 nm、BCD、GaN…'} />
                {f.procs.length > 1 && <MatchMode label="工艺组合" value={f.procMode}
                  onChange={procMode => update({ procMode })} />}
              </Row>
              <Row label="第一作者单位">
                <MultiSelectCombobox items={affItems} selected={f.normAffs} onChange={normAffs => update({ normAffs })}
                  placeholder="搜索 TU Delft、MIT、Tsinghua…" maxRendered={80} />
              </Row>
            </>}
            <div className="ex-filter-footer">
              <span aria-live="polite">已匹配 <strong>{total.toLocaleString()}</strong> 条</span>
              {active && <button type="button" className="ex-link-btn" onClick={onReset}>清除筛选</button>}
              <button type="button" className="ex-btn-sm is-primary" onClick={close}>查看结果</button>
            </div>
          </div>
        </motion.section>}
      </AnimatePresence>
    </motion.div>
  </div></MotionConfig>
}
