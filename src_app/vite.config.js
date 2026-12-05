import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { viteSingleFile } from 'vite-plugin-singlefile'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const dakotaPayloadsDir = path.resolve(__dirname, 'src/vendor_dakota/upstream')

/**
 * Inject classic synchronous `<script src="./data/papers_data.js"></script>` directly
 * before the inlined app script so `window.PAPERS_DB` works seamlessly over BOTH
 * double-click `file:///` AND GitHub Pages without bundling the 4.0 MiB database inside index.html.
 */
function injectExternalPapersDb() {
  return {
    name: 'inject-external-papers-db',
    enforce: 'post',
    transformIndexHtml(html) {
      const marker = '<!--__PAPERS_DB_SCRIPT__-->'
      const tag = '<script src="./data/papers_data.js"></script>'
      const cleaned = html.replace(marker, '').replace(tag, '')
      const scriptIdx = cleaned.indexOf('<script')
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
    injectExternalPapersDb(),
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
