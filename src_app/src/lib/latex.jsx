import React from 'react'
import { flattenTitleNodes, parseTitleLatex } from './latexCore.js'
import { buildHighlightRegex } from './paperEngine.js'

export { flattenTitleNodes, parseTitleLatex }

/**
 * Zero-XSS inline LaTeX math formatter & accent/unit/acronym-aware `<mark>` highlighter.
 * Handles all 77 raw `$`/`\` title strings in `papers_data.js` (including all 7
 * malformed single-`$` fragments) using pure React elements — ZERO `dangerouslySetInnerHTML`.
 */

function makeFieldRegex(parsedQuery, field = 'all') {
  const base = buildHighlightRegex(parsedQuery, field)
  if (!base) return null
  try {
    return new RegExp(base.source, 'gi')
  } catch {
    return null
  }
}

/**
 * Split plain text with safe `<mark>` React elements (ZERO dangerouslySetInnerHTML).
 */
export function renderHighlightedText(text, parsedQuery, keyPrefix = 'h', field = 'all') {
  const s = text === null || text === undefined ? '' : String(text)
  if (!s || !parsedQuery || !parsedQuery.valid || parsedQuery.empty) return s

  const re = makeFieldRegex(parsedQuery, field)
  if (!re) return s

  const out = []
  let last = 0
  let count = 0
  let m
  while ((m = re.exec(s)) !== null) {
    if (m[0].length === 0) {
      re.lastIndex++
      if (re.lastIndex > s.length) break
      continue
    }
    if (m.index > last) out.push(s.slice(last, m.index))
    out.push(
      <mark key={`${keyPrefix}-${count}`} className="ex-mark">
        {m[0]}
      </mark>
    )
    last = m.index + m[0].length
    count++
    if (count >= 48) break
  }
  if (last === 0) return s
  if (last < s.length) out.push(s.slice(last))
  return out
}

function findFlatSpans(flatText, re) {
  const spans = []
  if (!flatText || !re) return spans
  let m
  let count = 0
  while ((m = re.exec(flatText)) !== null) {
    if (m[0].length === 0) {
      re.lastIndex++
      if (re.lastIndex > flatText.length) break
      continue
    }
    spans.push([m.index, m.index + m[0].length])
    count++
    if (count >= 48) break
  }
  return spans
}

function sliceBySpans(text, offset, spans, keyPrefix) {
  if (!text || !spans.length) return text
  const end = offset + text.length
  const out = []
  let cursor = offset
  let idx = 0
  for (let i = 0; i < spans.length; i++) {
    const [s, e] = spans[i]
    if (e <= offset) continue
    if (s >= end) break
    const lo = Math.max(s, offset)
    const hi = Math.min(e, end)
    if (lo > cursor) out.push(text.slice(cursor - offset, lo - offset))
    if (hi > lo) {
      out.push(
        <mark key={`${keyPrefix}-${idx++}`} className="ex-mark">
          {text.slice(lo - offset, hi - offset)}
        </mark>
      )
    }
    cursor = hi
  }
  if (out.length === 0) return text
  if (cursor < end) out.push(text.slice(cursor - offset))
  return out
}

function renderMathNodesWithSpans(nodes, spans, state, prefix) {
  return nodes.map((n, idx) => {
    const key = `${prefix}-${idx}`
    if (n.k === 'i') {
      const start = state.pos
      state.pos += n.v.length
      return (
        <i key={key} className="ex-math-i">
          {sliceBySpans(n.v, start, spans, key)}
        </i>
      )
    }
    if (n.k === 'sub') {
      return (
        <sub key={key} className="ex-sub">
          {renderMathNodesWithSpans(n.c, spans, state, key)}
        </sub>
      )
    }
    if (n.k === 'sup') {
      return (
        <sup key={key} className="ex-sup">
          {renderMathNodesWithSpans(n.c, spans, state, key)}
        </sup>
      )
    }
    const start = state.pos
    state.pos += n.v.length
    return (
      <React.Fragment key={key}>
        {sliceBySpans(n.v, start, spans, key)}
      </React.Fragment>
    )
  })
}

/**
 * Clean academic paper title renderer:
 * - Normal mode: formats inline LaTeX `$...$` + cross-node safe `<mark>` highlight
 *   (so searching `8λ` highlights both `8` and italic `λ` cleanly!).
 * - Raw mode (`showRaw={true}`): displays exact verbatim string from `papers_data.js`.
 */
export function FormattedTitle({ title, parsedQuery, showRaw = false }) {
  if (showRaw || (!title.includes('$') && !title.includes('\\'))) {
    return <>{renderHighlightedText(title, parsedQuery, 't', 'title')}</>
  }
  const nodes = parseTitleLatex(title)
  const re = makeFieldRegex(parsedQuery, 'title')
  const spans = re ? findFlatSpans(flattenTitleNodes(nodes), re) : []
  const state = { pos: 0 }
  return <>{renderMathNodesWithSpans(nodes, spans, state, 'm')}</>
}

export function HighlightText({ text, parsedQuery, field = 'all' }) {
  return <>{renderHighlightedText(text, parsedQuery, 'x', field)}</>
}
