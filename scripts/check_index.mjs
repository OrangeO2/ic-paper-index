// Run with node scripts/check_index.mjs, using only the public release files.
import assert from 'node:assert/strict'
import { createHydrationContext, hydrateShard, createDefaultFilters, runQueryAndFacets,
  createEmptyUserStore, computeAnalytics, toJSON, toIEEECitation, paperToBibTeX } from '../src_app/src/lib/paperEngine.js'

globalThis.window = {}
await import('../data/manifest.js')
const manifest = window.PAPERS_MANIFEST
const ctx = createHydrationContext(manifest)
const papers = []
for (const meta of manifest.shards) {
  await import('../' + meta.file)
  const shard = window.__PAPERS_SHARDS[meta.id]
  assert.equal(shard.venue, meta.venue)
  assert.equal(shard.rows.length, meta.count)
  papers.push(...hydrateShard(shard, ctx))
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
