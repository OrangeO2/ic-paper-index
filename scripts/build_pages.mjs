import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHydrationContext, hydrateShard } from '../src_app/src/lib/paperEngine.js'
import { paperPath } from '../src_app/src/lib/routes.js'

const site = 'https://orangeo2.github.io/ic-paper-index/'
const escape = s => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;')
const js = x => JSON.stringify(x).replaceAll('<', '\\u003c')

// Rebase the interned dictionaries when splitting the current ISSCC volume from older years.
function pack(source, id, rows) {
  const result = { id, venue: source.venue, authorsInterned: true, doiPrefixes: source.doiPrefixes }
  const maps = {}
  function remap(field, key) {
    const map = maps[field] ||= new Map()
    const pool = result[field] ||= []
    if (!map.has(key)) map.set(key, pool.push(source[field][key]) - 1)
    return map.get(key)
  }
  result.rows = rows.map(row => {
    const copy = row.slice()
    copy[8] = copy[8].map(i => remap('authorPool', i))
    copy[9] = remap('rawAffs', copy[9])
    copy[10] = remap('normAffs', copy[10])
    copy[17] = remap('publicationPool', copy[17])
    return copy
  })
  return result
}

function preview(paper, file) {
  const title = escape(paper.titlePlain)
  const source = escape(paper.venue + ' ' + paper.year + (paper.isAgenda ? ' · 会议议程' : ''))
  const authors = escape(paper.authorList.slice(0, 4).join(', ') + (paper.authorList.length > 4 ? ' et al.' : ''))
  const summary = [source, authors, paper.hasDoi ? escape(paper.doi) : ''].filter(Boolean).join(' · ')
  const target = '../../#paper=' + encodeURIComponent(paper.doi)
  return `<!doctype html><html lang="zh-CN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · ${source}</title>
<meta name="description" content="${summary}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${summary}">
<meta property="og:type" content="article">
<meta property="og:url" content="${site}${file}">
<link rel="canonical" href="${site}${file}">
<link rel="icon" type="image/svg+xml" sizes="any" href="../../data/brand/OrangeO2-Mark.svg">
<link rel="icon" type="image/svg+xml" sizes="any" media="(prefers-color-scheme: dark)" href="../../data/brand/OrangeO2-Mark-Reverse.svg">
<link rel="apple-touch-icon" href="../../data/brand/Avatar-Paper.png">
</head><body><h1>${title}</h1><p>${summary}</p><a href="${escape(target)}">打开题录</a>
<script>location.replace(${js(target)})</script></body></html>`
}

export async function buildPages(write) {
  globalThis.window = {}
  await import('../data/manifest.js')
  const manifest = window.PAPERS_MANIFEST
  const ctx = createHydrationContext(manifest)
  const paths = new Set()
  let first
  const shards = []
  for (const meta of manifest.shards) {
    await import('../' + meta.file)
    const payload = window.__PAPERS_SHARDS[meta.id]
    for (const p of hydrateShard(payload, ctx)) {
      const file = paperPath(p.doi)
      if (paths.has(file)) throw Error('Duplicate preview ' + file)
      paths.add(file)
      write(file, preview(p, file))
    }
    let volume = payload
    if (meta.id === 'isscc') {
      const latest = row => row[1] === payload.rows[0][1]
      first = pack(payload, 'isscc_recent', payload.rows.filter(latest))
      volume = pack(payload, meta.id, payload.rows.filter(r => !latest(r)))
      shards.push({ id: first.id, venue: meta.venue, priority: 0, count: first.rows.length })
    }
    // On HTTP, deliver dictionaries as data so Chrome never compiles 18 MB of metadata as JS.
    const file = meta.file.replace(/\.js$/, '.json')
    const source = JSON.stringify(volume)
    write(file, source)
    shards.push({ ...meta, file, count: volume.rows.length, bytes: Buffer.byteLength(source) })
  }
  if (paths.size !== manifest.meta.total || !first) throw Error('Incomplete index')
  const client = { ...manifest, shards, previews: true }
  let html = fs.readFileSync('index.html', 'utf8')
  for (const family of ['inter', 'jetbrains-mono', 'stix-two-text']) {
    write('fonts/' + family + '.txt', fs.readFileSync('src_app/licenses/' + family + '.txt'))
  }
  for (const asset of ['OrangeO2-Signature.svg', 'OrangeO2-Mark.svg', 'OrangeO2-Mark-Reverse.svg', 'Avatar-Paper.png', 'OrangeO2-Intro.mp4', 'OrangeO2-Intro.webp']) {
    const file = 'data/brand/' + asset
    write(file, fs.readFileSync(file))
  }
  let fonts = 0
  html = html.replace(/data:font\/woff2;base64,([\w+/=]+)/g, (_, payload) => {
    const file = 'fonts/face-' + (++fonts) + '.woff2'
    write(file, Buffer.from(payload, 'base64'))
    return './' + file
  })
  const tag = /<script src="\.\/data\/manifest\.js[^"]*"><\/script>/
  if (!tag.test(html) || !fonts) throw Error('Unexpected offline layout')
  html = html.replace(tag, () => '<script>window.PAPERS_MANIFEST=' + js(client) +
    ';window.__PAPERS_SHARDS={isscc_recent:' + js(first) + '}</script>')
  write('index.html', html)
  console.log(paths.size, 'previews,', fonts, 'fonts,', first.rows.length, 'initial records,', Buffer.byteLength(html), 'HTML bytes')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dirs = new Set()
  await buildPages((file, data) => {
    const dest = path.join('_site', file)
    const dir = path.dirname(dest)
    if (!dirs.has(dir)) {
      fs.mkdirSync(dir, { recursive: true })
      dirs.add(dir)
    }
    fs.writeFileSync(dest, data)
  })
}
