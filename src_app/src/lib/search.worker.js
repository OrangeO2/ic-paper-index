import { SearchEngine } from './searchEngine.js'

const engine = new SearchEngine()
const decoder = new TextDecoder()
let request, timer

function search() {
  if (!request) return
  const result = engine.query(request)
  const normAffCountsByName = result.facets.normAffCounts.reduce((entries, count, index) => {
    if (count) entries.push([engine.context.normAffs[index], count])
    return entries
  }, [])
  self.postMessage({ serial: request.serial, ...result, normAffCountsByName }, [result.ids.buffer])
}

self.onmessage = ({ data }) => {
  if (data.type === 'init') {
    engine.init(data.manifest)
  } else if (data.type === 'related') {
    self.postMessage({ type: 'related', key: data.key, serial: data.serial,
      items: engine.related(data.key, data.activePacks) })
  } else if (data.type === 'query') {
    request = data
    clearTimeout(timer)
    timer = setTimeout(search, 0)
  } else if (data.type === 'shard') {
    const payload = data.bytes ? JSON.parse(decoder.decode(data.bytes)) : data.payload
    engine.addShard(data.id, payload)
    if (!request || !request.activePacks.includes(data.pack)) return
    const { loaded, expected, total, errors } = engine.status(request.activePacks)
    // Paint the first results immediately. While the intro plays, update just its
    // counter between the first and final searches.
    if (request.opening && loaded > 1 && loaded < expected && !errors.length) {
      self.postMessage({ type: 'progress', serial: request.serial, total })
    } else if (!payload || loaded === 1 || loaded % 5 === 0 || loaded === expected || data.priority) {
      clearTimeout(timer)
      search()
    }
  }
}
