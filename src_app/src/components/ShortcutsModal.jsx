import React, { useEffect } from 'react'

const SHORTCUTS = [
  ['/', '或 Ctrl+K', '聚焦搜索框'],
  ['↑ / ↓', '或 j / k', '在论文列表中上下移动'],
  ['Enter', '', '打开当前高亮论文详情抽屉'],
  ['← / →', '', '抽屉内切换上一篇 / 下一篇'],
  ['b', '', '切换当前论文星标收藏'],
  ['Esc', '', '关闭抽屉、弹窗或筛选面板'],
  ['?', '', '打开 / 关闭快捷键说明'],
]

const SYNTAX_ROWS = [
  ['ISSCC 2025', '在全部字段中识别来源与年份。引号可保留普通词检索'],
  ['10-bit SAR ADC', '支持 10b、10-b、10 bit、10bit 和 SAR-ADC 等写法'],
  ['中文与简称', '试试无线供电、锁相环、上海交大或 aff:SJTU'],
  ['DOI / IEEE', '可粘贴 DOI、doi.org 网址或 IEEE Xplore 文档链接'],
  ['AND / 空格', '同时满足多项（大写 AND）'],
  ['OR / |', '满足任意一项（大写 OR）'],
  ['-词 / NOT', '排除词、短语或括号分组'],
  ['"..." / “...”', '中英文引号精确短语匹配'],
  ['( ... )', '括号逻辑分组'],
  ['前缀*', '词干前缀通配（如 rectif*）'],
  ['title: / t:', '仅搜索论文标题'],
  ['author: / au:', '仅搜索作者（自动忽略重音）'],
  ['aff: / org:', '仅搜索单位 / 机构'],
  ['year: / y:', '2025 · 2022-2026 · >=2024 · <=2010'],
  ['venue: / v:', '按来源匹配。VLSI 仅合卷，VLSI-all 包括两个分卷。ESSCIRC、MGWL、MWTL 按历史刊名所在年份匹配'],
  ['proc: / tag: / topic:', '按工艺标签、细分方向或主题筛选。搜索题名中的工艺用 title:'],
]

const EXAMPLE_QUERIES = [
  { label: 'ISSCC 2025 SAR ADC', query: 'ISSCC 2025 SAR ADC' },
  { label: '13.56 MHz 整流器', query: '13.56 MHz 整流器' },
  { label: '上海交通大学 LDO', query: '上海交通大学 LDO' },
  { label: '(buck OR boost) 28nm', query: '(buck OR boost) 28nm' },
  { label: 'delta-sigma', query: 'delta-sigma' },
  { label: 'author:Makinwa year:2020-2026', query: 'author:Makinwa year:2020-2026' },
  { label: 'aff:KAIST proc:28nm', query: 'aff:KAIST proc:28nm' },
  { label: '(WPT OR inductive) -implantable', query: '(WPT OR inductive) -implantable' },
  { label: 'rectif* venue:JSSC', query: 'rectif* venue:JSSC' },
  { label: 'doherty PA venue:TMTT', query: 'doherty PA venue:TMTT' },
  { label: 'GAA OR CFET venue:VLSI', query: '(GAA OR CFET) venue:VLSI' },
]

export function ShortcutsModal({ open, onClose, onRunExampleQuery, manifest }) {
  useEffect(() => {
    if (!open) return
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, onClose])

  if (!open) return null

  return (
    <div
      className="ex-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="快捷键与搜索语法"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="ex-modal-card ex-modal-card--wide">
        <div className="ex-modal-head">
          <h3 className="ex-modal-title">快捷键与搜索语法</h3>
          <button
            type="button"
            className="ex-icon-btn"
            onClick={onClose}
            aria-label="关闭"
          >
            ✕
          </button>
        </div>

        <div className="ex-modal-body">
          <div className="ex-modal-section-label">搜索语法与运算符</div>
          <div className="ex-syntax-grid">
            {SYNTAX_ROWS.map(([op, desc]) => (
              <div key={op} className="ex-syntax-row">
                <code>{op}</code>
                <span>{desc}</span>
              </div>
            ))}
          </div>
          <p className="ex-modal-norm-note">
            自动识别：<code>65nm</code> = <code>65 nm</code> = <code>65-nm</code> · <code>0.18um</code> = <code>180nm</code> · <code>uW</code> = <code>μW</code> · <code>delta-sigma</code> = <code>ΔΣ</code> · 欧文重音自动归并 · 1–3 字母缩写按整词匹配（如 <code>PA</code> 不误搜 <code>capacitor</code>）· 开启 <code>.*</code> 可用正则。
          </p>

          {onRunExampleQuery && (
            <div style={{ marginTop: 12 }}>
              <div className="ex-modal-section-label">点击试一试</div>
              <div className="ex-example-chips" data-testid="syntax-examples">
                {EXAMPLE_QUERIES.map((ex) => (
                  <button
                    key={ex.query}
                    type="button"
                    className="ex-example-btn"
                    data-example-query={ex.query}
                    onClick={() => onRunExampleQuery(ex.query)}
                  >
                    {ex.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="ex-modal-section-label" style={{ marginTop: 18 }}>
            键盘导航
          </div>
          <dl className="ex-kbd-list">
            {SHORTCUTS.map(([k1, k2, desc]) => (
              <div key={k1} className="ex-kbd-row">
                <dt className="ex-kbd-keys">
                  <kbd>{k1}</kbd>
                  {k2 && <span className="ex-kbd-alt">{k2}</span>}
                </dt>
                <dd className="ex-kbd-desc">{desc}</dd>
              </div>
            ))}
          </dl>

          <div className="ex-modal-corpus-foot">
            <div className="ex-modal-section-label">收录概况</div>
            {manifest?.meta ? (
              <>
                <p className="ex-modal-corpus-line">
                  {manifest.meta.yearMin}–{manifest.meta.yearMax} 年共收录{' '}
                  {manifest.venues?.length || 0} 个会议和期刊的{' '}
                  {manifest.meta.total.toLocaleString()} 条记录，含 {manifest.meta.agendaTotal} 条会议议程。默认隐藏{' '}
                  {(manifest.meta.publicationTotal - manifest.meta.technicalTotal).toLocaleString()} 条非技术及重复题录。会议议程不计入出版统计。
                </p>
                <p className="ex-modal-corpus-mono tnum">
                  {(manifest.venues || [])
                    .map((v) => `${v} ${(manifest.meta.byVenue?.[v]?.total || 0).toLocaleString()}`)
                    .join(' · ')}
                </p>
              </>
            ) : (
              <p className="ex-modal-corpus-line">IEEE 公开题录离线索引（2000–2026）。</p>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
