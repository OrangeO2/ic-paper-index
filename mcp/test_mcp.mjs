import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { legacyPaperRedirect, paperPath, readRoute } from '../src_app/src/lib/routes.js'
import { db, papers } from './index_loader.mjs'

// Only the external HTTP response is simulated. The client, stdio server, data and disk cache are real.
function makeOpenAlexMock() {
  let requests = 0
  return async input => {
    const url = new URL(input)
    const params = url.searchParams
    const filter = params.get('filter')
    if (url.origin + url.pathname !== 'https://api.openalex.org/works' || !filter.startsWith('doi:')) {
      throw new Error('Unexpected endpoint or filter')
    }
    const dois = filter.slice(4).split('|')
    if (Number(params.get('per_page')) !== dois.length) throw new Error('Incorrect batch size')
    if (++requests > 1) {
      if (dois.length === 50) return new Response(null, { status: 429 })
      throw new Error('offline ' + dois.join('|'))
    }
    if (dois.length !== 2) throw new Error('Expected two unique DOI values')
    return Response.json({ results: [
      { doi: 'https://doi.org/' + dois[1], cited_by_count: 0, referenced_works_count: 0 },
      {
        doi: 'https://doi.org/' + dois[0].toUpperCase(), id: 'https://openalex.org/W1',
        abstract_inverted_index: { beta: [1], alpha: [2, 0] },
        cited_by_count: 5, primary_topic: { display_name: 'Example' }, referenced_works_count: 3,
        open_access: { oa_url: 'https://example.org/item' },
      },
    ] })
  }
}

const doi = '10.1109/JSSC.2016.2517119'
const other = '10.1109/JSSC.2004.824703'
const testCachePath = process.env.IC_PAPER_INDEX_TEST_CACHE_DIR
const cache = testCachePath ? resolve(testCachePath) : await mkdtemp(join(tmpdir(), 'ic-paper-index-test-'))
if (testCachePath) await mkdir(cache, { recursive: true })
const server = fileURLToPath(new URL('./server.mjs', import.meta.url))
const preload = 'data:text/javascript,' + encodeURIComponent(`globalThis.fetch = (${makeOpenAlexMock})()`)
const mcpExecutable = process.env.IC_PAPER_INDEX_MCP_EXECUTABLE
let openAlexServer
let openAlexEndpoint
if (mcpExecutable) {
  const fetchOpenAlex = makeOpenAlexMock()
  openAlexServer = createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'https://api.openalex.org')
      const result = await fetchOpenAlex(url)
      response.writeHead(result.status, Object.fromEntries(result.headers)).end(await result.text())
    } catch (error) {
      response.writeHead(503, { 'Content-Type': 'text/plain' }).end(error.message)
    }
  })
  await new Promise(resolve => openAlexServer.listen(0, '127.0.0.1', resolve))
  openAlexEndpoint = 'http://127.0.0.1:' + openAlexServer.address().port + '/works'
}
const transport = new StdioClientTransport({
  command: mcpExecutable || process.execPath,
  args: mcpExecutable ? [] : ['--import', preload, server],
  cwd: tmpdir(), env: {
    ...process.env, IC_PAPER_INDEX_CACHE_DIR: cache,
    ...(openAlexEndpoint ? { IC_PAPER_INDEX_OPENALEX_API: openAlexEndpoint } : {}),
  },
})
const client = new Client({ name: 'ic-paper-index-test', version: '1.0.0' })
const errors = []
client.onerror = err => errors.push(err)

async function call(name, args) {
  const r = await client.callTool({ name, arguments: args })
  assert.ok(!r.isError, r.content[0].text)
  assert.deepEqual(JSON.parse(r.content[0].text), r.structuredContent)
  return r.structuredContent
}

async function invalid(name, args) {
  const r = await client.callTool({ name, arguments: args })
  assert.equal(r.isError, true)
}

