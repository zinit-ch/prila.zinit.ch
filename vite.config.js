import { defineConfig } from 'vite'
import { execSync } from 'node:child_process'
import { createReadStream, readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

/** Version shown in the UI: latest git tag (e.g. "v1.2.0"), or "v1.2.0-3-gabc1234" for commits after it. */
function appVersion() {
  if (process.env.APP_VERSION) return process.env.APP_VERSION
  try {
    return execSync('git describe --tags --always', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
  } catch {
    return 'dev'
  }
}

/** Serves the decoders, fonts and character maps that PDF.js loads on demand (scans, non-embedded fonts) under pdfjs/. */
function pdfjsAssets() {
  const root = fileURLToPath(new URL('./node_modules/pdfjs-dist/', import.meta.url))
  const dirs = ['cmaps', 'iccs', 'standard_fonts', 'wasm']
  const files = dirs.flatMap((d) => readdirSync(join(root, d)).map((f) => `${d}/${f}`))
  return {
    name: 'pdfjs-assets',
    configureServer(server) {
      server.middlewares.use('/pdfjs', (req, res, next) => {
        const file = files.find((f) => '/' + f === req.url.split('?')[0])
        if (!file) return next()
        if (file.endsWith('.wasm')) res.setHeader('Content-Type', 'application/wasm')
        if (file.endsWith('.js')) res.setHeader('Content-Type', 'text/javascript')
        createReadStream(join(root, file)).pipe(res)
      })
    },
    generateBundle() {
      for (const f of files) this.emitFile({ type: 'asset', fileName: `pdfjs/${f}`, source: readFileSync(join(root, f)) })
    },
  }
}

export default defineConfig({
  base: './',
  plugins: [pdfjsAssets()],
  define: {
    __APP_VERSION__: JSON.stringify(appVersion()),
  },
})
