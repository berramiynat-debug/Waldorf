import mongoose from 'mongoose'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import { z } from 'zod'
import { connectDb } from '../../config/db.js'
import { startReplicaSet } from '../../../../tests/support/repl.js'
import { fabric, productData, productEvidence } from '../../../../tests/support/specs.js'
import { matchMaterial } from '../../modules/discovery/services/match.js'
import { ProductModel, ProductSnapshotModel } from '../../modules/discovery/models/product.js'
import { DesignModel } from '../../modules/platform/models/archive.js'
import { ImportJob, AICache, AIRun, ProviderUsage, WeatherCache } from './models.js'
import { createWeatherService } from './weather.js'
import { createAIService } from './ai.js'
import { measureProviderRequests } from './http.js'
import { catalogueReleaseReport, catalogueStatus, importCatalog, importFragranceDataset, importTextileDataset, initializeGateway,
  readLibrary, readNotes, readPerfume, readPerfumes, readProducts, getProduct, getProductDetails, reserveBudget,
  storageUsage, withdrawProduct } from './index.js'

const userId = '000000000000000000000001'
const secondId = '000000000000000000000002'
const admin = { userId, role: 'admin', requestId: 'operator-fixture' }
const catalogEnv = { CATALOG_IMPORT_ENABLED: 'true', CATALOG_LICENSED_PROVIDER: 'test-fixture',
  CATALOG_RIGHTS_REFERENCE: 'Fixture only', CATALOG_ATTRIBUTION: 'Explicit test fixture',
  CATALOG_STORAGE: 'persistent', MAX_IMPORT_RECORDS: '10' }
let repl

beforeAll(async () => {
  repl = await startReplicaSet()
  await connectDb(repl.getUri('waldorf_gateway_test'))
  await initializeGateway()
})
afterAll(async () => {
  await mongoose.disconnect()
  await repl?.stop()
})

test('legacy index migration preserves IDs and look reference targets', async () => {
  const row = productData()
  const original = await ProductModel.create({ ...row, source: { ...row.source, mode: 'live' },
    expiresAt: new Date(Date.now() + 3600000) })
  const index = await ProductModel.collection.createIndex({ provider: 1, externalId: 1, market: 1 }, { unique: true })
  expect(await initializeGateway()).toMatchObject({ legacyIndex: index, retired: false })
  const oldId = String(original._id)
  expect((await getProduct(oldId)).source.mode).toBe('snapshot')
  expect(await initializeGateway({ retireLegacy: true })).toMatchObject({ retired: true })
  expect(await initializeGateway({ retireLegacy: true })).toMatchObject({ retired: false })
  expect((await getProduct(oldId)).id).toBe(oldId)
  await ProductModel.create({ ...row, brand: 'test-second-brand', name: 'Other brand fixture' })
  expect(await ProductModel.countDocuments({ externalId: row.externalId })).toBe(2)
})

