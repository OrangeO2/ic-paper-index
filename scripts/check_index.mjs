// Run with node scripts/check_index.mjs, using only the public release files.
import assert from 'node:assert/strict'
import { readRoute, routeHash } from '../src_app/src/lib/routes.js'
import { relatedPapers } from '../src_app/src/lib/related.js'
import { parseQuery, parseUserBackup, exportUserBackup, computeZeroResultRecoveries, expandPaper, toCSV } from '../src_app/src/lib/paperEngine.js'
import { createHydrationContext, hydrateShard, createDefaultFilters, runQueryAndFacets,
  createEmptyUserStore, computeAnalytics, toJSON, toIEEECitation, paperToBibTeX } from '../src_app/src/lib/paperEngine.js'

globalThis.window = {}
await import('../data/manifest.js')
const manifest = window.PAPERS_MANIFEST
const ctx = createHydrationContext(manifest)
const display = createHydrationContext(manifest)
const papers = []
for (const meta of manifest.shards) {
  await import('../' + meta.file)
  const shard = window.__PAPERS_SHARDS[meta.id]
  assert.equal(shard.venue, meta.venue)
  assert.equal(shard.rows.length, meta.count)
  const indexed = hydrateShard(shard, ctx)
  const refs = hydrateShard(shard, display, true)
  for (const i of [0, Math.floor(indexed.length / 2), indexed.length - 1]) {
    assert.deepEqual(expandPaper(refs[i]), indexed[i])
  }
  papers.push(...indexed)
}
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
assert.equal(db.venues.length, 15)
const agenda = papers.filter(p => p.section === 'agenda')
const visible = [...tech, ...agenda]
assert.deepEqual(doiSet(find('')), doiSet(visible))
assert.deepEqual(doiSet(find('', true, 'published')), doiSet(tech))
assert.deepEqual(doiSet(find('', true, 'agenda')), doiSet(agenda))
assert.equal(agenda.length, 154)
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
console.log('Verified', db.venues.length, 'venues,', papers.length, 'records,', visible.length, 'default results,', tech.length, 'in publication statistics.')
