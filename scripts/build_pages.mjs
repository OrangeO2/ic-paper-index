import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { shardMatches } from '../src_app/src/lib/paperEngine.js'
import { legacyPaperRedirect } from '../src_app/src/lib/routes.js'

const root = fileURLToPath(new URL('../', import.meta.url))
const js = x => JSON.stringify(x).replaceAll('<', '\\u003c')

export async function buildPages(write) {
  let files = 0
  let bytes = 0
  function emit(file, data) {
    write(file, data)
    files++
    bytes += Buffer.byteLength(data)
  }

  globalThis.window = {}
  await import('../data/manifest.js')
  const manifest = window.PAPERS_MANIFEST
  const shards = []
  for (const meta of manifest.shards) {
    await import('../' + meta.file)
    const payload = window.__PAPERS_SHARDS[meta.id]
    if (!shardMatches(meta, payload)) throw Error('Shard does not match manifest: ' + meta.file)
    const source = JSON.stringify(payload)
    const sha8 = createHash('sha256').update(source).digest('hex').slice(0, 8)
    const file = 'data/venues/' + meta.id + '.' + sha8 + '.json'
    emit(file, source)
    shards.push({ ...meta, file, sha8, bytes: Buffer.byteLength(source) })
  }
  if (shards.reduce((sum, shard) => sum + shard.count, 0) !== manifest.meta.total) throw Error('Incomplete index')
  const client = { ...manifest, shards, previews: false }
  let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8')
  for (const family of ['inter', 'jetbrains-mono', 'stix-two-text']) {
    emit('fonts/' + family + '.txt', fs.readFileSync(path.join(root, 'src_app/licenses', family + '.txt')))
  }
  for (const asset of ['OrangeO2-Signature.svg', 'OrangeO2-Mark.svg', 'OrangeO2-Mark-Reverse.svg', 'Avatar-Paper.png', 'OrangeO2-Intro.mp4', 'OrangeO2-Intro.webp']) {
    const file = 'data/brand/' + asset
    emit(file, fs.readFileSync(path.join(root, file)))
  }
  let fonts = 0
  html = html.replace(/data:font\/woff2;base64,([\w+/=]+)/g, (_, payload) => {
    const file = 'fonts/face-' + (++fonts) + '.woff2'
    emit(file, Buffer.from(payload, 'base64'))
    return './' + file
  })
  const tag = /<script src="\.\/data\/manifest\.js[^"]*"><\/script>/
  if (!tag.test(html) || !fonts) throw Error('Unexpected offline layout')
  html = html.replace(tag, () => '<script>window.PAPERS_MANIFEST=' + js(client) + '</script>')
  emit('index.html', html)
  emit('404.html', `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<title>题录链接</title><script>
${legacyPaperRedirect}
const target = legacyPaperRedirect(location.pathname)
if (target) location.replace(target)
</script><a href="https://orangeo2.github.io/ic-paper-index/">打开论文库</a></html>`)
  return { files, bytes }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const output = path.join(fs.realpathSync(root), '_site')
  // Remove obsolete previews and previous generations of content-addressed shards.
  if (fs.existsSync(output) && fs.realpathSync(output) !== output) throw Error('Unexpected _site location')
  fs.rmSync(output, { recursive: true, force: true })
  const { files, bytes } = await buildPages((file, data) => {
    const dest = path.join(output, file)
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.writeFileSync(dest, data)
  })
  console.log(`_site: ${files} files, ${bytes} bytes`)
}