test('rights gate, read-only preview and idempotent persistence across concurrent commits', async () => {
  const row = productData()
  const sample = { ...row, provider: 'test-fixture', externalId: 'new-product', name: 'Rev03 archive',
    intendedUse: 'formal', care: ['Dry clean'], colorName: 'Grey',
    source: { ...row.source, externalId: 'new-product' } }
  const missing = { ...sample, externalId: 'incomplete', source: { ...sample.source, externalId: 'incomplete' },
    garmentParts: [{ part: 'shell', composition: [{ fiberId: 'cotton', pct: 50 }] }] }
  const input = { source: 'test-fixture', version: 'gateway-v1', records: [sample, sample, missing, { invalid: true }] }
  const before = await ProductModel.countDocuments()
  await expect(importCatalog(input, { ...admin, role: 'user' }, { env: catalogEnv })).rejects.toMatchObject({ status: 403 })
  await expect(importCatalog({ ...input, dryRun: true }, admin, { env: {} })).rejects.toMatchObject({ code: 'CATALOG_DISABLED' })
  const preview = await importCatalog({ ...input, dryRun: true }, admin, { env: catalogEnv })
  expect(preview).toMatchObject({ received: 4, valid: 2, invalid: 1, duplicates: 1, missingShell: 1, dryRun: true })
  expect(await ImportJob.countDocuments()).toBe(0)
  expect(await ProductModel.countDocuments()).toBe(before)
  const results = await Promise.allSettled([importCatalog(input, admin, { env: catalogEnv }), importCatalog(input, admin, { env: catalogEnv })])
  expect(results.filter(result => result.status === 'fulfilled').some(result => result.value.created === 2)).toBe(true)
  expect(await ProductModel.countDocuments()).toBe(before + 2)
  expect((await importCatalog(input, admin, { env: catalogEnv })).reused).toBe(true)
  expect(await ImportJob.countDocuments()).toBe(1)
  const installed = await ProductModel.findOne({ externalId: 'new-product' }).lean()
  expect(installed.expiresAt).toBeNull()
  expect(installed).toMatchObject({ care: ['Dry clean'], intendedUse: 'formal', colorName: 'Grey', status: 'published' })
  const network = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Provider offline'))
  try {
    expect((await readProducts({ market: 'TR', q: 'Rev03 archive' })).data).toHaveLength(2)
    expect((await readProducts({ market: 'TR', q: 'Rev03 archive', excludeFibers: 'viscose' })).data).toHaveLength(1)
    expect((await readProducts({ market: 'TR', q: 'Rev03 archive', excludeFibers: 'cotton' })).data).toHaveLength(0)
    expect((await readProducts({ market: 'TR', q: 'Rev03 archive', currency: 'EUR', maxPrice: 2000 })).data).toHaveLength(0)
    await expect(readProducts({ maxPrice: 2000 })).rejects.toBeInstanceOf(z.ZodError)
    const match = await matchMaterial({ spec: { ...fabric, use: 'formal' }, market: 'TR' })
    expect(match.lowCoverage.find(value => value.id === String(installed._id)).score).toBeNull()
    const page = await matchMaterial({ spec: { ...fabric, use: 'formal' }, market: 'TR', page: 1, limit: 1 })
    expect(page.totalCandidates).toBe(match.totalCandidates)
    expect(page.matches).toEqual(match.matches.slice(0, 1))
    const beforeWithdrawal = await readProducts({ market: 'TR' })
    await withdrawProduct(String(installed._id), admin)
    const afterWithdrawal = await readProducts({ market: 'TR' })
    expect(afterWithdrawal.meta.archiveTotal).toBe(beforeWithdrawal.meta.archiveTotal - 1)
    await expect(getProduct(String(installed._id))).rejects.toMatchObject({ status: 404 })
    expect(network).not.toHaveBeenCalled()
  } finally { network.mockRestore() }
  expect((await storageUsage(admin)).some(item => item.name === 'products' && item.count >= 2)).toBe(true)
})

test('verified library and versioned fragrance reads are Mongo-only and preserve unknown layers', async () => {
  const baseline = await readLibrary()
  const source = baseline.fibers[0].sources[0]
  const textiles = { version: 'test-textile-additive', attribution: 'Verified source test',
    library: { fibers: [{ id: 'cotton', name: 'Cotton', type: 'natural', synonyms: ['pamuk', 'cotton fiber'], sources: [source] }],
      structures: [], patterns: [], samples: [] },
    taxonomy: { weaveStructures: ['plain'], knitStructures: ['knit'], finishes: [], fabricTypes: [] } }
  await importTextileDataset(textiles, admin, { env: { TEXTILE_IMPORT_ENABLED: 'true' } })
  expect((await readLibrary()).samples).toEqual(baseline.samples)
  const datasetSha256 = 'a'.repeat(64)
  const dataset = { datasetSha256, version: 'test-normalized-scento', collectedAt: new Date().toISOString(), license: 'CC BY 4.0',
    notes: [{ id: 'bergamot', name: 'Bergamot', family: 'citrus', url: 'https://www.scento.com/perfume-database' }],
    perfumes: [{ id: 'test-perfume', externalId: 'test-perfume', name: 'Test-only fragrance', house: 'Fixture house',
      top: ['bergamot'], heart: null, base: [], url: 'https://www.scento.com/perfume-database' }] }
  const env = { FRAGRANCE_IMPORT_ENABLED: 'true', SCENTO_DATASET_SHA256: datasetSha256,
    SCENTO_DATASET_VERSION: dataset.version }
  await expect(importFragranceDataset(dataset, admin, { env: {} })).rejects.toMatchObject({ status: 503 })
  expect((await importFragranceDataset(dataset, admin, { env, dryRun: true })).dryRun).toBe(true)
  expect((await readPerfumes()).data).toHaveLength(0)
  await importFragranceDataset(dataset, admin, { env })
  expect((await importFragranceDataset(dataset, admin, { env })).reused).toBe(true)
  const network = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Provider offline'))
  try {
    expect((await readPerfumes({ q: 'Fixture' })).meta.dataVersion).toBe(dataset.version)
    expect((await readNotes({ family: 'citrus' })).data[0].id).toBe('bergamot')
    expect(await readPerfume('test-perfume')).toMatchObject({ top: ['bergamot'], heart: null, base: [],
      source: { provider: 'Scento', license: 'CC BY 4.0', mode: 'snapshot' } })
    expect(network).not.toHaveBeenCalled()
  } finally { network.mockRestore() }
})

