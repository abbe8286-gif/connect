import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

/** Stamps the service worker with a per-build id so each release uses a fresh cache. */
function serviceWorkerBuildId(): Plugin {
  let outDir = 'dist'
  return {
    name: 'service-worker-build-id',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
    },
    closeBundle() {
      const file = resolve(outDir, 'sw.js')
      const buildId = Date.now().toString(36)
      writeFileSync(file, readFileSync(file, 'utf8').replaceAll('__BUILD_ID__', buildId))
    },
  }
}

/** Static hosts without rewrites (GitHub Pages) serve 404.html for deep links, so it must be the app shell. */
function spaFallback(): Plugin {
  let outDir = 'dist'
  return {
    name: 'spa-fallback',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
    },
    closeBundle() {
      copyFileSync(resolve(outDir, 'index.html'), resolve(outDir, '404.html'))
    },
  }
}

export default defineConfig({
  // Sub-path hosting such as https://user.github.io/connect/ sets BASE_PATH=/connect/.
  base: process.env.BASE_PATH || '/',
  plugins: [react(), tailwindcss(), serviceWorkerBuildId(), spaFallback()],
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
})
