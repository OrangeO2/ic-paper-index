import React, { useEffect, useMemo, useState } from 'react'
import { FormattedTitle, HighlightText } from '../lib/latex.jsx'
import {
  STATUS_OPTIONS,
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
    return toJSON([paper], userStore)
  }, [paper, citeFormat, userStore])

  const isBookmarked = Boolean(paper && userStore?.bookmarks?.[paper.doi])
  const curStatus = (paper && userStore?.status?.[paper.doi]) || 'unread'
  const curNote = (paper && userStore?.notes?.[paper.doi]) || ''

  const handleCopyCitation = async () => {
    const ok = await copyTextToClipboard(citationText)
    setCiteCopied(true)
    onToast(ok ? `已复制 ${citeFormat.toUpperCase()} 引文` : '复制失败，请手动选中')
    setTimeout(() => setCiteCopied(false), 1800)
  }

  const headerSlot = paper ? (
    <div className="ex-drawer-nav" style={{ width: '100%' }}>
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        <button
          type="button"
          className="ex-btn-sm"
          disabled={index <= 0}
          onClick={onPrev}
          title="上一篇 (←)"
        >
          ← 上一篇
        </button>
        <button
          type="button"
          className="ex-btn-sm"
          disabled={index < 0 || index >= total - 1}
          onClick={onNext}
          title="下一篇 (→)"
        >
          下一篇 →
        </button>
        <span className="ex-drawer-pos" style={{ marginLeft: 4 }}>
          {index < 0 ? '列表外' : (index + 1) + ' / ' + total.toLocaleString()}
        </span>
      </div>
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        <button
          type="button"
          className={`ex-btn-sm ${isBookmarked ? 'is-primary' : ''}`}
          onClick={() => onToggleBookmark(paper.doi)}
          title="收藏 / 取消收藏 (b)"
          data-testid="drawer-bookmark-btn"
        >
          {isBookmarked ? '★ 已收藏' : '☆ 收藏'}
        </button>
        <button
          type="button"
          className="ex-icon-btn"
          style={{ width: 28, height: 28 }}
          onClick={onClose}
          aria-label="关闭详情抽屉"
        >
          ✕
        </button>
      </div>
    </div>
  ) : null

  const footerSlot = paper ? (
    <div className="ex-drawer-footer" style={{ width: '100%' }}>
      <span className="ex-mono-meta" style={{ fontSize: 11, color: '#6B7280' }}>
        仅保存于本机浏览器
      </span>
      {paper.ieeeUrl && (
        <a
          className="ex-ext-link"
          href={paper.ieeeUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          在 IEEE Xplore 查看题录 ↗
        </a>
      )}
    </div>
  ) : null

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

          {/* Unmasked Plaintext DOI / IEEE Xplore Document ID Copy Field (#1821) */}
          <div className="ex-drawer-sec">
            <div className="ex-drawer-sec-lbl">
              <span>{paper.isAgenda ? '会议官方议程' : paper.hasDoi ? 'DOI' : paper.isIeeeDocId ? 'IEEE Xplore 链接（未收录 DOI）' : '公开题录链接（未收录 DOI）'}</span>
            </div>
            <CopyField
              value={paper.hasDoi ? paper.doi : paper.doiUrl}
              label={paper.isAgenda ? '议程链接' : paper.hasDoi ? 'DOI' : paper.isIeeeDocId ? 'IEEE 链接' : '题录链接'}
              href={paper.doiUrl || undefined}
              masked={false}
              unmaskedOnly={true}
              copyLabel="复制"
              toastLabel="已复制"
              onCopy={(val, ok) =>
                onToast(ok ? `已复制${paper.hasDoi ? ' DOI' : '链接'}` : '复制失败，请手动选中')
              }
            />
          </div>

          <div className="ex-drawer-sec" data-testid="publication-details">
            <div className="ex-drawer-sec-lbl">{paper.isAgenda ? '议程信息' : paper.ieeeUrl ? 'IEEE Xplore 题录' : '出版信息'}</div>
            <div className="ex-tag-list">
              <button type="button" className="ex-btn-sm" onClick={() => onShare(paper)}>复制本站单篇链接</button>
              <a className="ex-ext-link" href={paper.ieeeUrl || paper.doiUrl} target="_blank" rel="noopener noreferrer">
                {paper.isAgenda ? `查看官方议程 · ${paper.agendaSlot}` : paper.ieeeUrl ? `文档号 ${paper.arnumber}` : '查看馆藏题录'}
              </a>
              {paper.publication_number && <span>出版物编号 {paper.publication_number}</span>}
              {paper.is_number && <span>期编号 {paper.is_number}</span>}
            </div>
            {paper.publication_date && <div>出版或会议日期 {paper.publication_date}</div>}
            {paper.isAgenda && <div>按当届会议议程收录，未计入出版统计。</div>}
            {paper.related && (
              <div>
                {paper.related.note}{' '}
                {paper.related.url && (
                  <a className="ex-ext-link" href={paper.related.url} target="_blank" rel="noopener noreferrer">
                    {paper.related.label}
                  </a>
                )}
              </div>
            )}
          </div>

          {/* Authors */}
          <div className="ex-drawer-sec">
            <div className="ex-drawer-sec-lbl">
              <span>作者（{paper.authorList.length} 人）</span>
            </div>
            <div className="ex-tag-list">
              {paper.authorList.length > 0 ? (
                paper.authorList.map((au, i) => (
                  <button
                    key={i}
                    type="button"
                    className="ex-plain-tag"
                    onClick={() => { onFilterAuthor(au); onClose() }}
                  >
                    <HighlightText text={au} parsedQuery={parsedQuery} field="authors" />
                  </button>
                ))
              ) : (
                <span style={{ fontSize: 12.5, color: '#6B7280' }}>暂无作者信息</span>
              )}
            </div>
          </div>

          {/* Affiliations */}
          <div className="ex-drawer-sec">
            <div className="ex-drawer-sec-lbl">
              <span>第一作者单位</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {paper.norm_aff && paper.norm_aff !== '未获取' && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 11.5, color: '#6B7280' }}>标准名称：</span>
                  <button
                    type="button"
                    className="ex-plain-tag"
                    style={{ color: '#111827', fontWeight: 500 }}
                    onClick={() => { onFilterAff(paper.norm_aff); onClose() }}
                  >
                    <HighlightText text={paper.norm_aff} parsedQuery={parsedQuery} field="aff" />
                  </button>
                </div>
              )}
              <div style={{ fontSize: 12.5, color: '#4B5563', lineHeight: 1.45 }}>
                <span style={{ fontSize: 11.5, color: '#6B7280' }}>{paper.isAgenda ? '议程署名' : '原文记录'} · </span>
                {paper.aff_display ? (
                  <HighlightText text={paper.aff_display} parsedQuery={parsedQuery} field="aff" />
                ) : (
                  '—'
                )}
              </div>
            </div>
          </div>

          {paper.candidateAff && (
            <div className="ex-drawer-sec" data-testid="candidate-affiliation">
              <div className="ex-drawer-sec-lbl">候选第一作者单位（待核）</div>
              <div>{paper.candidateAff.name}</div>
              <div style={{ fontSize: 12.5, color: '#4B5563', lineHeight: 1.5 }}>
                {paper.candidateAff.basis} 不计入机构排行。{' '}
                <a className="ex-ext-link" href={paper.candidateAff.url} target="_blank" rel="noopener noreferrer">查看依据</a>
              </div>
            </div>
          )}

          {/* Topic / Subtags / Process */}
          <div className="ex-drawer-sec">
            <div className="ex-drawer-sec-lbl">
              <span>主题与方向</span>
            </div>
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
          </div>

          {/* Reading status (#0941 SmartToggleSwitch) */}
          <div className="ex-drawer-sec">
            <div className="ex-drawer-sec-lbl">
              <span>阅读状态</span>
            </div>
            <div>
              <SmartToggleSwitch
                size="sm"
                ariaLabel="阅读状态"
                options={STATUS_OPTIONS}
                value={curStatus}
                onChange={(val) => onSetStatus(paper.doi, val)}
              />
            </div>
          </div>

          <form className="ex-folder-form" onSubmit={e => {
            e.preventDefault()
            onFolder([paper], e.currentTarget.elements.folder.value)
          }}>
            <input name="folder" aria-label="收藏文件夹名称" list="ex-folders" maxLength={64}
              defaultValue={userStore.folders[paper.doi] || ''} placeholder="新建或选择收藏文件夹" />
            <button className="ex-btn-sm" type="submit">保存文件夹</button>
            {userStore.folders[paper.doi] && <button type="button" className="ex-link-btn" onClick={e => {
              e.currentTarget.form.elements.folder.value = ''
              onFolder([paper], '')
            }}>移出</button>}
          </form>

          {/* Personal Note (auto-saved to localStorage) */}
          <div className="ex-drawer-sec">
            <div className="ex-drawer-sec-lbl">
              <span>个人笔记</span>
              <span style={{ fontSize: 10.5, color: '#9CA3AF' }}>自动保存在本地浏览器</span>
            </div>
            <textarea
              className="ex-drawer-note"
              value={curNote}
              onChange={(e) => onSetNote(paper.doi, e.target.value)}
              placeholder="记录核心拓扑、FOM、功耗、效率或复现要点…"
              data-testid="drawer-note-textarea"
            />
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
              <pre className="ex-cite-pre" data-testid="drawer-cite-pre">
                {citationText}
              </pre>
            </div>
          </div>
        </div>
      )}
    </DrawerPopup>
  )
}