test('staged publication keeps the canonical record and exact source approval across variants and suppliers', async () => {
  const initial = productData()
  const row = { ...initial, externalId: 'canonical-1', source: { ...initial.source, externalId: 'canonical-1',
    fetchedAt: new Date(Date.now() - 60000).toISOString() },
    canonicalId: 'reviewed-style-1', identityEvidence: 'Test-only group reference',
    catalogKind: 'fashion', shellVerified: true, shellEvidence: 'Test-only composition reference', stock: true }
  const variant = { ...row, externalId: 'variant-color', source: { ...row.source, externalId: 'variant-color' } }
  const home = { ...variant, brand: 'Zara Home', catalogKind: 'home', externalId: 'home-style',
    source: { ...row.source, externalId: 'home-style' } }
  const input = { source: 'test-fixture', version: 'canonical-proof-fixture', records: [row, variant, home] }
  const env = { ...catalogEnv, CATALOG_PRODUCT_HOSTS: 'www.zara.com', CATALOG_STOCK_ALLOWED: 'true' }
  const run = (body, options = {}) => importCatalog(body, admin, { env, ...options })
  const reportBefore = await catalogueReleaseReport(admin)
  await expect(run(input)).rejects.toMatchObject({ code: 'IMPORT_REVIEW_REQUIRED' })
  expect(await run({ ...input, dryRun: true })).toMatchObject({ valid: 2, inFileDuplicates: 1, releaseCandidates: 1 })
  const staged = await run({ ...input, stage: true })
  expect(staged.status).toBe('staged')
  expect(await ProductModel.countDocuments({ externalId: row.externalId })).toBe(0)
  const approve = { ...input, approval: staged.jobId }
  await expect(run(approve, { fileHash: 'a'.repeat(64) })).rejects.toMatchObject({ code: 'IMPORT_ALREADY_STARTED' })
  await ImportJob.updateOne({ _id: staged.jobId }, { $set: { status: 'running', lease: 'abandoned',
    leaseUntil: new Date(Date.now() - 1000) } })
  expect(await run(approve)).toMatchObject({ created: 2 })
  expect(await run(approve)).toMatchObject({ reused: true })
  const published = await ProductModel.findOne({ externalId: row.externalId }).lean()
  expect(published).toMatchObject({ stock: true })
  const other = { ...row, provider: 'fixture-secondary', externalId: 'provider-style-7',
    source: { ...row.source, provider: 'fixture-secondary', externalId: 'provider-style-7' } }
  const second = { source: other.provider, version: 'second-test-source', records: [other] }
  const otherOptions = { env: { ...env, CATALOG_LICENSED_PROVIDER: other.provider } }
  const otherStage = await run({ ...second, stage: true }, otherOptions)
  expect(await run({ ...second, approval: otherStage.jobId }, otherOptions)).toMatchObject({ created: 0, unchanged: 1 })
  const stale = { ...row, canonicalId: 'conflict-review', name: 'Must remain unpublished' }
  const conflictInput = { ...input, version: 'identity-conflict-test', records: [{ ...home, externalId: 'new-home',
    canonicalId: 'new-home', source: { ...home.source, externalId: 'new-home' } }, stale] }
  const conflict = await run({ ...conflictInput, stage: true })
  await expect(run({ ...conflictInput, approval: conflict.jobId })).rejects.toMatchObject({ code: 'CATALOG_CANONICAL_CONFLICT' })
  expect(await ProductModel.countDocuments({ externalId: 'new-home' })).toBe(0)
  const updated = { ...row, stock: false, source: { ...row.source, fetchedAt: new Date().toISOString() } }
  const refresh = { ...input, version: 'price-refresh-fixture', records: [updated] }
  const refreshStage = await run({ ...refresh, stage: true })
  expect(await run({ ...refresh, approval: refreshStage.jobId })).toMatchObject({ created: 0, updated: 1 })
  expect((await ProductSnapshotModel.findOne({ productId: published._id }).lean()).stock).toBe(true)
  expect(await getProduct(String(published._id))).toMatchObject({ id: String(published._id), stock: false })
  const report = await catalogueReleaseReport(admin)
  expect(report.counts.products).toBe(reportBefore.counts.products + 1)
  expect(report.products.home).toBe(reportBefore.products.home + 1)
  expect(report.thresholdsMet).toBe(false)
})

