// Run with node scripts/check_index.mjs, using only the public release files.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { availablePacks, legacyPaperRedirect, paperLookupPath, paperPath, preferredShards,
  readRoute, routeHash, selectRoutePacks } from '../src_app/src/lib/routes.js'
import { relatedPapers } from '../src_app/src/lib/related.js'
import { SearchEngine } from '../src_app/src/lib/searchEngine.js'
import { parseQuery, parseUserBackup, exportUserBackup, computeZeroResultRecoveries, expandPaper, toCSV } from '../src_app/src/lib/paperEngine.js'
import { createHydrationContext, hydrateShard, createDefaultFilters, runQueryAndFacets,
  createEmptyUserStore, computeAnalytics, compareYearDesc, shardMatches, sortPapers,
  toJSON, toIEEECitation, paperToBibTeX } from '../src_app/src/lib/paperEngine.js'

globalThis.window = {}
await import('../data/manifest.js')
const manifest = window.PAPERS_MANIFEST
const ctx = createHydrationContext(manifest)
const display = createHydrationContext(manifest)
const papers = []
const engine = new SearchEngine()
engine.init(manifest)
assert.equal(manifest.schemaVersion, '3.0')
const packIds = new Set(manifest.packs.map(pack => pack.id))
assert.equal(packIds.size, manifest.packs.length)
const venuePacks = new Map(manifest.venueMeta.map(venue => [venue.code, venue.pack]))
const yearsByVenue = new Map()
for (const meta of manifest.shards) {
  await import('../' + meta.file)
  const shard = window.__PAPERS_SHARDS[meta.id]
  assert.ok(shardMatches(meta, shard))
  assert.ok(!shardMatches(meta, { ...shard, id: meta.id + '_old' }))
  assert.equal(meta.pack, venuePacks.get(meta.venue))
  assert.ok(packIds.has(meta.pack))
  assert.ok(meta.bytes <= 4.2 * 1024 * 1024)
  const indexed = hydrateShard(shard, ctx)
  const refs = hydrateShard(shard, display, true)
  for (const i of [0, Math.floor(indexed.length / 2), indexed.length - 1]) {
    assert.deepEqual(expandPaper(refs[i]), indexed[i])
  }
  const years = [...new Set(indexed.map(paper => paper.year))]
  assert.deepEqual(meta.yearRange, [Math.min(...years), Math.max(...years)])
  const seen = yearsByVenue.get(meta.venue) || new Set()
  for (const year of years) {
    assert.ok(!seen.has(year), `${meta.venue} ${year} spans shards`)
    seen.add(year)
  }
  yearsByVenue.set(meta.venue, seen)
  engine.addShard(meta.id, shard)
  papers.push(...indexed)
}
papers.sort(compareYearDesc)
const db = { ...manifest, normAffs: ctx.normAffs }
const saved = createEmptyUserStore()
const find = (query, hideNonTech=true, recordScope='all') => runQueryAndFacets(papers, {
  ...createDefaultFilters(), query, hideNonTech, recordScope,
}, db, saved).rows
const tech = papers.filter(p => ['正式论文', '论文', '综述或简报', '主旨报告', 'Tutorial / Short Course'].includes(p.doc_type))
const doiSet = rows => new Set(rows.map(p => p.doi.toLowerCase()))
assert.equal(papers.length, db.meta.total)
assert.equal(doiSet(papers).size, papers.length)
const ids = papers.map(p => p.arnumber).filter(Boolean)
assert.equal(new Set(ids).size, ids.length)
assert.equal(tech.length, db.meta.technicalTotal)
assert.equal(db.venues.length, manifest.venueMeta.length)
assert.deepEqual(db.venues, manifest.venueMeta.map(venue => venue.code))
const legacyVenues = ['ISSCC', 'CICC', 'VLSI', 'VLSI-C', 'VLSI-T', 'RFIC', 'ESSERC', 'A-SSCC', 'JSSC',
  'OJ-SSCS', 'TCAS-I', 'TCAS-II', 'TMTT', 'MWCL', 'JMW']
