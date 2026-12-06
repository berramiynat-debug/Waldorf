import { defineConfig } from 'vitest/config'

export default defineConfig(({ mode }) => ({
  test: {
    exclude: ['**/node_modules/**', '**/dist/**', 'tests/e2e/**'],
    testTimeout: 30000,
    hookTimeout: 120000,
    include: mode === 'contracts' ? ['**/*.contract.test.js'] : ['**/*.test.js'],
  },
}))