test('release reconciliation counts only market records with verified shell evidence', async () => {
  const before = await catalogueReleaseReport(admin)
  const example = productData()
  const fixture = (externalId, patch = {}) => ({
    ...example, ...productEvidence(externalId), market: 'SE', externalId,
    source: { ...example.source, externalId }, ...patch,
  })
  const [eligible, zero, blank] = await ProductModel.insertMany([
    fixture('release-shell-valid'),
    fixture('release-shell-zero', { garmentParts: [{ part: 'shell', composition: [
      { fiberId: 'cotton', pct: 100 }, { fiberId: 'elastane', pct: 0 },
    ] }] }),
    fixture('release-shell-blank', { shellEvidence: '   ' }),
  ])

  const report = await catalogueReleaseReport(admin)
  expect(report.counts.products).toBe(before.counts.products + 1)
  expect(report.products.visible).toBe(before.products.visible + 3)
  expect(report.products.incomplete).toBe(before.products.incomplete + 1)
  expect(report.products.unverified).toBe(before.products.unverified + 1)
  const ranking = await matchMaterial({ spec: fabric, market: 'SE', page: 1, limit: 3 })
  expect(ranking.matches.map(row => row.id)).toEqual([String(eligible._id)])
  expect(ranking.lowCoverage.map(row => row.id)).toEqual(expect.arrayContaining([String(zero._id), String(blank._id)]))
  expect((await getProductDetails(String(eligible._id))).meta.catalogOrigin).not.toBeNull()
  expect((await getProductDetails(String(zero._id))).meta.catalogOrigin).toBeNull()
  expect((await getProductDetails(String(blank._id))).meta.catalogOrigin).toBeNull()
})

test('searches within one archive reuse only the facet aggregation', async () => {
  const aggregate = vi.spyOn(ProductModel, 'aggregate')
  try {
    await Promise.all(['cot', 'cott', 'cotton'].map(q => readProducts({ market: 'FR', scope: 'fashion', q })))
    expect(aggregate).toHaveBeenCalledTimes(1)
    await readProducts({ market: 'FR', scope: 'home' })
    expect(aggregate).toHaveBeenCalledTimes(2)
  } finally { aggregate.mockRestore() }
})

test('catalogue ranks every candidate beyond the old 5,000-row limit with providers offline', async () => {
  const example = productData()
  const rows = Array.from({ length: 5002 }, (_, index) => {
    const externalId = 'scale-fixture-' + index
    const fullMatch = index === 5001
    return { ...example, ...productEvidence(externalId), market: 'GB', externalId,
      name: fullMatch ? 'Highest similarity fixture' : 'Scale fixture', source: { ...example.source, externalId },
      colorHex: fullMatch ? '#000000' : '#FFFFFF', structure: 'plain',
      garmentParts: [{ part: 'shell', composition: fullMatch ? fabric.composition : [{ fiberId: 'silk', pct: 100 }] }] }
  })
  await ProductModel.insertMany(rows)
  const counter = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Provider offline'))
  try {
    const outcome = await measureProviderRequests(async () => {
      const first = await readProducts({ market: 'GB', scope: 'fashion', limit: 20 })
      const last = await readProducts({ market: 'GB', scope: 'fashion', page: 251, limit: 20 })
      const empty = await readProducts({ market: 'GB', q: '[no match]' })
      const ranked = await matchMaterial({ spec: fabric, market: 'GB', page: 1, limit: 20 })
      return { first, last, empty, ranked, best: await getProduct(ranked.matches[0].id) }
    })
    const { first, last, empty, ranked, best } = outcome.data
    expect(first.meta).toMatchObject({ total: 5002, archiveTotal: 5002, brands: [{ value: 'zara', count: 5002 }] })
    expect(first.data).toHaveLength(20)
    expect(last.data).toHaveLength(2)
    expect(empty.data).toHaveLength(0)
    expect(ranked.totalCandidates).toBe(5002)
    expect(best.externalId).toBe('scale-fixture-5001')
    expect(ranked.matches[0]).toMatchObject({ score: 100, source: best.source })
    expect(ranked.matches[0].source.mode).toBe('snapshot')
    expect(outcome.providerRequests).toBe(0)
    expect(counter).not.toHaveBeenCalled()
  } finally { counter.mockRestore() }
}, 30000)