assert.deepEqual(db.venues.slice(0, 15), legacyVenues)
assert.equal(papers.filter(p => legacyVenues.includes(p.venue)).length, 73084)
const rowsByPack = Object.fromEntries(manifest.packs.map(pack => [pack.id,
  manifest.shards.filter(shard => shard.pack === pack.id).reduce((sum, shard) => sum + shard.count, 0)]))
assert.deepEqual(rowsByPack, { ic: 48278, rf: 24806, optics_core: 96599, optics_broad: 175181 })
assert.equal(Object.keys(manifest.meta.byVenue).length, 34)
const agenda = papers.filter(p => p.section === 'agenda')
const visible = [...tech, ...agenda]
assert.deepEqual(doiSet(find('')), doiSet(visible))
assert.deepEqual(doiSet(find('', true, 'published')), doiSet(tech))
assert.deepEqual(doiSet(find('', true, 'agenda')), doiSet(agenda))
assert.equal(agenda.length, db.meta.agendaTotal)
assert.equal(find('venue:A-SSCC year:2026').length, 149)
assert.equal(find('venue:A-SSCC year:2026', true, 'published').length, 0)
assert.equal(find('year:2006 venue:VLSI-C', true, 'agenda').length, 2)
assert.equal(find('year:2009 venue:VLSI-T', true, 'agenda').length, 1)
assert.equal(find('year:2017 venue:CICC', true, 'agenda').length, 2)
assert.equal(tech.filter(p => p.candidateAff).length, 9)
assert.equal(tech.filter(p => p.candidateAff && p.norm_aff !== '未获取').length, 0)
assert.equal(computeAnalytics(agenda, db).total, 0)
assert.equal(computeAnalytics(papers, db).total, db.meta.publicationTotal)
assert.equal(computeAnalytics(visible, db).total, db.meta.technicalTotal)
for (const p of agenda) {
  assert.ok(p.agendaSlot && p.authorList.length && p.aff && !p.hasDoi && !p.arnumber && !p.pages)
  assert.match(paperToBibTeX(p), /^@misc\{/)
  assert.match(toIEEECitation(p), /conference program/)
}
assert.equal(find('', false).length, papers.length)
for (const venue of db.venues) {
  const matches = tech.filter(p => p.venue === venue)
  assert.equal(matches.length, db.meta.byVenue[venue].technical)
  assert.deepEqual(doiSet(find('venue:' + venue)), doiSet(visible.filter(p => p.venue === venue)), venue)
  assert.deepEqual(doiSet(find('v:' + venue, false)), doiSet(papers.filter(p => p.venue === venue)), venue)
}
for (const [q, predicate] of [
  ['venue:vlsi-all', p => ['VLSI', 'VLSI-C', 'VLSI-T'].includes(p.venue)],
  ['venue:esscirc', p => p.venue === 'ESSERC' && p.year <= 2023],
  ['venue:mgwl', p => p.venue === 'MWCL' && p.year === 2000],
  ['venue:mwtl', p => p.venue === 'MWCL' && p.year >= 2023],
  ['proc:GAA', p => p.process.includes('GAA')],
  ['proc:GaAs', p => p.process.includes('GaAs')],
  ['tag:WPT', p => p.subtags.includes('WPT / 无线供电')],
]) assert.deepEqual(doiSet(find(q)), doiSet(visible.filter(predicate)), q)
const cleoSeries = new Set(['CLEO', 'CLEO-EU', 'CLEO-PR'])
assert.deepEqual(doiSet(find('venue:cleo-all')), doiSet(visible.filter(p => cleoSeries.has(p.venue))))
assert.deepEqual(doiSet(find('venue:gfp')), doiSet(visible.filter(p => p.venue === 'SiPhotonics' && p.year >= 2004 && p.year <= 2023)))
assert.equal(find('venue:gfp').every(p => p.year >= 2004 && p.year <= 2023), true)
assert.deepEqual(doiSet(find('venue:cleo-europe')), doiSet(visible.filter(p => p.venue === 'CLEO-EU')))
assert.deepEqual(doiSet(find('venue:nature-photonics')), doiSet(visible.filter(p => p.venue === 'NatPhoton')))
assert.ok(parseQuery('0.5 pJ/bit').positiveAtoms.every(atom => atom.kind !== 'venue'))
assert.ok(parseQuery('O/E').positiveAtoms.every(atom => atom.kind !== 'venue'))
assert.deepEqual(doiSet(find('venue:PJ')), doiSet(visible.filter(p => p.venue === 'PJ')))
for (const query of ['硅光', 'CPO', '铌酸锂', '400G', '光频梳']) {
  assert.ok(find(query).length, `optical translation ${query}`)
}
const opticalTags = ['CPO / 共封装光学', '硅光 / SiPh', 'TFLN / 铌酸锂', '相干光通信',
  'IM/DD / PAM4 光链路', '微环调制器 / MRM', '马赫曾德尔 / MZM', '激光器 / DFB / VCSEL',
  '光电探测器 / PD / APD', '光频梳 / Microcomb', '光计算 / 光神经网络',
  '光纤放大器 / EDFA / SOA', '光纤传感 / 光栅', '量子光子 / 单光子']
for (const tag of opticalTags) assert.ok(papers.some(p => p.subtags.includes(tag)), `optical subtag ${tag}`)
const opticalCodes = new Set(manifest.venueMeta.filter(meta => meta.pack.startsWith('optics_')).map(meta => meta.code))
const optical800nm = papers.filter(p => opticalCodes.has(p.venue) && /\b800\s*-?\s*nm\b/i.test(p.titlePlain))
assert.ok(optical800nm.length > 0)
assert.ok(optical800nm.every(p => !p.process.includes('800nm')))
for (const venue of ['Optica', 'PRJ', 'NatPhoton', 'OE', 'OL', 'ECOC', 'OFC', 'CLEO', 'CLEO-EU', 'CLEO-PR']) {
  const paper = papers.find(p => p.venue === venue && !p.arnumber && p.hasDoi)
  if (!paper) continue
  assert.equal(paper.ieeeUrl, '')
  assert.match(paper.doiUrl, /^https:\/\/doi\.org\//)
  assert.doesNotMatch(paperToBibTeX(paper), /ieeexplore\.ieee\.org/)
  assert.doesNotMatch(toIEEECitation(paper), /ieeexplore\.ieee\.org/)
  assert.ok(toIEEECitation(paper).includes(paper.doi))
}
for (const venue of manifest.venueMeta.filter(meta => opticalCodes.has(meta.code))) {
  assert.ok(manifest.shards.some(shard => shard.venue === venue.code && shard.pack === venue.pack))
  assert.ok(manifest.venueMeta.find(meta => meta.code === venue.code).doiPrefixes.length)
  assert.ok((await import('../src_app/src/lib/searchRules.json', { with: { type: 'json' } })).default.citationVenues[venue.code])
}
function single(q) {
  const rows = find(q)
  assert.equal(rows.length, 1, q)
  return rows[0]
}
// Search the way readers do. Compare the actual paper IDs, not just counts.
for (const [base, ...queries] of [
  ['year:2025 SAR ADC', '2025 SAR ADC', '2025年 SAR-ADC'],
  ['venue:JSSC year:2024 LDO', 'JSSC 2024 LDO'],
  ['venue:ISSCC year:2025 SAR ADC', 'ISSCC 2025 SAR-ADC'],
  ['10-bit SAR ADC', '10b SAR ADC', '10-b SAR ADC', '10bit SAR-ADC', '10 bit SAR ADC'],
  ['1 GHz', '1000 MHz', '1.0GHz'],
  ['1 GS/s', '1000MSps', '1.00 GS/s'],
  ['tag:WPT', '无线充电', '无线供电', '无线电能传输'],
  ['aff:"Shanghai Jiao Tong University"', '上海交通大学', '上海交大', 'aff:SJTU'],
]) {
  const expected = doiSet(find(base))
  assert.ok(expected.size, base)
  for (const q of queries) assert.deepEqual(doiSet(find(q)), expected, q)
}
// Choosing a special collection replaces the document-type selection.
const docView = runQueryAndFacets(papers, { ...createDefaultFilters(), docTypes: ['论文'] }, db, saved)
for (const [key, count] of [['tutorialOnly', 'tutorialCount'], ['eaOnly', 'eaCount']]) {
  const chosen = runQueryAndFacets(papers, { ...createDefaultFilters(), [key]: true }, db, saved)
  assert.equal(docView.facets[count], chosen.rows.length)
}
assert.ok(find('2025 SAR ADC').every(p => p.year === 2025))
assert.ok(find('锁相环').length > 1000)
assert.ok(find('13.56 MHz tag:WPT tag:rectifier').some(p => p.doi === '10.1109/ASSCC.2016.7844172'))
assert.ok(find('无线供电').every(p => !/wireless power[- ]amplifier/i.test(p.titlePlain)))
assert.ok(find('10bit SAR ADC').every(p => /(?:^|[^\d.])10[-\s]*b(?:its?)?\b/i.test(p.titlePlain)))
assert.deepEqual(doiSet(find('(ISSCC OR JSSC) 2025 SAR ADC')), doiSet(find('(v:ISSCC OR v:JSSC) y:2025 SAR ADC')))
assert.equal(parseQuery('"2025"').ast.atom.kind, 'text')
assert.equal(parseQuery('2025', false, 'title').ast.atom.kind, 'text')
assert.equal(parseQuery('2025', true).isRegex, true)
for (const q of ['https://doi.org/10.1109/JSSC.2004.824703', 'https://dx.doi.org/10.1109%2FJSSC.2004.824703',
  'https://ieeexplore.ieee.org/document/1278574', 'https://ieeexplore.ieee.org/abstract/document/1278574?ref=test']) {
  assert.equal(single(q).doi, '10.1109/JSSC.2004.824703')
}
const query = '2025 ISSCC 10bit SAR ADC'
const relax = computeZeroResultRecoveries(papers, { ...createDefaultFilters(), query }, saved, parseQuery(query))
assert.ok(relax.some(r => r.patch.query === '2025 ISSCC SAR ADC' && r.count === find('2025 ISSCC SAR ADC').length))
const pair = find('au:"Tianqi Lu" "Coil-Reused" rectifier')
assert.equal(pair.length, 2)
assert.equal(relatedPapers(pair[0], papers)[0].paper, pair[1])
const keys = pair.map(p => p.doi)
const filters = { ...createDefaultFilters(), query: '2025 SAR ADC', sortBy: 'title', sortDir: 'asc',
  venues: ['ISSCC', 'JSSC'], subtags: ['SAR ADC'], yearRange: [2024, 2026] }
assert.deepEqual(readRoute(routeHash(filters, keys[0])), { filters, paper: keys[0] })
const list = readRoute(routeHash({ ...createDefaultFilters(), papers: keys.map(k => k.toLowerCase()) })).filters
assert.deepEqual(doiSet(runQueryAndFacets(papers, list, db, saved).rows), doiSet(pair))
const library = { ...createEmptyUserStore(), notes: { [keys[0]]: 'onlyInLocalNotes' },
  folders: { [keys[0]]: 'group' }, metrics: { [keys[0]]: { field: 'example' } },
  searches: [{ name: 'search', hash: routeHash(filters) }] }
const personal = { ...createDefaultFilters(), tab: 'saved', folder: 'group', query: 'onlyInLocalNotes' }
assert.equal(routeHash(personal), '#tab=saved')
assert.deepEqual(runQueryAndFacets(papers, personal, db, library).rows, [pair[0]])
assert.equal(find(personal.query).length, 0)
for (const format of [toCSV, toJSON]) {
  assert.ok(!format(pair).includes('onlyInLocalNotes'))
  assert.ok(!format(pair, library).includes('onlyInLocalNotes'))
  assert.ok(format(pair, { personal: library }).includes('onlyInLocalNotes'))
}
assert.ok(!toCSV(pair).includes('个人笔记'))
const restored = parseUserBackup(exportUserBackup(library))
for (const key of ['notes', 'folders', 'metrics', 'searches']) assert.deepEqual(restored[key], library[key])
assert.deepEqual(parseUserBackup('{"notes":{"old":"note"}}').notes, {old: 'note'})

assert.match(single('doi:10.1109/JSSC.2004.824703').title, /Bluetooth RF Transceiver/)
assert.match(single('doi:10.1109/ISSCC.2002.993107').title, /\b5 GHz/)
const old = single('doi:10.1109/TMTT.2010.2077891')
assert.deepEqual([old.year, old.volume, old.issue, old.pages, !!old.is_ea], [2010,'58','11','2751-2763',false])
assert.equal(single('doi:10.1109/LMWC.2003.814098').pages, '287-289')
assert.equal(single('doi:10.1109/ISSCC19946.2018.11005864').year, 2019)
assert.equal(single('doi:10.1109/CICC.2014.6946073').authors, 'Aaron Buchwald')
assert.equal(single('doi:10.1109/CICC.2014.6946076').authors, 'David Wang')
assert.equal(tech.filter(p => !p.authors).length, 0)
assert.equal(find('doi:10.1109/CICC.2018.8357095').length, 0)
assert.equal(find('doi:10.1109/CICC.2018.8357095', false).length, 1)
assert.equal(find('doi:openalex:', false).length, 2)
assert.equal(single('title:"Design Methods and Tools for 3D Integration"').pages, '182-183')
for (const p of papers.filter(p => !p.doi.startsWith('10.'))) {
  const item = JSON.parse(toJSON([p], saved)).papers[0]
  assert.equal(item.doi, null)
  assert.equal(item.recordId, p.doi)
  assert.match(item.doiUrl, /^https:\/\/(ieeexplore\.ieee\.org|graphsearch\.epfl\.ch|openalex\.org|www\.a-sscc2026\.org|archive\.vlsisymposium\.org|ieee-cicc\.org)\//)
  assert.doesNotMatch(paperToBibTeX(p), /\n\s*doi\s*=/i)
  assert.ok(toIEEECitation(p).includes(item.doiUrl))
}

// Model two frozen windows and an optional venue without changing the release corpus.
const volumes = [2026, 2010].map(year => {
  const tmtt = manifest.shards.find(meta => meta.venue === 'TMTT' && meta.yearRange[0] <= year && meta.yearRange[1] >= year)
  const payload = window.__PAPERS_SHARDS[tmtt.id]
  const id = 'tmtt_' + year + '_' + year
  const rows = payload.rows.filter(row => row[1] + manifest.meta.yearBase === year).slice(0, 3)
  return { meta: { ...tmtt, id, count: rows.length, yearRange: [year, year] }, shard: { ...payload, id, rows } }
})
const optic = { code: 'OPTX', aliases: ['optx'], group: 'journal', pack: 'optics_core', doiPrefixes: ['10.9999/optx.'] }
const opticDoi = '10.9999/OPTX.2026.A-SSCC/test'
const payload = volumes[0].shard
const opticRow = [...volumes[0].shard.rows[0]]
opticRow[0] = manifest.venues.length
opticRow[14] = 0
opticRow[15] = '2026.A-SSCC/test'
opticRow[16] = ''
volumes.push({
  meta: { id: 'optx', venue: 'OPTX', pack: optic.pack, count: 1, yearRange: [2026, 2026] },
  shard: { ...payload, id: 'optx', venue: 'OPTX', doiPrefixes: ['10.9999/OPTX.'], rows: [opticRow] },
})
const fixture = { ...manifest, venues: [...manifest.venues, optic.code], venueMeta: [...manifest.venueMeta, optic],
  shards: volumes.map(v => v.meta), meta: { ...manifest.meta, total: volumes.reduce((sum, v) => sum + v.meta.count, 0) } }
const incremental = new SearchEngine()
incremental.init(fixture)
for (const { meta, shard } of volumes.slice().reverse()) incremental.addShard(meta.id, shard)
incremental.addShard(volumes[0].meta.id, volumes[0].shard)
assert.equal(incremental.getRows().length, fixture.meta.total)
assert.deepEqual(incremental.getRows(['rf']).map(p => p.year), [2026, 2026, 2026, 2010, 2010, 2010])
assert.deepEqual(availablePacks(fixture).map(pack => pack.id), ['rf', 'optics_core'])
assert.equal(incremental.getRows(['optics_core'])[0].ieeeUrl, '')
assert.equal(incremental.getRows(['optics_core'])[0].doiUrl, 'https://doi.org/' + opticDoi)
const historical = '/ic-paper-index/' + paperPath(opticDoi)
const redirected = legacyPaperRedirect(historical)
assert.equal(legacyPaperRedirect('/ic-paper-index/unknown'), null)
assert.equal(redirected.split('#')[0], '/ic-paper-index/')
const restoredRoute = readRoute('#' + redirected.split('#')[1])
assert.equal(restoredRoute.paper, '10.9999/optx.2026.a-sscc-test')
assert.equal(paperLookupPath(restoredRoute.paper), paperPath(opticDoi))
for (const [hash, wanted] of [
  ['#packs=optics_core', ['optics_core']],
  ['#packs=rf&venues=OPTX', ['rf', 'optics_core']],
  ['#packs=rf&q=venue:OPTX', ['rf', 'optics_core']],
  ['#packs=&q=v:%22OPTX%22', ['optics_core']],
  ['#packs=rf&paper=' + encodeURIComponent(opticDoi), ['rf', 'optics_core']],
  [new URL(redirected, 'https://example.test/').hash, ['rf', 'optics_core']],
]) assert.deepEqual(selectRoutePacks(readRoute(hash), fixture, ['rf']), wanted, hash)
assert.deepEqual(readRoute(routeHash(filters, null, ['rf', 'optics_core'])).packs, ['rf', 'optics_core'])
const priorities = preferredShards(readRoute('#q=venue:TMTT+year:2010'), fixture)
assert.ok(priorities.get(volumes[1].meta.id) > priorities.get(volumes[0].meta.id))
console.log('Verified incremental multi-year shards, pack routing and historical paper links.')

const parityPath = new URL('./parity_cases.json', import.meta.url)
const parityDefaults = { packs: ['ic', 'rf'], sort: 'relevance:desc' }
const paritySorts = ['relevance:desc', ...['year', 'venue', 'title', 'authors', 'aff', 'topic', 'pages']
  .flatMap(key => [`${key}:asc`, `${key}:desc`])]
const parityInputs = [
  { query: '(ISSCC OR JSSC) 2025 SAR ADC NOT time-interleaved' },
  { query: 'title:"active rectifier" OR (tag:WPT AND title:rectif*)' },
  { query: 'title:"Coil-Reused" au:"Tianqi Lu"' },
  { query: '无线供电' }, { query: 'tag:WPT' },
  { query: '有源整流器' }, { query: 'active rectifier' },
  { query: 'aff:SJTU' }, { query: '上海交通大学' },
  { query: '锁相环' }, { query: 'title:"PA"' },
  { query: '1 GHz' }, { query: '1000 MHz' },
  { query: '1 GS/s' }, { query: '1000 MSps' },
  { query: '10-bit SAR ADC' }, { query: '10b SAR ADC' },
  { query: 'venue:ESSCIRC proc:65nm year:>=2018' },
  { query: 'doi:10.1109/JSSC.2004.824703' },
  { query: '\\b(?:SAR|pipeline)\\s+ADC\\b', isRegex: true, scope: 'title', sort: 'year:desc' },
  { query: 'amplifier NOT title:CMOS', packs: ['rf'], venues: ['TMTT'], yearRange: [2020, 2026], sort: 'title:asc' },
  { query: '', packs: ['ic'], venues: ['ISSCC', 'JSSC'], subtags: ['SAR ADC'], sort: 'year:asc' },
  { query: 'rectifier', scope: 'title', sort: 'year:desc' },
  { query: 'CPO', packs: ['optics_core'] },
  { query: 'venue:gfp', packs: ['optics_core'], sort: 'year:desc' },
  { query: 'title:"800 nm"', packs: ['optics_core'], sort: 'year:asc' },
  { query: 'title:"frequency comb"', packs: ['optics_core'] },
  { query: 'venue:cleo-all year:2026 title:laser', packs: ['optics_broad'], sort: 'title:asc' },
]
const relatedInputs = ['10.1109/JSSC.2016.2517119', keys[0]]
const rowsForPacks = (rows, packs) => rows.filter(row => packs.includes(venuePacks.get(row.venue)))
const countMap = (keys, counts) => Object.fromEntries(keys.map((key, index) => [key, counts[index]]).filter(([, n]) => n))
const nonzero = counts => Object.fromEntries(Object.entries(counts).filter(([, n]) => n))
const suite = {
  version: 2,
  defaults: parityDefaults,
  search: parityInputs.map(input => {
    const { packs: activePacks, sort, ...patch } = { ...parityDefaults, ...input }
    const [sortBy, sortDir] = sort.split(':')
    const filters = { ...createDefaultFilters(), ...patch }
    const exact = runQueryAndFacets(rowsForPacks(papers, activePacks), filters, db, saved)
    const sorted = sortPapers(exact.rows, sortBy, sortDir, exact.parsedQuery, filters.scope)
    const optimized = engine.query({ filters, sortBy, sortDir, library: saved, activePacks })
    assert.deepEqual(Array.from(optimized.ids), sorted.map(p => p.id), input.query)
    assert.deepEqual(optimized.facets, exact.facets, input.query)
    const positions = new Map(sorted.map((paper, position) => [paper.id, position]))
    const orders = Object.fromEntries(paritySorts.filter(mode => mode !== sort).map(mode => {
      const [by, dir] = mode.split(':')
      const ordered = sortPapers(exact.rows, by, dir, exact.parsedQuery, filters.scope)
      return [mode, ordered.map(paper => positions.get(paper.id))]
    }))
    const f = exact.facets
    return { input, expected: {
      total: sorted.length,
      orderedIds: sorted.map(p => p.doi),
      orders,
      facets: {
        venues: nonzero(f.venueCounts), matchedVenues: nonzero(f.matchedVenueCounts),
        topics: countMap(db.topics, f.topicCounts), docTypes: countMap(db.docTypes, f.docTypeCounts),
        subtags: countMap(db.subtags, f.subtagCounts), procs: countMap(db.procs, f.procCounts),
        affiliations: countMap(db.normAffs, f.normAffCounts), volTypes: nonzero(f.volTypeCounts),
        venueYears: Object.fromEntries(db.venues.map(venue => [venue,
          Object.fromEntries(f.brushByVenueYear[venue].map((count, index) => [db.meta.yearBase + index, count])
            .filter(([, count]) => count))]).filter(([, years]) => Object.keys(years).length)),
        nonTech: f.nonTechCount, tutorial: f.tutorialCount, earlyAccess: f.eaCount, agenda: f.agendaCount,
      },
    } }
  }),
  related: relatedInputs.map(paper => {
    const exact = relatedPapers(papers.find(p => p.doi === paper), rowsForPacks(papers, parityDefaults.packs))
    const optimized = engine.related(paper, parityDefaults.packs)
    const orderedIds = exact.map(match => match.paper.doi)
    assert.deepEqual(optimized.map(match => match.paper.doi), orderedIds)
    return { input: { paper }, expected: { total: exact.length, orderedIds } }
  }),
}
if (process.argv.includes('--export-parity')) {
  writeFileSync(parityPath, JSON.stringify(suite, null, 2) + '\n')
  console.log(`Exported ${suite.search.length} search cases and ${suite.related.length} related-paper cases to scripts/parity_cases.json.`)
} else {
  assert.deepEqual(suite, JSON.parse(readFileSync(parityPath, 'utf8')))
  console.log(`Verified ${suite.search.length} search cases and ${suite.related.length} related-paper cases against scripts/parity_cases.json.`)
}
console.log('Verified', db.venues.length, 'venues,', papers.length, 'records,', visible.length, 'default results,', tech.length, 'in publication statistics.')
