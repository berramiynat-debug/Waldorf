import { expect, test, vi } from 'vitest'
import { allowedProductUrl, normalizeProduct, parseParts } from '../services/normalize.js'
import { approvedInput, providerJson } from '../services/providers.js'
import { importCatalog } from '../../../services/data/catalogue.js'
import { fiberAlias, librarySnapshot } from '../services/library.js'

test('only verified URLs and exact canonical shell vectors enter the catalog', () => {
  expect(fiberAlias('PAMUK')).toBe('cotton')
  expect(fiberAlias('YÜN')).toBe('wool')
  expect(allowedProductUrl('https://www.zara.com.evil.test/tr/garment', 'zara', 'TR')).toBeNull()
  expect(allowedProductUrl('https://www.zara.com@127.0.0.1/tr/garment', 'zara', 'TR')).toBeNull()
  expect(allowedProductUrl('https://www.zara.com/de/product', 'zara', 'TR')).toBeNull()
  const composition = [
    { part: 'DIŞ KUMAŞ', materials: [{ name: 'pamuk', percentage: '95,5%' }, { name: 'elastan', percentage: 4.5 }] },
    { part: 'LINING', materials: [{ name: 'polyester', percentage: 100 }] },
  ]
  const sample = normalizeProduct({ product_id: 123, name: 'Test record', url: 'https://www.zara.com/tr/item?v1=123&tracking=1',
    country: 'TR', composition }, { provider: 'apify', brand: 'zara', market: 'TR', rightsReference: 'Fixture only',
    fetchedAt: new Date().toISOString() })
  expect(sample.garmentParts).toMatchObject([
    { part: 'shell', composition: [{ fiberId: 'cotton', pct: 95.5 }, { fiberId: 'elastane', pct: 4.5 }] },
    { part: 'lining', composition: [{ fiberId: 'polyester', pct: 100 }] },
  ])
  expect(sample.url).toBe('https://www.zara.com/tr/item?v1=123')
  expect(parseParts([{ part: 'shell', fibers: [{ name: 'cotton', pct: 99 }] }])[0].composition).toBeNull()
  expect(sample.imageUrl).toBeNull()
})

test('library keeps verified measurements missing and sources visible', () => {
  const catalog = librarySnapshot()
  expect(catalog.fibers).toHaveLength(14)
  expect(catalog.samples).toHaveLength(20)
  expect(catalog.samples.every(row => row.measuredGsm === null && row.source.rights === 'allowed')).toBe(true)
  expect(new Set(catalog.samples.map(item => item.source.externalId)).size).toBe(20)
})

test('read retries once, billable request never retries, throttling is typed', async () => {
  const get = vi.fn().mockResolvedValueOnce(new Response('', { status: 503 })).mockResolvedValueOnce(Response.json({ ok: true }))
  expect(await providerJson('https://api.apify.com/fixture', {}, get)).toEqual({ ok: true })
  expect(get).toHaveBeenCalledTimes(2)
  const limit = vi.fn().mockResolvedValueOnce(new Response('', { status: 429 }))
  await expect(providerJson('https://api.apify.com/fixture', { body: {} }, limit)).rejects.toMatchObject({ status: 429 })
  expect(limit).toHaveBeenCalledOnce()
  const timeout = vi.fn(async (_url, options) => new Promise((_resolve, reject) => {
    options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true })
  }))
  await expect(providerJson('https://api.apify.com/fixture', { body: {}, timeout: 5 }, timeout)).rejects.toMatchObject({ status: 503 })
  expect(timeout).toHaveBeenCalledOnce()
  await expect(importCatalog({}, { userId: 'operator', role: 'admin' }, { env: {} })).rejects.toMatchObject({ status: 503, code: 'CATALOG_DISABLED' })
})

test('the actor guard fails closed when a field or build changes', () => {
  const build = { buildNumber: '1.0.20', actorDefinition: { input: { type: 'object', properties: {
    country: { type: 'string', enum: ['TR'] }, maxItems: { type: 'integer', minimum: 0 },
  } } } }
  expect(approvedInput(build, '1.0.20', { country: 'TR', maxItems: 20 })).toBe(true)
  expect(approvedInput(build, '1.0.20', { country: 'US', maxItems: 20 })).toBe(false)
  expect(approvedInput(build, '1.0.21', { country: 'TR', maxItems: 20 })).toBe(false)
})