test('paged ranking separates verified, unverified and incomplete shells and preserves the legacy envelope', async () => {
  const example = productData()
  const products = ['first', 'second', 'missing', 'unverified', 'withdrawn'].map(externalId => ({
    ...example, ...productEvidence(externalId), market: 'NL', externalId, structure: 'plain',
    source: { ...example.source, externalId }, shellVerified: externalId !== 'unverified',
    garmentParts: externalId === 'missing' ? [{ part: 'shell', composition: null }] : example.garmentParts,
    status: externalId === 'withdrawn' ? 'withdrawn' : 'published',
  }))
  const [verified, , missing, unverified] = await ProductModel.insertMany(products)
  const input = { spec: fabric, market: 'NL', filters: { brand: 'zara', maxPrice: 1200, currency: 'TRY' } }
  const full = await matchMaterial(input)
  expect(full.matches).toHaveLength(2)
  expect(full.lowCoverage).toHaveLength(2)
  expect(full.lowCoverage.every(row => row.score === null)).toBe(true)
  expect(await matchMaterial({ ...input, page: 1, limit: 1 })).toEqual({
    matches: full.matches.slice(0, 1), lowCoverage: [], totalCandidates: 4,
  })
  expect(await matchMaterial({ ...input, page: 1, limit: 4 })).toEqual(full)
  expect(await matchMaterial({ ...input, page: 2, limit: 2 })).toEqual({
    matches: [], lowCoverage: full.lowCoverage, totalCandidates: 4,
  })
  expect(await matchMaterial({ ...input, filters: { excludeFibers: ['cotton'] }, page: 1, limit: 2 })).toEqual({
    matches: [], lowCoverage: [], totalCandidates: 0,
  })
  expect(await matchMaterial({ ...input, productIds: [String(verified._id)] })).toEqual({
    matches: full.matches.filter(row => row.id === String(verified._id)), lowCoverage: [], totalCandidates: 1,
  })
  expect((await getProductDetails(String(verified._id))).meta.catalogOrigin).toMatchObject({
    productId: String(verified._id), dataVersion: 'fixture-v1', composition: example.garmentParts[0].composition,
  })
  for (const row of [missing, unverified]) expect((await getProductDetails(String(row._id))).meta.catalogOrigin).toBeNull()
  await expect(matchMaterial({ ...input, spec: { ...fabric, composition: [{ fiberId: 'unknown-fiber', pct: 100 }] } }))
    .rejects.toMatchObject({ status: 400, code: 'INVALID_INPUT' })
})

const tomorrow = at => new Date(at + 86400000).toISOString().slice(0, 10)
const weatherReply = url => {
  const query = new URL(url).searchParams
  const keys = query.get('hourly').split(',')
  return Response.json({ timezone: query.get('timezone'),
    hourly_units: Object.fromEntries(keys.map(name => [name, 'test-unit'])),
    hourly: { time: [query.get('start_date') + 'T00:00'], ...Object.fromEntries(keys.map(name => [name, [11]])) } })
}

