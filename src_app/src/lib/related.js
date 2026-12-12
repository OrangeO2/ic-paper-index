import { JOURNAL_VENUES } from './paperEngine.js'

const common = new Set('the and for with using based from this that through high low power design fully integrated cmos system systems circuit circuits chip digital analog technique improved efficient efficiency single stage multi wide range performance enhanced'.split(' '))
function terms(paper) {
  return new Set((paper._titleSort.match(/[a-z]{3,}/g) || []).filter(w => !common.has(w)))
}

// Author names in the index are bylines, not unique researcher IDs.
export function relatedPapers(paper, rows) {
  if (paper.authorList.length < 2) return []
  const authors = new Set(paper.authorList)
  const words = terms(paper)
  const matches = []
  for (const p of rows) {
    if (p.id === paper.id || !p.is_tech || !p.authorList.some(name => authors.has(name))) continue
    const shared = p.authorList.filter(name => authors.has(name))
    if (shared.length < 2) continue
    const overlap = [...terms(p)].filter(w => words.has(w))
    if (overlap.length < 2) continue
    const cross = JOURNAL_VENUES.has(paper.venue) !== JOURNAL_VENUES.has(p.venue)
    matches.push({ paper: p, shared, overlap, cross })
  }
  return matches.sort((a, b) => b.overlap.length - a.overlap.length ||
    Number(b.cross) - Number(a.cross) || b.shared.length - a.shared.length ||
    b.paper.year - a.paper.year || a.paper.doi.localeCompare(b.paper.doi)).slice(0, 4)
}
