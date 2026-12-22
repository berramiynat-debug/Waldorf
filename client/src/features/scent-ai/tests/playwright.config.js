import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from '@playwright/test'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '../../../../..')
const apiPort = process.env.E2E_API_PORT || 3000

export default defineConfig({
  testDir: '.',
  testMatch: '**/*.browser.spec.js',
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:5173',
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    reducedMotion: 'reduce',
  },
  webServer: [
    {
      command: 'node client/src/features/scent-ai/tests/test-server.mjs',
      cwd: root,
      env: { E2E_API_PORT: String(apiPort) },
      url: 'http://127.0.0.1:' + apiPort + '/api/v1/health',
      timeout: 120000,
    },
    { command: 'npm run dev:client', cwd: root, url: 'http://127.0.0.1:5173', timeout: 30000 },
  ],
})