test('weather fresh cache, per-key lease across instances, parameter miss, expiry and upstream errors', async () => {
  let stamp = Date.now()
  const query = { coordinates: { latitude: 41, longitude: 29 }, timezone: 'UTC', date: tomorrow(stamp) }
  const env = { EXTERNAL_REQUESTS_ENABLED: 'true', WEATHER_NONCOMMERCIAL_ENABLED: 'true', WEATHER_FRESH_SECONDS: '1' }
  const fetcher = vi.fn(async url => weatherReply(url))
  const factory = () => createWeatherService({ env, fetcher, clock: () => new Date(stamp) })
  const a = factory()
  const b = factory()
  const results = await Promise.all([a.getWeather(query), a.getWeather(query), b.getWeather(query)])
  expect(fetcher).toHaveBeenCalledTimes(1)
  expect(results.filter(result => result.meta.cacheHit)).toHaveLength(2)
  expect(results[0].source.fetchedAt).toBe(results[1].source.fetchedAt)
  const offline = createWeatherService({ env: {}, clock: () => new Date(stamp) })
  expect((await offline.getWeather(query)).meta.cacheHit).toBe(true)
  await a.getWeather({ ...query, units: { temperature: 'fahrenheit' } })
  expect(fetcher).toHaveBeenCalledTimes(2)
  stamp += 2000
  fetcher.mockResolvedValueOnce(new Response('{}', { status: 429 }))
  await expect(a.getWeather(query)).rejects.toMatchObject({ status: 429 })
  expect(fetcher).toHaveBeenCalledTimes(3)
  const refreshed = await a.getWeather(query)
  expect(refreshed).toMatchObject({ source: { mode: 'live' }, meta: { cacheHit: false } })
  expect(fetcher).toHaveBeenCalledTimes(4)
  expect(await WeatherCache.countDocuments()).toBe(2)
  await expect(a.getWeather({ ...query, date: '2000-01-01' })).rejects.toMatchObject({ code: 'DATE_OUT_OF_RANGE' })
})

test('weather bounds retries and preserves unknown city results', async () => {
  const date = tomorrow(Date.now())
  const fetcher = vi.fn(async () => Response.json({ results: [
    { id: 11, name: 'Example City', latitude: 40, longitude: 35, timezone: 'UTC' },
    { id: 12, name: 'Example City', latitude: 41, longitude: 35, timezone: 'UTC' },
  ] }))
  const env = { EXTERNAL_REQUESTS_ENABLED: 'true', WEATHER_NONCOMMERCIAL_ENABLED: 'true' }
  const { getWeather } = createWeatherService({ env, fetcher })
  expect((await getWeather({ city: 'Example City', date })).scenarioType).toBe('disambiguation')
  expect((await getWeather({ city: ' example  city ', date })).locations).toHaveLength(2)
  expect(fetcher).toHaveBeenCalledTimes(1)
  fetcher.mockImplementation(async () => new Response('{}', { status: 503 }))
  await expect(getWeather({ coordinates: { latitude: 39, longitude: 30 }, date })).rejects.toMatchObject({ status: 503 })
  expect(fetcher).toHaveBeenCalledTimes(3)
})

