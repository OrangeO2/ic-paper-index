import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { viteSingleFile } from 'vite-plugin-singlefile'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const dakotaPayloadsDir = path.resolve(__dirname, 'src/vendor_dakota/upstream')

/**
 * Inject classic synchronous `<script src="./data/manifest.js"></script>` directly
 * before the inlined app script so `window.PAPERS_MANIFEST` works seamlessly over BOTH
 * double-click `file:///` AND GitHub Pages; per-venue shards under `./data/venues/*.js`
 * are then streamed progressively via classic `<script>` tags with zero CORS issues.
 */
function injectExternalPapersManifest() {
  return {
    name: 'inject-external-papers-manifest',
    enforce: 'post',
    transformIndexHtml(html) {
      const marker = '<!--__PAPERS_MANIFEST_SCRIPT__-->'
      const tag = '<script src="./data/manifest.js?v=3.0"></script>'
      const cleaned = html.replace(marker, '').replace(tag, '')
      const scriptIdx = cleaned.indexOf('<script type="module"')
      if (scriptIdx >= 0) {
        return cleaned.slice(0, scriptIdx) + tag + '\n    ' + cleaned.slice(scriptIdx)
      }
      return cleaned.replace('</body>', `    ${tag}\n  </body>`)
    },
  }
}

export default defineConfig({
  base: './',
  plugins: [
    react(),
    viteSingleFile({
      removeViteModuleLoader: true,
      useRecommendedBuildConfig: true,
    }),
    injectExternalPapersManifest(),
  ],
  resolve: {
    alias: {
      '@dakota': dakotaPayloadsDir,
      framer: path.resolve(__dirname, 'src/shims/framer.jsx'),
    },
    dedupe: ['react', 'react-dom', 'framer-motion'],
  },
  server: {
    fs: {
      allow: [__dirname],
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2020',
    assetsInlineLimit: 100000000,
    cssCodeSplit: false,
    reportCompressedSize: false,
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
        manualChunks: undefined,
      },
    },
  },
})
