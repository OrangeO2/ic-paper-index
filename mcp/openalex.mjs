import { randomUUID } from 'node:crypto'
import { mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { paperIdentifier } from '../src_app/src/lib/icTerms.js'

const ttl = 30 * 24 * 60 * 60 * 1000
const repo = fileURLToPath(new URL('../', import.meta.url))
const userCache = process.platform === 'win32'
  ? process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local')
  : join(homedir(), '.cache')

function outsideRepo(path) {
  const rel = relative(repo, path)
  if (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep)) {
    throw new Error('IC_PAPER_INDEX_CACHE_DIR 必须指向仓库外的用户缓存目录')
  }
}

async function cacheDirectory() {
  const dir = resolve(process.env.IC_PAPER_INDEX_CACHE_DIR || join(userCache, 'ic-paper-index-mcp'))
  outsideRepo(dir)
  // Check the existing parent before mkdir, including Windows junctions.
  let parent = dir
  for (;;) {
    try {
      outsideRepo(await realpath(parent))
      break
    } catch (err) {
      if (err.code !== 'ENOENT' || parent === dirname(parent)) throw err
      parent = dirname(parent)
    }
  }
  await mkdir(dir, { recursive: true })
  return dir
}

function normalizeDoi(value) {
  return (paperIdentifier(value) || value).toLowerCase()
}

export const doiList = z.array(z.string().trim().transform(normalizeDoi)
  .pipe(z.string().regex(/^10\.\d{4,9}\/[^\s|,]+$/, '请提供有效 DOI 或 doi.org 链接'))).min(1).max(50)

function abstractText(index) {
  if (!index) return null
  const words = []
  for (const [word, positions] of Object.entries(index)) {
    for (const position of positions) words[position] = word
  }
  return words.filter(Boolean).join(' ') || null
}

async function fetchWorks(dois) {
  const url = new URL('https://api.openalex.org/works')
  url.searchParams.set('filter', 'doi:' + dois.join('|'))
  url.searchParams.set('per_page', String(dois.length))
  url.searchParams.set('select', 'id,doi,abstract_inverted_index,cited_by_count,primary_topic,referenced_works_count,open_access,best_oa_location')
  const key = process.env.OPENALEX_API_KEY
  const response = await fetch(url, {
    headers: key ? { Authorization: 'Bearer ' + key } : {},
    signal: AbortSignal.timeout(12000),
  })
  if (!response.ok) throw new Error('OpenAlex HTTP ' + response.status)
  const { results } = await response.json()
  if (!Array.isArray(results)) throw new Error('OpenAlex 返回格式异常')
  const works = new Map()
  for (const w of results) {
    if (!w.doi) continue
    const doi = normalizeDoi(w.doi)
    works.set(doi, {
      doi, id: w.id, fetchedAt: new Date().toISOString(),
      abstract: abstractText(w.abstract_inverted_index),
      cited_by_count: w.cited_by_count ?? null,
      primary_topic: w.primary_topic ?? null,
      referenced_works_count: w.referenced_works_count ?? null,
      oa_url: w.open_access?.oa_url || w.best_oa_location?.landing_page_url || null,
      pdf_url: w.best_oa_location?.pdf_url || null,
    })
  }
  return works
}

async function readCache(file, doi) {
  try {
    const record = JSON.parse(await readFile(file, 'utf8'))
    if (record.doi === doi && Number.isFinite(Date.parse(record.fetchedAt))) return record
  } catch (err) {
    if (err.code !== 'ENOENT') console.error('无法读取 OpenAlex 缓存', doi, err.message)
  }
}

// Separate clients can refresh the same DOI without exposing a partially written record.
async function writeCache(file, record) {
  const tmp = file + '.' + randomUUID() + '.tmp'
  try {
    await writeFile(tmp, JSON.stringify(record), { mode: 0o600 })
    await rename(tmp, file)
  } catch (err) {
    await rm(tmp, { force: true }).catch(() => {})
    console.error('无法写入 OpenAlex 缓存', record.doi, err.message)
  }
}

export async function enrichOpenAlex(dois) {
  const dir = await cacheDirectory()
  const entries = await Promise.all([...new Set(dois)].map(async doi => {
    const file = join(dir, encodeURIComponent(doi) + '.json')
    const cached = await readCache(file, doi)
    const fresh = cached && Date.now() - Date.parse(cached.fetchedAt) < ttl
    return { doi, file, cached, fresh }
  }))
  const pending = entries.filter(e => !e.fresh).map(e => e.doi)
  let works, error
  if (pending.length) {
    try {
      works = await fetchWorks(pending)
    } catch (err) {
      error = 'OpenAlex 请求失败，' + (err.cause?.code || err.message)
    }
  }

  const results = await Promise.all(entries.map(async ({ doi, file, cached, fresh }) => {
    if (fresh) return { ...cached, source: 'cache' }
    if (error) return cached ? { ...cached, source: 'stale-cache', error } : { doi, source: 'error', error }
    const record = works.get(doi)
    if (!record) return { doi, source: 'not-found', error: 'OpenAlex 未返回该 DOI' }
    await writeCache(file, record)
    return { ...record, source: 'openalex' }
  }))
  return { results }
}
