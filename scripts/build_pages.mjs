import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { execFileSync } from 'node:child_process'
import { gzipSync } from 'node:zlib'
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
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'ic-paper-index-build-'))
  let packIndexes
  let wasmAssets
  try {
    const cargoBin = process.platform === 'win32'
      ? path.join(process.env.USERPROFILE, '.cargo', 'bin')
      : ''
    const env = {
      ...process.env,
      PATH: cargoBin ? cargoBin + path.delimiter + process.env.PATH : process.env.PATH,
      CARGO_TARGET_DIR: path.join(temp, 'cargo-target'),
    }
    const run = (command, args) => execFileSync(command, args, {
      cwd: root, env, stdio: 'inherit', windowsHide: true,
    })
    const indexDir = path.join(temp, 'packs')
    const wasmPackDir = path.join(temp, 'wasm-pack')
    fs.mkdirSync(indexDir, { recursive: true })
    run('cargo', ['run', '--release', '-p', 'ic-idx-builder', '--manifest-path', path.join(root, 'rust/Cargo.toml'),
      '--', '--repo-root', root, '--out', indexDir])
    packIndexes = fs.readdirSync(indexDir).filter(file => file.endsWith('.icidx')).sort().map(file => {
      const bytes = fs.readFileSync(path.join(indexDir, file))
      const match = file.match(/^([a-z0-9_]+)\.([0-9a-f]{8})\.icidx$/)
      if (!match) throw Error('Unexpected index filename ' + file)
      const output = 'data/packs/' + file
      emit(output, bytes)
      return { id: match[1], sha8: match[2], file: output, bytes: bytes.length, gzipBytes: gzipSync(bytes).length }
    })
    run('wasm-pack', ['build', path.join(root, 'rust/crates/ic-search-wasm'), '--target', 'web',
      '--release', '--out-dir', wasmPackDir, '--out-name', 'ic_search_wasm'])
    wasmAssets = []
    for (const file of ['ic_search_wasm.js', 'ic_search_wasm_bg.wasm']) {
      const source = path.join(wasmPackDir, file)
      if (!fs.existsSync(source)) throw Error('wasm-pack did not produce ' + file)
      const bytes = fs.readFileSync(source)
      const output = 'wasm/' + file
      emit(output, bytes)
      wasmAssets.push({ file: output, bytes: bytes.length, gzipBytes: gzipSync(bytes).length })
    }
  } finally {
    fs.rmSync(temp, { recursive: true, force: true })
  }
  const client = { ...manifest, shards, packIndexes, wasmAssets, previews: false }
  let html = fs.readFileSync(path.join(root, 'src_app/dist/index.html'), 'utf8')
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
  return { files, bytes, packIndexes, wasmAssets }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const output = path.join(fs.realpathSync(root), '_site')
  // Remove obsolete previews and previous generations of content-addressed shards.
  if (fs.existsSync(output) && fs.realpathSync(output) !== output) throw Error('Unexpected _site location')
  fs.rmSync(output, { recursive: true, force: true })
  const { files, bytes, packIndexes, wasmAssets } = await buildPages((file, data) => {
    const dest = path.join(output, file)
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.writeFileSync(dest, data)
  })
  console.log(`_site: ${files} files, ${bytes} bytes`)
  console.log('WASM assets: ' + JSON.stringify(wasmAssets))
  console.log('Pack indexes: ' + JSON.stringify(packIndexes))
}
