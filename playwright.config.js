import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/e2e',
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:5173', channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    trace: 'retain-on-failure', screenshot: 'only-on-failure', contextOptions: { reducedMotion: 'reduce' },
  },
  webServer: [
    { command: 'node tests/support/test-server.js', url: 'http://127.0.0.1:3000/api/v1/health', timeout: 120000 },
    { command: 'npm run dev:client', url: 'http://127.0.0.1:5173', timeout: 120000 },
  ],
})
