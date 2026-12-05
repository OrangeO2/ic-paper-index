/**
 * Pure JavaScript (zero React/JSX) LaTeX inline math parser & plain-text flattener.
 * Shared by both `paperEngine.js` (Node-importable indexing of the 77 raw `$...$` titles)
 * and `latex.jsx` (React rendering with zero `dangerouslySetInnerHTML`).
 */

const SYMBOL_MAP = {
  Delta: 'Δ',
  Sigma: 'Σ',
  lambda: 'λ',
  mu: 'μ',
  Omega: 'Ω',
  sigma: 'σ',
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  pi: 'π',
  phi: 'φ',
  theta: 'θ',
  times: ' × ',
  cdot: '·',
  circ: '°',
  pm: '±',
  sqrt: '√',
  surd: '√',
  vert: '|',
  max: 'max',
  le: '≤',
  ge: '≥',
  leq: '≤',
  geq: '≥',
}

const ITALIC_SYMBOLS = new Set(['λ', 'σ', 'α', 'β', 'γ', 'φ', 'θ'])

function readBraceGroup(str, start) {
  if (str[start] !== '{') return { inner: str[start] || '', next: start + 1 }
  let depth = 0
  let i = start
  while (i < str.length) {
    if (str[i] === '\\' && i + 1 < str.length) { i += 2; continue }
    if (str[i] === '{') depth++
    else if (str[i] === '}') {
      depth--
      if (depth === 0) return { inner: str.slice(start + 1, i), next: i + 1 }
    }
    i++
  }
  return { inner: str.slice(start + 1), next: str.length }
}

function repairOddDollar(title) {
  const s = title.replace(/\blt;\s*/g, '< ')
  const count = (s.match(/\$/g) || []).length
  if (count % 2 === 0) return s
  return s
    .replace(/(^|\s)((?:\d*\.?\d*|\{[\d.]+\})(?:\\[a-zA-Z%]+|\^|_|\{\\?%\})[^\s$]*)\$/g, '$1$$$2$')
    .replace(/(\s)(\d+\.?\d*\\mu\s*\\mathrm\{[^}]+\})\$/g, '$1$$$2$')
}

