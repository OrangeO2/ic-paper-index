import { decodeEntities, formatPageRange, normalizeSearchText, parsePageCount, TOPIC_META } from './paperEngine.js'
import { formatTitlePlainText, formatCitationTitle } from './latexCore.js'

export function hydrateCorePaper(paper, ctx, manifest) {
  const venueId = paper.venue_id
  const topicId = paper.topic_id
  const sectionId = paper.section_id
  const doi = paper.doi
  const title = paper.title || ''
  const authors = Array.isArray(paper.authors) ? paper.authors : []
  const authorsText = authors.join('; ')
  const affiliation = paper.affiliation || ''
  const affDisplay = decodeEntities(affiliation)
  const normAff = paper.norm_affiliation || ''
  let normAffId = ctx.normAffMap.get(normAff)
  if (normAffId === undefined) {
    normAffId = ctx.normAffs.length
    ctx.normAffs.push(normAff)
    ctx.normAffNorm.push(normalizeSearchText(normAff, false))
    ctx.normAffMap.set(normAff, normAffId)
  }
  const subtags = paper.subtags || []
  const processes = paper.processes || []
  const topic = paper.topic || ''
  const hasRawLatex = title.includes('$') || title.includes('\\')
  const titlePlain = hasRawLatex ? formatTitlePlainText(title) : title
  const titleNormalized = normalizeSearchText(titlePlain, true)
  const agenda = paper.section === 'agenda'
  const arnumber = paper.arnumber || ''
  const hasDoi = doi.startsWith('10.')
  const ieeeUrl = arnumber ? `https://ieeexplore.ieee.org/document/${arnumber}` : ''
  const doiUrl = hasDoi ? `https://doi.org/${doi}` : ieeeUrl || manifest.externalRecords?.[doi] || ''
  const subtagIds = subtags.map(value => manifest.subtags.indexOf(value)).filter(id => id >= 0)
  const procIds = processes.map(value => manifest.procs.indexOf(value)).filter(id => id >= 0)
  const normAffRaw = normalizeSearchText(affDisplay, false)
  const normalizedTopic = normalizeSearchText(topic, false)
  const normalizedSubtags = subtags.map(value => normalizeSearchText(value, true))
  const normalizedProcesses = processes.map(value => normalizeSearchText(value, true))
  const candidateAff = manifest.candidateAffiliations?.[doi]
  const related = paper.related && typeof paper.related === 'object' ? paper.related : null
  const _title = hasRawLatex
    ? `${titleNormalized}\n${normalizeSearchText(title, true)}\n${normalizeSearchText(formatCitationTitle(title), true)}`
    : titleNormalized
  const _subtags = normalizedSubtags.join('\n')
  const _procs = normalizedProcesses.join('\n')
  const _tags = [normalizedTopic, _subtags, _procs].filter(Boolean).join('\n')
  const row = {
    id: paper.id,
    venue: paper.venue,
    venueId,
    year: paper.year,
    yearIdx: paper.year - ctx.baseYear,
    section: paper.section,
    sectionId,
    vol_type: paper.vol_type || '',
    doc_type: paper.doc_type || '',
    is_tech: Boolean(paper.is_technical),
    isAgenda: agenda,
    agendaSlot: paper.agenda_slot || '',
    candidateAff,
    pages: paper.pages || '',
    pagesFormatted: formatPageRange(paper.pages),
    pageCount: paper.page_count || parsePageCount(paper.pages),
    is_ea: Boolean(paper.early_access),
    title,
    titlePlain,
    hasRawLatex,
    authors: authorsText,
    authorList: authors,
    authorIds: null,
    aff: affiliation,
    aff_display: affDisplay,
    norm_aff: normAff,
    normAffId,
    topic,
    topicShort: TOPIC_META[topic]?.short || topic,
    subtags,
    subtagIds,
    process: processes,
    procIds,
    doi,
    doiUrl,
    related,
    ieeeUrl,
    arnumber,
    volume: paper.volume || '',
    issue: paper.issue || '',
    publication_number: paper.publication_number || '',
    is_number: paper.is_number || '',
    publication_date: paper.publication_date || '',
    isIeeeDocId: doi.startsWith('ieee:'),
    hasDoi,
    _venueL: String(paper.venue || '').toLowerCase(),
    _venueAliases: ctx.venueAliasStrings[venueId] || [String(paper.venue || '').toLowerCase()],
    _title,
    _titleSort: titleNormalized,
    _authors: normalizeSearchText(authorsText, false),
    _aff: normAff ? `${normalizeSearchText(normAff, false)}\n${normAffRaw}` : normAffRaw,
    _affRaw: normAffRaw,
    _normAff: normalizeSearchText(normAff, false),
    _doi: doi.toLowerCase(),
    _topic: normalizedTopic,
    _subtags,
    _procs,
    _tags,
  }
  return row
}
