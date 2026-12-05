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
  ['venue: / v:', 'ISSCC · CICC · JSSC'],
  ['proc: / tag: / topic:', '按工艺、细分方向或主题筛选'],
]

const EXAMPLE_QUERIES = [
  { label: '(buck OR boost) 28nm', query: '(buck OR boost) 28nm' },
  { label: 'delta-sigma', query: 'delta-sigma' },
  { label: 'author:Makinwa year:2020-2026', query: 'author:Makinwa year:2020-2026' },
  { label: 'aff:KAIST proc:28nm', query: 'aff:KAIST proc:28nm' },
  { label: '(WPT OR inductive) -implantable', query: '(WPT OR inductive) -implantable' },
  { label: 'rectif* venue:JSSC', query: 'rectif* venue:JSSC' },
]

export function ShortcutsModal({ open, onClose, onRunExampleQuery }) {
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
            <p className="ex-modal-corpus-line">
              IEEE Xplore 核验题录（2000–2026，共 17,923 条；默认隐藏 452 条社论、勘误与撤稿）：
            </p>
            <p className="ex-modal-corpus-mono tnum">
              ISSCC 6,016（含 229 篇短课）· CICC 3,589（含 68 篇短课，2016 未举办）· JSSC 8,318（含 128 篇 Early{'\u00a0'}Access）
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
