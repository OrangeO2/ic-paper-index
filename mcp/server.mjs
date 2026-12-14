import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import {
  SORT_OPTIONS, computeAnalytics, createDefaultFilters, createEmptyUserStore,
  paperToBibTeX, runQueryAndFacets, sortPapers, toBibTeX, toCSV, toIEEECitation, toJSON,
} from '../src_app/src/lib/paperEngine.js'
import { relatedPapers } from '../src_app/src/lib/related.js'
import { publicLink } from '../src_app/src/lib/routes.js'
import { db, getPaper, papers } from './index_loader.mjs'
import { doiList, enrichOpenAlex } from './openalex.mjs'

const server = new McpServer({ name: 'ic-paper-index', version: '1.0.0' })
const saved = createEmptyUserStore()
const defaults = createDefaultFilters()
const year = z.int().min(defaults.yearRange[0]).max(defaults.yearRange[1])
const id = z.union([z.string().trim().min(1), z.int().positive()])
  .describe('DOI、IEEE 文档号、doi.org 或 IEEE Xplore 完整链接、本站单篇链接或 recordId')
const packByVenue = new Map(db.venueMeta.map(venue => [venue.code, venue.pack]))
const filterFields = {
  query: z.string().trim().optional().describe('网页检索式，如 ISSCC 2025 SAR ADC、tag:WPT 或 aff:SJTU'),
  packs: z.array(z.enum(db.packs.map(pack => pack.id))).optional().describe('按领域分包过滤，省略时检索全库'),
  venues: z.array(z.enum(db.venues)).optional(),
  topics: z.array(z.enum(db.topics)).optional(),
  subtags: z.array(z.enum(db.subtags)).optional(),
  procs: z.array(z.enum(db.procs)).optional(),
  year_min: year.optional(),
  year_max: year.optional(),
  include_non_tech: z.boolean().default(false),
  record_scope: z.enum(['all', 'published', 'agenda']).default('all'),
}
const sortDefaults = new Map(SORT_OPTIONS.map(s => s.value.split(':')).reverse())

function queryIndex(args) {
  const filters = createDefaultFilters()
  for (const field of ['query', 'venues', 'topics', 'subtags', 'procs']) {
    if (args[field] !== undefined) filters[field] = args[field]
  }
  filters.yearRange = [args.year_min ?? defaults.yearRange[0], args.year_max ?? defaults.yearRange[1]]
  if (filters.yearRange[0] > filters.yearRange[1]) throw new Error('year_min 不能大于 year_max')
  filters.hideNonTech = !args.include_non_tech
  filters.recordScope = args.record_scope
  const packs = args.packs && new Set(args.packs)
  const rows = packs ? papers.filter(paper => packs.has(packByVenue.get(paper.venue))) : papers
  const result = runQueryAndFacets(rows, filters, db, saved)
  if (!result.parsedQuery.valid) throw new Error(result.parsedQuery.error)
  return result
}

function summary(p) {
  return {
    recordId: p.doi, doi: p.hasDoi ? p.doi : null, arnumber: p.arnumber,
    title: p.titlePlain, year: p.year, venue: p.venue, authors: p.authorList,
    affiliation: p.norm_aff, doc_type: p.doc_type, section: p.section,
    topic: p.topic, subtags: p.subtags, process: p.process,
    publicLink: publicLink(defaults, p.doi),
  }
}

function tool(name, description, fields, run) {
  server.registerTool(name, {
    description,
    inputSchema: z.strictObject(fields),
    annotations: { readOnlyHint: true, openWorldHint: name === 'enrich_openalex' },
  }, async args => {
    const data = await run(args)
    return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data }
  })
}

tool('search_papers', '按网页语法检索本地题录。total 为分页前命中数，有检索词时默认按相关度降序。', {
  ...filterFields,
  sort_by: z.enum([...sortDefaults.keys(), 'authors', 'topic']).optional(),
  sort_dir: z.enum(['asc', 'desc']).optional(),
  limit: z.int().min(1).max(100).default(20),
  offset: z.int().nonnegative().default(0),
}, args => {
  const { limit, offset } = args
  const by = args.sort_by ?? (args.query && !args.sort_dir ? 'relevance' : defaults.sortBy)
  const dir = args.sort_dir ?? sortDefaults.get(by) ?? 'asc'
  if (by === 'relevance' && dir === 'asc') throw new Error('相关度只支持降序')
  const { rows, parsedQuery } = queryIndex(args)
  const sorted = sortPapers(rows, by, dir, parsedQuery, defaults.scope)
  return { total: rows.length, limit, offset, papers: sorted.slice(offset, offset + limit).map(summary) }
})

tool('get_paper', '返回完整公开题录、IEEE 引文、BibTeX 和本站单篇链接。', { id }, ({ id }) => {
  const p = getPaper(id)
  return {
    ...JSON.parse(toJSON([p])).papers[0],
    titlePlain: p.titlePlain, arnumber: p.arnumber, pageCount: p.pageCount,
    is_tech: p.is_tech, related: p.related,
    ieeeCitation: toIEEECitation(p), bibtex: paperToBibTeX(p), publicLink: publicLink(defaults, p.doi),
  }
})

tool('related_papers', '按网页的共同署名与题名匹配规则返回最多 4 篇关联论文及匹配依据。', { id }, ({ id }) => {
  const p = getPaper(id)
  const matches = relatedPapers(p, papers)
  return { recordId: p.doi, papers: matches.map(({ paper, ...evidence }) => ({ ...summary(paper), ...evidence })) }
})

tool('analyze_trends', '统计全部命中的出版题录，返回年度、刊物、主题、第一作者单位、细分方向、工艺及作者统计。议程单列为 excludedAgenda。',
  filterFields, args => computeAnalytics(queryIndex(args).rows, db))

tool('enrich_openalex', '按 DOI 批量补充 OpenAlex 公开元数据。只把缺失或过期的 DOI 发往 OpenAlex，最多 50 个。', {
  dois: doiList,
}, ({ dois }) => enrichOpenAlex(dois))

tool('export_reading_list', '按输入顺序导出指定题录，返回 content 文本和本站清单 publicLink。', {
  ids: z.array(id).min(1),
  format: z.enum(['markdown', 'bibtex', 'csv', 'json']).default('markdown'),
}, ({ ids, format }) => {
  const rows = [...new Set(ids.map(getPaper))]
  const link = publicLink({
    ...defaults, papers: rows.map(p => p.doi),
    hideNonTech: rows.every(p => p.is_tech || p.isAgenda),
  })
  const exportText = {
    markdown: () => rows.map((p, i) =>
      `${i + 1}. ${toIEEECitation(p)} [本站题录](${publicLink(defaults, p.doi)})`).join('\n'),
    bibtex: () => toBibTeX(rows),
    csv: () => toCSV(rows),
    json: () => toJSON(rows),
  }
  return { format, count: rows.length, publicLink: link, content: exportText[format]() }
})

await server.connect(new StdioServerTransport())
