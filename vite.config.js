import { defineConfig } from 'vite'
import { execSync } from 'node:child_process'

/** Version shown in the UI: latest git tag (e.g. "v1.2.0"), or "v1.2.0-3-gabc1234" for commits after it. */
function appVersion() {
  if (process.env.APP_VERSION) return process.env.APP_VERSION
  try {
    return execSync('git describe --tags --always', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
  } catch {
    return 'dev'
  }
}

export default defineConfig({
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(appVersion()),
  },
})
