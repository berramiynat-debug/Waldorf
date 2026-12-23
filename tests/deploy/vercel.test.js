import { readFile } from 'node:fs/promises'
import { expect, test } from 'vitest'

const vercel = JSON.parse(await readFile(new URL('../../vercel.json', import.meta.url), 'utf8'))
const policy = Object.fromEntries(vercel.headers[0].headers.find(row => row.key === 'Content-Security-Policy').value
  .split(';').map(part => part.trim().split(/\s+/)).map(([name, ...values]) => [name, values]))

test('the production policy lets the Label Decoder compile WebAssembly without allowing eval', () => {
  expect(policy['script-src']).toEqual(["'self'", "'wasm-unsafe-eval'"])
  expect(policy['worker-src']).toContain("'self'")
})

test('the production policy reaches the Render API and keeps framing and plugins closed', () => {
  expect(policy['connect-src']).toContain('https://*.onrender.com')
  expect(policy['frame-ancestors']).toEqual(["'none'"])
  expect(policy['object-src']).toEqual(["'none'"])
})

test('installs fetch only the MongoDB version the tests use, and Vercel fetches none', async () => {
  const root = JSON.parse(await readFile(new URL('../../package.json', import.meta.url), 'utf8'))
  const replicaSet = await readFile(new URL('../support/repl.js', import.meta.url), 'utf8')
  expect(replicaSet).toContain(`version: '${root.config.mongodbMemoryServer.version}'`)
  expect(vercel.installCommand).toBe('MONGOMS_DISABLE_POSTINSTALL=1 npm ci')
})
