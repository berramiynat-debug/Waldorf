import assert from 'node:assert/strict'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import express from 'express'
import mongoose from 'mongoose'
import { chromium } from '@playwright/test'
import { createApp } from '../../server/src/app.js'
import { connectDb } from '../../server/src/config/db.js'

const uri = process.env.MONGODB_URI
const host = uri && URL.canParse(uri) && new URL(uri)
assert(host?.protocol === 'mongodb+srv:' && host.hostname === 'waldorf-cluster.ipflhif.mongodb.net')
process.env.EXTERNAL_REQUESTS_ENABLED = 'false'
process.env.PROVIDER_PAID_ENABLED = 'false'
let server
let browser
try {
  await connectDb(uri, { dbName: 'waldorf', autoCreate: false, autoIndex: false })
  const app = express()
  const api = createApp()
  app.use((req, res, next) => {
    if (!req.path.startsWith('/api/v1/')) return next()
    if (req.method !== 'GET' || !/^\/api\/v1\/(?:health|library|products(?:\/(?:markets|[a-f0-9]{24}))?)$/.test(req.path)) return res.sendStatus(403)
    return api(req, res, next)
  })
  const dist = fileURLToPath(new URL('../../client/dist/', import.meta.url))
  app.use(express.static(dist))
  app.get(['/discovery', '/fabric'], (_req, res) => res.sendFile('index.html', { root: dist }))
  server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge' })
  const page = await browser.newPage()
  const blocked = []
  const apiResponses = []
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin === origin) return route.continue()
    blocked.push(url.hostname)
    return route.abort()
  })
  page.on('response', response => {
    const url = new URL(response.url())
    if (url.pathname.startsWith('/api/v1/')) apiResponses.push({ path: url.pathname + url.search, status: response.status() })
  })
  await page.goto(origin + '/discovery')
  await page.locator('#catalog-market').fill('GB')
  await page.locator('#catalog-brand').fill('The Drop')
  const view = page.getByRole('button', { name: 'View product' })
  await page.getByText(/Patricia Long-sleeve/).waitFor({ timeout: 30000 })
  await view.click()
  await page.getByText(/95% modal, 5% elastane/).waitFor({ timeout: 30000 })
  const transfer = page.getByRole('button', { name: 'Transfer to Fabric Studio' })
  assert(await transfer.isDisabled())
  await page.getByRole('checkbox', { name: 'Approve draft transfer' }).check()
  await transfer.click()
  await page.waitForURL('**/fabric')
  assert.equal(blocked.length, 0)
  assert(apiResponses.some(item => /^\/api\/v1\/products\/[a-f\d]{24}$/.test(item.path) && item.status === 200))
  console.log(JSON.stringify({ market: 'GB', brand: 'The Drop', observedComposition: [95, 5],
    reverseTransfer: true, writeRequestsAllowed: false, blocked, apiResponses }, null, 2))
} finally {
  await browser?.close()
  if (server) await new Promise(resolve => server.close(resolve))
  await mongoose.disconnect()
}
