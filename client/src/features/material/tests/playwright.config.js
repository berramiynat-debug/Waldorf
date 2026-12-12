import { fileURLToPath } from 'node:url'
import { defineConfig } from '@playwright/test'
import baseline from '../../../../../playwright.config.js'

const root = fileURLToPath(new URL('../../../../../', import.meta.url))

export default defineConfig({
  ...baseline,
  testDir: '.',
  testMatch: 'studio.browser.spec.js',
  outputDir: fileURLToPath(new URL('../../../../../test-results/material/', import.meta.url)),
  webServer: baseline.webServer.map(server => ({ ...server, cwd: root, reuseExistingServer: false })),
})
