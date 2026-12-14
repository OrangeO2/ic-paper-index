import React, { useEffect, useMemo, useState } from 'react'
import { FormattedTitle, HighlightText } from '../lib/latex.jsx'
import {
  STATUS_OPTIONS,
  JOURNAL_VENUES,
  formatDocTypeLabel,
  formatVenueAbbr,
  formatVolTypeLabel,
  paperToBibTeX,
  toIEEECitation,
  toJSON,
} from '../lib/paperEngine.js'
import {
  CopyField,
  DrawerPopup,
  SmartToggleSwitch,
  copyTextToClipboard,
} from '../vendor_dakota/index.js'

const paths = {
  prev: 'm14.5 6-6 6 6 6',
  next: 'm9.5 6 6 6-6 6',
  close: 'M6 6l12 12M18 6 6 18',
  bookmark: 'M6 4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17l-6-4-6 4z',
  open: 'M6 18 18 6M7 6h11v11',
  link: 'M10 14l4-4M8 11l-3 3a4 4 0 0 0 5.7 5.7l3-3M16 13l3-3a4 4 0 0 0-5.7-5.7l-3 3',
}

function Icon({ name, filled }) {
  return <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"
    stroke="currentColor" fill={filled ? 'currentColor' : 'none'} strokeWidth="1.7"
    strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>
}