async function testSearch() {
  for (const [query, expected] of [['10b SAR ADC', 132], ['ISSCC 2025 SAR ADC', 11]]) {
    const start = performance.now()
    const result = await call('search_papers', { query, limit: 2 })
    assert.equal(result.total, expected)
    assert.equal(result.papers.length, 2)
    console.error(`search_papers "${query}" = ${result.total} (${Math.round(performance.now() - start)} ms)`)
    const page = await call('search_papers', { query, limit: 1, offset: 1 })
    assert.deepEqual(page.papers, result.papers.slice(1))
  }
  const filtered = await call('search_papers', {
    venues: ['JSSC', 'ISSCC'], topics: ['ADC/DAC与数据转换'], subtags: ['SAR ADC'],
    procs: ['65nm'], year_min: 2010, year_max: 2025, record_scope: 'published',
    sort_by: 'year', sort_dir: 'asc', limit: 100,
  })
  assert.ok(filtered.papers.length > 1)
  for (const [i, p] of filtered.papers.entries()) {
    assert.ok(['JSSC', 'ISSCC'].includes(p.venue) && p.year >= 2010 && p.year <= 2025)
    assert.ok(p.topic === 'ADC/DAC与数据转换' && p.subtags.includes('SAR ADC') && p.process.includes('65nm'))
    if (i) assert.ok(p.year >= filtered.papers[i - 1].year)
  }
  const all = await call('search_papers', { include_non_tech: true, limit: 100 })
  assert.equal(all.total, db.meta.total)
  assert.equal(all.papers[0].year, db.meta.yearMax)
  const published = await call('search_papers', { record_scope: 'published', limit: 1 })
  assert.equal(published.total, db.meta.technicalTotal)
  const rf = await call('search_papers', { packs: ['rf'], include_non_tech: true })
  const rfVenues = db.venueMeta.filter(venue => venue.pack === 'rf').map(venue => venue.code)
  assert.equal(rf.total, rfVenues.reduce((sum, code) => sum + db.meta.byVenue[code].total, 0))
  assert.ok(rf.papers.every(p => rfVenues.includes(p.venue)))
  const optics = await call('search_papers', { query: 'venue:OFC', packs: ['optics_core'], include_non_tech: true, limit: 1 })
  assert.equal(optics.total, db.meta.byVenue.OFC.total)
  assert.equal(optics.papers[0].venue, 'OFC')
  assert.equal((await call('search_papers', { packs: [] })).total, 0)
  await invalid('search_papers', { packs: ['unknown'] })
  await invalid('search_papers', { limit: 101 })
  await invalid('search_papers', { year_min: 2020, year_max: 2015 })
  console.error(`search_papers filters, packs, sorting, pagination and limits OK (${all.total} records)`)
}

