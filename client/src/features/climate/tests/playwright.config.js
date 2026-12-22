import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from '@playwright/test'

// Feature-scoped browser suite (synthetic fixtures). Run from the repository root:
//   npx playwright test -c client/src/features/climate/tests/playwright.config.js
const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '../../../../..')

export default defineConfig({
  testDir: '.',
  testMatch: '**/*.browser.spec.js',
  workers: 1,
  outputDir: path.join(root, 'test-results', 'climate'),
  use: {
    baseURL: 'http://127.0.0.1:5173', channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    trace: 'retain-on-failure', screenshot: 'only-on-failure', reducedMotion: 'reduce', acceptDownloads: true,
  },
  webServer: [
    { command: 'node client/src/features/climate/tests/test-server.mjs', cwd: root, url: 'http://127.0.0.1:3000/api/v1/health', timeout: 180000 },
    { command: 'npm run dev:client', cwd: root, url: 'http://127.0.0.1:5173', timeout: 60000 },
  ],
})