function PublicationInfo({ paper, onToast }) {
  const fields = [
    [JOURNAL_VENUES.has(paper.venue) ? '出版日期' : '会议日期', paper.publication_date],
    ['文档号', paper.arnumber],
    ['出版物编号', paper.publication_number],
    ['期编号', paper.is_number],
    ['议程编号', paper.agendaSlot],
  ].filter(([, value]) => value)
  return (
    <section className="ex-publication" aria-label={paper.isAgenda ? '议程信息' : '出版信息'} data-testid="publication-details">
      <CopyField
        value={paper.hasDoi ? paper.doi : paper.doiUrl}
        label={paper.isAgenda ? '议程链接' : paper.hasDoi ? 'DOI' : paper.isIeeeDocId ? 'IEEE 链接' : '题录链接'}
        href={paper.doiUrl || undefined}
        compact appearance={{ shadow: false, background: '#F6F7F9' }}
        masked={false} unmaskedOnly={true} copyLabel="复制" toastLabel="已复制"
        onCopy={(_, ok) => onToast(ok ? (paper.hasDoi ? '已复制 DOI' : '已复制链接') : '复制失败，请手动选中')}
      />
      {!!fields.length && <dl className="ex-pub-details">
        {fields.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>}
      {paper.isAgenda && <p>按当届会议议程收录，未计入出版统计。</p>}
      {paper.related && <p>{paper.related.note}{' '}
        {paper.related.url && <a href={paper.related.url} target="_blank" rel="noopener noreferrer">
          {paper.related.label} <Icon name="open" />
        </a>}
      </p>}
    </section>
  )
}

/**
 * Slide-over paper detail drawer powered by Dakota `#2321 DrawerPopup`,
 * unmasked plaintext `#1821 CopyField`, and `#0941 SmartToggleSwitch`.
 */
export function DetailDrawer({
  paper,
  index,
  total,
  open,
  onClose,
  onPrev,
  onNext,
  parsedQuery,
  userStore,
  onToggleBookmark,
  onSetStatus,
  onSetNote,
  onResolveNotes,
  onFilterAuthor,
  onFilterAff,
  onFilterTopic,
  onFilterSubtag,
  onFilterProc,
  onToast,
  related,
  onRelated,
  folderNames,
  onFolder,
  onShare,
}) {
  const [citeFormat, setCiteFormat] = useState('bib') // 'bib' | 'ieee' | 'json'
  const [showRawLatex, setShowRawLatex] = useState(false)
  const [citeCopied, setCiteCopied] = useState(false)

  // Reset per-paper ephemeral toggles when switching paper
  useEffect(() => {
    setShowRawLatex(false)
    const body = document.querySelector('.ex-drawer-body')
    if (body?.parentElement) body.parentElement.scrollTop = 0
    setCiteCopied(false)
  }, [paper?.id])

  // Keyboard ← / → prev/next while drawer open (ignoring active textarea/input)
  useEffect(() => {
    if (!open || !paper) return
    const onKey = (e) => {
      const tag = (e.target?.tagName || '').toUpperCase()
      if (e.defaultPrevented || e.target.closest('[role=tablist]')) return
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if (e.key === 'ArrowLeft') { e.preventDefault(); onPrev() }
      else if (e.key === 'ArrowRight') { e.preventDefault(); onNext() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, paper, onPrev, onNext])

  const citationText = useMemo(() => {
    if (!paper) return ''
    if (citeFormat === 'bib') return paperToBibTeX(paper)
    if (citeFormat === 'ieee') return toIEEECitation(paper)
    return toJSON([paper])
  }, [paper, citeFormat])

  const isBookmarked = Boolean(paper && userStore?.bookmarks?.[paper.doi])
  const curStatus = (paper && userStore?.status?.[paper.doi]) || 'unread'
  const curNote = (paper && userStore?.notes?.[paper.doi]) || ''

  const handleCopyCitation = async () => {
    const ok = await copyTextToClipboard(citationText)
    setCiteCopied(true)
    onToast(ok ? `已复制 ${citeFormat.toUpperCase()} 引文` : '复制失败，请手动选中')
    setTimeout(() => setCiteCopied(false), 1800)
  }

  const institution = paper?.norm_aff && paper.norm_aff !== '未获取' ? paper.norm_aff.trim() : ''
  const affiliation = paper?.aff_display?.trim() || ''
  const showOriginal = affiliation && affiliation !== '未获取' && affiliation !== institution
  const headerSlot = paper && (
    <div className="ex-drawer-nav">
      <div className="ex-paper-step">
        <button type="button" disabled={index <= 0} onClick={onPrev} title="上一篇 (←)" aria-label="上一篇">
          <Icon name="prev" />
        </button>
        <button type="button" disabled={index < 0 || index >= total - 1} onClick={onNext} title="下一篇 (→)" aria-label="下一篇">
          <Icon name="next" />
        </button>
      </div>
      <span className="ex-drawer-pos">
        {index < 0 ? '列表外' : (index + 1).toLocaleString() + ' / ' + total.toLocaleString()}
      </span>
      <button type="button" className="ex-library-toggle" aria-pressed={isBookmarked}
        onClick={() => onToggleBookmark(paper.doi)} title="收藏 / 取消收藏 (b)" data-testid="drawer-bookmark-btn">
        <Icon name="bookmark" filled={isBookmarked} />{isBookmarked ? '已收藏' : '收藏'}
      </button>
      <button type="button" onClick={onClose} aria-label="关闭详情抽屉"><Icon name="close" /></button>
    </div>
  )

  const footerSlot = paper && (
    <div className="ex-drawer-footer">
      <button type="button" className="ex-share-paper" onClick={() => onShare(paper)} aria-label="复制本站单篇链接">
        <Icon name="link" />复制链接
      </button>
      {(paper.ieeeUrl || paper.doiUrl) && <a className="ex-ext-link" href={paper.ieeeUrl || paper.doiUrl}
        target="_blank" rel="noopener noreferrer">
        {paper.isAgenda ? '查看官方议程' : paper.ieeeUrl ? '在 IEEE Xplore 查看' : paper.hasDoi ? '打开 DOI' : '查看原始题录'} <Icon name="open" />
      </a>}
    </div>
  )

  return (
    <DrawerPopup
      open={Boolean(open && paper)}
      onClose={onClose}
      side="right"
      drawerWidth="min(580px, 92vw)"
      headerSlot={headerSlot}
      footerSlot={footerSlot}
      ariaLabel={paper ? `论文详情：${paper.title}` : '论文详情'}
    >
      {paper && (
        <div key={paper.doi} className="ex-drawer-body" data-testid="paper-detail-drawer">
          {/* Title + academic metadata line */}
          <div className="ex-drawer-title-block">
            <div className="ex-drawer-meta-line">
              <cite className="ex-venue-cite">{formatVenueAbbr(paper.venue, paper.year)}</cite>
              <span>·</span>
              <span className="ex-mono-meta" style={{ color: '#111827', fontWeight: 500 }}>
                {paper.year}
              </span>
              {paper.volume && !/\bvol\./i.test(paper.pages) && <span>vol. {paper.volume}</span>}
              {paper.issue && <span>no. {paper.issue}</span>}
              {paper.pagesFormatted && (
                <>
                  <span>·</span>
                  <span className="ex-mono-meta">{paper.pagesFormatted}</span>
                </>
              )}
              <span>·</span>
              <span>{formatDocTypeLabel(paper.doc_type)}</span>
              {paper.section === 'tutorial' && (
                <>
                  <span>·</span>
                  <span>{formatVolTypeLabel(paper.vol_type) || '教程'}</span>
                </>
              )}
              {paper.is_ea && (
                <>
                  <span>·</span>
                  <span style={{ color: '#2563EB', fontWeight: 500 }}>Early Access</span>
                </>
              )}
            </div>

            <h2 className="ex-drawer-title" data-testid="drawer-paper-title">
              <FormattedTitle title={paper.title} showRaw={showRawLatex} />
            </h2>

            {paper.hasRawLatex && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="ex-btn-sm"
                  onClick={() => setShowRawLatex((v) => !v)}
                  data-testid="toggle-raw-latex-btn"
                >
                  {showRawLatex ? '显示格式化公式' : '查看原始 $...$ 字符串'}
                </button>
                <span style={{ fontSize: 11, color: '#6B7280' }}>
                  该标题含行内 LaTeX 源码
                </span>
              </div>
            )}
          </div>

          <dl className="ex-byline">
            <div>
              <dt>作者{paper.authorList.length > 1 ? ' · ' + paper.authorList.length : ''}</dt>
              <dd>
                {paper.authorList.length ? paper.authorList.map((au, i) => (
                  <React.Fragment key={i}>
                    {i > 0 && <span className="ex-byline-sep"> · </span>}
                    <button type="button" onClick={() => { onFilterAuthor(au); onClose() }}>
                      <HighlightText text={au} parsedQuery={parsedQuery} field="authors" />
                    </button>
                  </React.Fragment>
                )) : '暂无作者信息'}
              </dd>
            </div>
            {(institution || showOriginal || !paper.candidateAff) && <div>
              <dt>第一作者单位</dt>
              <dd>
                {institution && (
                  <button type="button" onClick={() => { onFilterAff(paper.norm_aff); onClose() }}>
                    <HighlightText text={paper.norm_aff} parsedQuery={parsedQuery} field="aff" />
                  </button>
                )}
                {showOriginal && (
                  <small>{paper.isAgenda ? '议程署名' : '原文记录'} · <HighlightText text={paper.aff_display} parsedQuery={parsedQuery} field="aff" /></small>
                )}
                {!institution && !showOriginal && '尚未确认'}
              </dd>
            </div>}
            {paper.candidateAff && <div data-testid="candidate-affiliation">
              <dt>第一作者单位</dt>
              <dd>{paper.candidateAff.name} <span className="ex-plain-tag ex-pending">候选 · 待核</span>
                <small>{paper.candidateAff.basis} 不计入机构排行。{' '}
                  <a href={paper.candidateAff.url} target="_blank" rel="noopener noreferrer">查看依据</a>
                </small>
              </dd>
            </div>}
            <div>
              <dt>主题与方向</dt>
              <dd>
                <div className="ex-tag-list">
                  {paper.topic && (
                    <button
                      type="button"
                      className="ex-plain-tag"
                      style={{ borderColor: '#D4D4D8', color: '#111827' }}
                      onClick={() => { onFilterTopic(paper.topic); onClose() }}
                    >
                      {paper.topic}
                    </button>
                  )}
                  {paper.subtags.map((st) => (
                    <button
                      key={st}
                      type="button"
                      className="ex-plain-tag"
                      onClick={() => { onFilterSubtag(st); onClose() }}
                    >
                      {st}
                    </button>
                  ))}
                  {paper.process.map((pr) => (
                    <button
                      key={pr}
                      type="button"
                      className="ex-plain-tag is-mono"
                      onClick={() => { onFilterProc(pr); onClose() }}
                    >
                      {pr}
                    </button>
                  ))}
                </div>
              </dd>
            </div>
          </dl>

          <PublicationInfo paper={paper} onToast={onToast} />

          <div className="ex-reading-group">
            <div className="ex-reading-row">
              <span className="ex-drawer-sec-lbl">阅读状态</span>
              <SmartToggleSwitch size="sm" ariaLabel="阅读状态" options={STATUS_OPTIONS}
                value={curStatus} onChange={val => onSetStatus(paper.doi, val)} />
            </div>
            <div className="ex-reading-row">
              <span className="ex-drawer-sec-lbl">收藏文件夹</span>
              <form className="ex-folder-form" onSubmit={e => {
                e.preventDefault()
                onFolder([paper], e.currentTarget.elements.folder.value)
              }}>
                <input name="folder" aria-label="收藏文件夹名称" list="ex-folders" maxLength={64}
                  defaultValue={userStore.folders[paper.doi] || ''} placeholder="新建或选择文件夹" />
                <button className="ex-btn-sm" type="submit" aria-label="保存文件夹">保存</button>
                {userStore.folders[paper.doi] && <button type="button" className="ex-link-btn" onClick={e => {
                  e.currentTarget.form.elements.folder.value = ''
                  onFolder([paper], '')
                }}>移出</button>}
              </form>
            </div>
          </div>

          {/* Personal Note (auto-saved to localStorage) */}
          <div className="ex-drawer-sec">
            <div className="ex-drawer-sec-lbl">
              <span>个人笔记</span>
              <span className="ex-note-hint">自动保存在本机</span>
            </div>
            <textarea
              className="ex-drawer-note"
              value={curNote}
              onChange={(e) => onSetNote(paper.doi, e.target.value)}
              placeholder="记录核心拓扑、FOM、功耗、效率或复现要点…"
              data-testid="drawer-note-textarea"
            />
            {userStore.noteCopies[paper.doi]?.length > 0 && (
              <div className="ex-note-copies">
                <strong>这篇论文有另一份笔记</strong>
                {userStore.noteCopies[paper.doi].map((text, i) => <p key={i}>{text}</p>)}
                <button className="ex-btn-sm" onClick={() => onResolveNotes(paper.doi,
                  [...new Set([curNote, ...userStore.noteCopies[paper.doi]])].filter(Boolean).join('\n\n'))}>
                  合并笔记
                </button>
                <button className="ex-link-btn" onClick={() => onResolveNotes(paper.doi, curNote)}>仅保留输入框内容</button>
              </div>
            )}
          </div>

          {related.length > 0 && <section className="ex-drawer-sec">
            <div className="ex-drawer-sec-lbl">相关论文 · 共同署名与题名关键词</div>
            {related.map(({ paper: other, shared, overlap }) => (
              <button key={other.doi} type="button" className="ex-related" onClick={() => onRelated(other)}>
                <small>{other.venue} {other.year} · {shared.length} 位同名作者 · {overlap.slice(0, 3).join(' / ')}</small>
                {other.titlePlain}
              </button>
            ))}
          </section>}

          {/* Citation Box (BibTeX / IEEE / JSON) */}
          <div className="ex-drawer-sec">
            <div className="ex-drawer-sec-lbl">
              <span>引用格式</span>
            </div>
            <div className="ex-cite-box">
              <div className="ex-cite-head">
                <div className="ex-cite-tabs" role="tablist">
                  {[
                    ['bib', 'BibTeX'],
                    ['ieee', 'IEEE 引文'],
                    ['json', 'JSON'],
                  ].map(([id, lbl]) => (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={citeFormat === id}
                      className={`ex-cite-tab ${citeFormat === id ? 'is-on' : ''}`}
                      onClick={() => { setCiteFormat(id); setCiteCopied(false) }}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="ex-btn-sm"
                  onClick={handleCopyCitation}
                  data-testid="drawer-copy-cite-btn"
                >
                  {citeCopied ? '✓ 已复制' : '复制'}
                </button>
              </div>
              <pre className="ex-cite-pre" data-testid="drawer-cite-pre" tabIndex={0} role="region" aria-label="引文内容">
                {citationText}
              </pre>
            </div>
          </div>
        </div>
      )}
    </DrawerPopup>
  )
}