function parseMathExpr(expr, upright = false) {
  const cleaned = expr
    .replace(/(\d)\.\s+(\d)/g, '$1.$2')
    .replace(/\bm\s+m\b/g, 'mm')
    .replace(/\bG\s+Hz\b/g, 'GHz')
    .replace(/\bM\s+Hz\b/g, 'MHz')
    .replace(/\bd\s+B\b/g, 'dB')
  const nodes = []
  let i = 0

  const pushText = (v) => {
    if (!v) return
    const last = nodes[nodes.length - 1]
    if (last && last.k === 't') last.v += v
    else nodes.push({ k: 't', v })
  }

  while (i < cleaned.length) {
    const ch = cleaned[i]
    if (ch === '\\') {
      const nextCh = cleaned[i + 1]
      if (!nextCh) { i++; continue }
      if (!/[a-zA-Z]/.test(nextCh)) {
        if (nextCh === ',' || nextCh === ';') pushText('\u202f')
        else if (nextCh === ' ') pushText(' ')
        else pushText(nextCh)
        i += 2
        continue
      }
      let j = i + 1
      while (j < cleaned.length && /[a-zA-Z]/.test(cleaned[j])) j++
      const cmd = cleaned.slice(i + 1, j)
      i = j
      while (i < cleaned.length && cleaned[i] === ' ' && cleaned[i + 1] === '{') i++

      if (cmd === 'text' || cmd === 'mathrm' || cmd === 'mathsf' || cmd === 'mathbf') {
        if (cleaned[i] === '{') {
          const grp = readBraceGroup(cleaned, i)
          i = grp.next
          nodes.push(...parseMathExpr(grp.inner, true))
        }
        continue
      }
      if (cmd === 'boldsymbol') {
        if (cleaned[i] === '{') {
          const grp = readBraceGroup(cleaned, i)
          i = grp.next
          nodes.push(...parseMathExpr(grp.inner, upright))
        }
        continue
      }
      if (cmd === 'sqrt') {
        pushText('√')
        if (cleaned[i] === '{') {
          const grp = readBraceGroup(cleaned, i)
          i = grp.next
          nodes.push(...parseMathExpr(grp.inner, upright))
        }
        continue
      }
      if (Object.prototype.hasOwnProperty.call(SYMBOL_MAP, cmd)) {
        const sym = SYMBOL_MAP[cmd]
        if (ITALIC_SYMBOLS.has(sym) && !upright) {
          nodes.push({ k: 'i', v: sym })
        } else {
          pushText(sym)
        }
        continue
      }
      pushText(cmd)
      continue
    }

    if (ch === '^' || ch === '_') {
      const kind = ch === '^' ? 'sup' : 'sub'
      i++
      while (i < cleaned.length && cleaned[i] === ' ') i++
      if (i < cleaned.length) {
        if (cleaned[i] === '{') {
          const grp = readBraceGroup(cleaned, i)
          i = grp.next
          const subNodes = parseMathExpr(grp.inner, true)
          if (kind === 'sup' && subNodes.length === 1 && subNodes[0].k === 't' && subNodes[0].v.trim() === '°') {
            pushText('°')
          } else {
            nodes.push({ k: kind, c: subNodes })
          }
        } else if (cleaned[i] === '\\') {
          let j = i + 1
          while (j < cleaned.length && /[a-zA-Z]/.test(cleaned[j])) j++
          const cmd = cleaned.slice(i + 1, j)
          i = j
          if (kind === 'sup' && cmd === 'circ') pushText('°')
          else nodes.push({ k: kind, c: [{ k: 't', v: SYMBOL_MAP[cmd] || cmd }] })
        } else {
          nodes.push({ k: kind, c: [{ k: 't', v: cleaned[i] }] })
          i++
        }
      }
      continue
    }

    if (ch === '{') {
      const grp = readBraceGroup(cleaned, i)
      i = grp.next
      nodes.push(...parseMathExpr(grp.inner, upright))
      continue
    }

    if (ch === '}') { i++; continue }

    if (!upright && /[a-zA-Z]/.test(ch)) {
      let j = i
      while (j < cleaned.length && /[a-zA-Z]/.test(cleaned[j])) j++
      const word = cleaned.slice(i, j)
      if (word.length === 1 && !['W', 'V', 'A', 'K', 'H', 'F', 'S', 'J', 'b', 's', 'm'].includes(word)) {
        nodes.push({ k: 'i', v: word })
      } else {
        pushText(word)
      }
      i = j
      continue
    }

    if (ch === '-' && !upright) {
      const prev = cleaned[i - 1]
      const next = cleaned[i + 1]
      if ((!prev || prev === ' ') && /\d/.test(next || '')) {
        pushText('−')
      } else {
        pushText('-')
      }
      i++
      continue
    }

    pushText(ch)
    i++
  }

  const merged = []
  for (const n of nodes) {
    const prev = merged[merged.length - 1]
    if (n.k === 't' && prev && prev.k === 't') prev.v += n.v
    else merged.push(n.k === 't' ? { k: 't', v: n.v } : n)
  }

  return merged.map((n) => {
    if (n.k !== 't') return n
    const v = n.v
      .replace(/\s+/g, ' ')
      .replace(/\s*\/\s*/g, '/')
      .replace(/(\d)(Gb|Mb|kb|Tb|GHz|MHz|kHz|Hz|fJ|pJ|nJ|μJ|mW|μW|nW|W|mV|μV|kV|V|mA|μA|nA|A|nm|μm|mm|cm|ns|ps|μs|ms|dB|TOPS|GOPS|Cycles)\b/g, '$1\u202f$2')
    return { k: 't', v }
  })
}

export function parseTitleLatex(rawTitle) {
  const repaired = repairOddDollar(String(rawTitle || ''))
  if (!repaired.includes('$') && !repaired.includes('\\')) {
    return [{ k: 't', v: repaired }]
  }
  const segments = []
  const re = /\$([^$]+)\$/g
  let last = 0
  let m
  while ((m = re.exec(repaired)) !== null) {
    if (m.index > last) {
      const plain = repaired.slice(last, m.index)
      segments.push(...(plain.includes('\\') ? parseMathExpr(plain, true) : [{ k: 't', v: plain }]))
    }
    segments.push(...parseMathExpr(m[1], false))
    last = m.index + m[0].length
  }
  if (last < repaired.length) {
    const tail = repaired.slice(last).replace(/\$/g, '')
    segments.push(...(tail.includes('\\') ? parseMathExpr(tail, true) : [{ k: 't', v: tail }]))
  }
  return segments
}

export function flattenTitleNodes(nodes) {
  return nodes
    .map((n) => {
      if (n.k === 'sub' || n.k === 'sup') return flattenTitleNodes(n.c)
      return n.v
    })
    .join('')
}

export function formatTitlePlainText(rawTitle) {
  const s = String(rawTitle || '')
  if (!s.includes('$') && !s.includes('\\')) return s
  return flattenTitleNodes(parseTitleLatex(s))
}