async function testPapers() {
  const p = await call('get_paper', { id: doi })
  assert.equal(p.authors[0], 'Lin Cheng')
  assert.equal(p.year, 2016)
  assert.equal(p.venue, 'JSSC')
  assert.match(p.title, /Adaptive On\/Off Delay-Compensated Active Rectifiers/)
  assert.match(p.ieeeCitation, /Lin Cheng.*2016/)
  assert.match(p.bibtex, /^@article\{cheng2016/)
  assert.equal(p.arnumber, '7403843')
  assert.equal(readRoute(new URL(p.publicLink).hash).paper, doi)
  for (const id of [doi.toLowerCase(), 7403843, p.ieeeUrl, p.doiUrl, p.publicLink,
    'https://ieeexplore.ieee.org/abstract/document/7403843?ref=test']) {
    assert.equal((await call('get_paper', { id })).doi, doi)
  }
  const optica = await call('get_paper', { id: '10.1364/OPTICA.573815' })
  assert.equal(optica.venue, 'Optica')
  assert.equal(optica.arnumber, '')
  assert.equal(optica.ieeeUrl, '')
  assert.equal(optica.doiUrl, 'https://doi.org/' + optica.doi)
  assert.doesNotMatch(optica.bibtex, /ieeexplore\.ieee\.org/)
  await invalid('get_paper', { id: 'unknown' })
  const hyphenated = papers.find(p => p.hasDoi && /a-sscc/i.test(p.doi))
  assert.ok(hyphenated)
  const path = paperPath(hyphenated.doi)
  const site = 'https://orangeo2.github.io'
  const historical = '/ic-paper-index/' + path
  for (const id of [path, site + historical, site + legacyPaperRedirect(historical)]) {
    assert.equal((await call('get_paper', { id })).doi, hyphenated.doi)
  }
  const flattened = doi.toLowerCase().replace('/', '-')
  assert.equal((await call('get_paper', { id: flattened })).doi, doi)
  console.error('get_paper Lin Cheng, JSSC 2016, 7403843, URLs, legacy paths, IEEE and BibTeX OK')
  const related = await call('related_papers', { id: doi })
  assert.equal(related.papers[0].doi, '10.1109/TCSI.2019.2928815')
  assert.ok(related.papers.every(m => m.doi !== doi && m.shared.length >= 2 && m.overlap.length >= 2))
  console.error(`related_papers ${related.papers.length} matches, shared authors and title terms OK`)
}

async function testTrends() {
  const a = await call('analyze_trends', { query: '10b SAR ADC' })
  assert.equal(a.total, 132)
  assert.equal(a.totalByYear.reduce((x, y) => x + y), a.total)
  assert.equal(Object.keys(a.byVenue).length, db.venueMeta.length)
  const rf = await call('analyze_trends', { packs: ['rf'] })
  const rfVenues = db.venueMeta.filter(venue => venue.pack === 'rf').map(venue => venue.code)
  assert.equal(rf.total, rfVenues.reduce((sum, code) => sum + db.meta.byVenue[code].technical, 0))
  const optics = await call('analyze_trends', { packs: ['optics_core'] })
  const opticsVenues = db.venueMeta.filter(venue => venue.pack === 'optics_core').map(venue => venue.code)
  assert.equal(optics.total, opticsVenues.reduce((sum, code) => sum + db.meta.byVenue[code].technical, 0))
  for (const group of [a.topics, a.topNormAffs, a.topSubtags, a.topProcs, a.topAuthors]) {
    assert.ok(group[0].total > 0 && group[0].name)
  }
  const agenda = await call('analyze_trends', { record_scope: 'agenda' })
  assert.equal(agenda.total, 0)
  assert.equal(agenda.excludedAgenda, 154)
  console.error('analyze_trends 132 publications, 7 dimensions OK, 154 agenda entries excluded')
}

async function testExport() {
  for (const format of ['markdown', 'bibtex', 'csv', 'json']) {
    const out = await call('export_reading_list', { ids: [doi, other, 7403843], format })
    assert.equal(out.count, 2)
    const route = readRoute(new URL(out.publicLink).hash)
    assert.deepEqual(route.filters.papers, [doi, other])
    assert.ok(out.content.includes(doi) && out.content.includes(other))
    if (format === 'markdown') assert.match(out.content, /^1\. Lin Cheng/)
    if (format === 'bibtex') assert.equal(out.content.match(/@article\{/g).length, 2)
    if (format === 'csv') assert.match(out.content, /DOI/)
    if (format === 'json') assert.deepEqual(JSON.parse(out.content).papers.map(p => p.doi), [doi, other])
  }
  const nonTech = await call('export_reading_list', { ids: ['10.1109/CICC.2018.8357095'] })
  assert.equal(readRoute(new URL(nonTech.publicLink).hash).filters.hideNonTech, false)
  console.error('export_reading_list markdown, bibtex, csv, json and publicLink OK')
}

async function testEnrichment() {
  const enrich = async dois => (await call('enrich_openalex', { dois })).results
  const key = doi.toLowerCase()
  const items = await enrich([doi, other, key])
  assert.equal(items.length, 2)
  assert.equal(items[0].source, 'openalex')
  assert.equal(items[0].abstract, 'alpha beta alpha')
  assert.equal(items[0].cited_by_count, 5)
  assert.equal(items[0].primary_topic.display_name, 'Example')
  assert.equal(items[0].referenced_works_count, 3)
  assert.equal(items[0].oa_url, 'https://example.org/item')
  assert.equal(items[1].cited_by_count, 0)
  assert.equal(items[1].abstract, null)
  assert.equal((await readdir(cache)).filter(name => name.endsWith('.json')).length, 2)

  const file = join(cache, encodeURIComponent(key) + '.json')
  const record = JSON.parse(await readFile(file, 'utf8'))
  async function age(days) {
    record.fetchedAt = new Date(Date.now() - days * 86400000).toISOString()
    await writeFile(file, JSON.stringify(record))
  }
  await age(29)
  assert.equal((await enrich(['https://doi.org/' + key]))[0].source, 'cache')
  await age(31)
  const miss = '10.1109/missing'
  const offline = await enrich([doi, other, miss])
  assert.deepEqual(offline.map(i => i.source), ['stale-cache', 'cache', 'error'])
  assert.equal(offline[0].abstract, items[0].abstract)
  assert.ok(offline[2].error.includes('offline ' + key + '|' + miss))
  const batch = Array.from({ length: 50 }, (_, i) => '10.1109/example.' + i)
  assert.ok((await enrich(batch)).every(item => item.error.includes('HTTP 429')))
  await invalid('enrich_openalex', { dois: [...batch, doi] })
  await invalid('enrich_openalex', { dois: ['not-a-doi'] })
  console.error('enrich_openalex simulated HTTP, 50-DOI limit, abstract, 30-day TTL, offline fallback and HTTP 429 OK')
}

try {
  const start = performance.now()
  await client.connect(transport)
  const { tools } = await client.listTools()
  assert.equal(tools.length, 6)
  console.error(`MCP stdio connected, ${tools.length} tools (${Math.round(performance.now() - start)} ms)`)
  await testSearch()
  await testPapers()
  await testTrends()
  await testExport()
  await testEnrichment()
  assert.deepEqual(errors, [])
  console.error('All 6 MCP tools passed.')
} finally {
  await client.close()
  if (openAlexServer) await new Promise(resolve => openAlexServer.close(resolve))
  if (!testCachePath) await rm(cache, { recursive: true, force: true })
}
