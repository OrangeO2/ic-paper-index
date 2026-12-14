import { compareYearDesc, createDefaultFilters, createHydrationContext, hydrateShard, shardMatches } from '../src_app/src/lib/paperEngine.js'
import { paperIdentifier } from '../src_app/src/lib/icTerms.js'
import { paperLookupPath, paperPath, publicLink, readRoute } from '../src_app/src/lib/routes.js'

// The release scripts populate window. The file: location selects the site's offline share links.
globalThis.window = {}
globalThis.location = new URL('../index.html', import.meta.url)
await import('../data/manifest.js')

const manifest = window.PAPERS_MANIFEST
const context = createHydrationContext(manifest)
export const db = { ...manifest, normAffs: context.normAffs }
const byDoi = new Map()
const byArnumber = new Map()
const byPath = new Map()

export const papers = []
for (const meta of db.shards) {
  await import('../' + meta.file)
  const shard = window.__PAPERS_SHARDS[meta.id]
  if (!shardMatches(meta, shard)) {
    throw new Error(`分片与清单不符：${meta.file}`)
  }
  for (const p of hydrateShard(shard, context)) {
    papers.push(p)
    byDoi.set(p._doi, p)
    if (p.arnumber) byArnumber.set(String(p.arnumber), p)
    byPath.set(paperPath(p.doi), p)
  }
  delete window.__PAPERS_SHARDS[meta.id]
}
// sortPapers preserves the input order for year:desc, including ties across shards.
papers.sort(compareYearDesc)
if (papers.length !== manifest.meta.total || byDoi.size !== papers.length) {
  throw new Error('题录总数或唯一标识数与清单不符')
}

const site = new URL(publicLink(createDefaultFilters()))

export function getPaper(id) {
  const raw = String(id).trim()
  let key = paperIdentifier(raw) || raw
  if (raw.startsWith(site.href)) {
    const url = new URL(raw)
    const path = url.pathname.slice(site.pathname.length)
    if (byPath.has(path)) return byPath.get(path)
    key = readRoute(url.hash).paper || raw
  }
  const paper = byDoi.get(key.toLowerCase()) || byArnumber.get(key) || byPath.get(paperLookupPath(key))
  if (!paper) throw new Error(`本地索引中没有这条题录：${raw}`)
  return paper
}