test('AI private turns never cache, optional structured cache isolates owners, and tool suggestions cannot replay', async () => {
  const env = { AI_ENABLED: 'true', EXTERNAL_REQUESTS_ENABLED: 'true', PROVIDER_PAID_ENABLED: 'false',
    GEMINI_FREE_TIER_MODEL: 'test-model',
    GEMINI_MODEL: 'test-model', GEMINI_MODEL_REVISION: 'test-model-v1', GEMINI_API_KEY: 'fixture-only-value', AI_CACHE_ENABLED: 'true', AI_CACHE_RIGHTS_CONFIRMED: 'true',
    AI_DAILY_TOKENS: '500000', AI_MONTHLY_TOKENS: '500000', AI_USER_DAILY_TOKENS: '200000' }
  const fetcher = vi.fn(async (url, init) => {
    if (url.endsWith(':countTokens')) return Response.json({ totalTokens: 10 })
    const body = JSON.parse(init.body)
    const parts = body.tools ? [{ functionCall: { name: 'saveDesign', args: { name: 'Suspended suggestion' } } }] :
      [{ text: '{"label":"fixture"}' }]
    return Response.json({ modelVersion: 'test-model-v1', candidates: [{ finishReason: 'STOP', content: { parts } }],
      usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 7, totalTokenCount: 17 } })
  })
  const { runAI } = createAIService({ env, fetcher })
  const validate = z.object({ label: z.string() })
  const input = { purpose: 'readonly', input: 'Public technical explanation', cacheEligible: true, privacy: 'public-reviewable',
    resultSchema: { type: 'object', properties: { label: { type: 'string' } } } }
  expect((await runAI(input, { userId, requestId: 'structured' }, { validate })).cacheHit).toBe(false)
  expect(await runAI(input, { userId, requestId: 'cache' }, { validate })).toMatchObject({ cacheHit: true, toolCalls: [], replayable: false })
  expect((await runAI(input, { userId: secondId, requestId: 'cache' }, { validate })).cacheHit).toBe(false)
  expect(fetcher).toHaveBeenCalledTimes(4)
  expect(await AICache.countDocuments()).toBe(2)
  const proposal = { purpose: 'dorota', input: 'Private text', cacheEligible: true, callId: 'tool-turn',
    tools: [{ name: 'saveDesign', description: 'Suggest a design', parametersJsonSchema: { type: 'object' } }] }
  for (const settings of [{ GEMINI_FREE_TIER_MODEL: 'other-model' }, { PROVIDER_PAID_ENABLED: 'true' }]) {
    const blocked = createAIService({ env: { ...env, ...settings }, fetcher })
    await expect(blocked.runAI(proposal, { userId })).rejects.toMatchObject({ code: 'AI_FREE_TIER_REQUIRED' })
  }
  expect(fetcher).toHaveBeenCalledTimes(4)
  const before = await DesignModel.countDocuments()
  expect(await runAI(proposal, { userId })).toMatchObject({
    toolCalls: [{ name: 'saveDesign' }], replayable: false, cacheHit: false,
  })
  await expect(runAI(proposal, { userId })).rejects.toMatchObject({ status: 409 })
  expect(await DesignModel.countDocuments()).toBe(before)
  expect(await AICache.countDocuments()).toBe(2)
  const image = [{ role: 'user', parts: [{ inlineData: { mimeType: 'image/png', data: 'AAAA' } }] }]
  await expect(runAI({ purpose: 'mirror', input: image }, { userId })).rejects.toMatchObject({ code: 'AI_CONSENT_REQUIRED' })
  await expect(runAI({ purpose: 'mirror', input: image, consent: true }, { userId })).rejects.toMatchObject({ code: 'AI_IMAGE_INVALID' })
  expect(fetcher).toHaveBeenCalledTimes(6)
  expect(await AIRun.countDocuments({ totalTokens: 17 })).toBe(3)
  expect(JSON.stringify(await AIRun.find().lean())).not.toContain('Private text')
  const limited = createAIService({ env: { ...env, AI_USER_DAILY_RUNS: '2' }, fetcher })
  await expect(limited.runAI({ purpose: 'dorota', input: 'Quota test' }, { userId, requestId: 'budget' }))
    .rejects.toMatchObject({ status: 429, details: { fallback: { mode: 'manual' } } })
  expect(fetcher).toHaveBeenCalledTimes(6)
  const unavailable = createAIService({ env: {} })
  await expect(unavailable.runAI({ purpose: 'mirror', input: 'local' }, { userId }))
    .rejects.toMatchObject({ status: 503, details: { fallback: { mode: 'manual', action: 'OPEN_MANUAL_PALETTE' } } })
})

test('multi-window provider reservations are atomic at budget exhaustion', async () => {
  const options = { provider: 'reef', unit: 'credits', units: 2, limit: 3, monthlyLimit: 10, userLimit: 3 }
  const results = await Promise.allSettled([reserveBudget(options, admin), reserveBudget(options, admin)])
  expect(results.map(result => result.status).sort()).toEqual(['fulfilled', 'rejected'])
  expect(results.find(result => result.status === 'rejected').reason).toMatchObject({ status: 429 })
  const rows = await ProviderUsage.find({ provider: 'reef' }).lean()
  expect(rows).toHaveLength(3)
  expect(rows.every(row => row.reserved === 2)).toBe(true)
})

test('the catalogue status reports live AI by the same free-tier rule that the gateway enforces', async () => {
  const env = { EXTERNAL_REQUESTS_ENABLED: 'true', AI_ENABLED: 'true', GEMINI_API_KEY: 'fixture-key',
    GEMINI_MODEL: 'gemini-fixture', GEMINI_FREE_TIER_MODEL: 'gemini-fixture' }
  const eligible = async changes => (await catalogueStatus(admin, { ...env, ...changes })).providers.ai.outboundEligible
  expect(await eligible({})).toBe(true)
  for (const changes of [{ PROVIDER_PAID_ENABLED: 'true' }, { GEMINI_FREE_TIER_MODEL: 'another-model' }, { AI_ENABLED: 'false' },
    { EXTERNAL_REQUESTS_ENABLED: 'false' }, { GEMINI_API_KEY: '' }]) expect(await eligible(changes)).toBe(false)
})
