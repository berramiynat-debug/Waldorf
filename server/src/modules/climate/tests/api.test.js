// Isolated API tests: ephemeral replica set, real auth, SYNTHETIC fixture ports (no live provider or catalogue).
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import mongoose from 'mongoose'
import request from 'supertest'
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import { createApp } from '../../../app.js'
import { connectDb } from '../../../config/db.js'
import { ApiError, notFound } from '../../../utils/http.js'
import { SessionModel, UserModel } from '../../platform/models/auth.js'
import { startReplicaSet } from '../../../../../tests/support/repl.js'
import { configureClimatePorts } from '../ports.js'
import { ClimatePlanRevisionModel } from '../models/plan.js'
import { getForecast } from '../services/forecast.js'
import { getPlanRevisionForPassport } from '../services/plans.js'
import { syntheticProduct, syntheticWeather } from './fixtures.js'

let repl
const http = request(createApp())
const password = 'test-only-password'
const today = new Date().toISOString().slice(0, 10)
const plusDays = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)

const catalog = [
  syntheticProduct({ id: 'a1'.repeat(12), category: 'outerwear_coat', composition: [{ fiberId: 'wool', pct: 100 }] }),
  syntheticProduct({ id: 'a2'.repeat(12), category: 'outerwear_coat', composition: [{ fiberId: 'polyester', pct: 100 }] }),
  syntheticProduct({ id: 'a3'.repeat(12), category: 'tshirt_polo', composition: [{ fiberId: 'cotton', pct: 100 }] }),
  syntheticProduct({ id: 'a4'.repeat(12), category: 'trousers', composition: [{ fiberId: 'wool', pct: 60 }, { fiberId: 'polyester', pct: 40 }] }),
  syntheticProduct({ id: 'a5'.repeat(12), category: 'sweater_cardigan', composition: [{ fiberId: 'acrylic', pct: 100 }] }),
  syntheticProduct({ id: 'a6'.repeat(12), category: 'outerwear_coat', parts: [] }),
]
const looksByOwner = new Map()
const designsByOwner = new Map()
let weatherCalls = []
let weatherImpl = null

function fixturePorts() {
  return {
    getWeather: async (input, ctx) => {
      weatherCalls.push({ input, ctx })
      if (weatherImpl) return weatherImpl(input)
      if (input.city === 'Springfield') {
        return { scenarioType: 'disambiguation', date: input.date, locations: [
          { id: 1, name: 'Springfield', country: 'A', latitude: 39.8, longitude: -89.6, timezone: 'America/Chicago' },
          { id: 2, name: 'Springfield', country: 'B', latitude: 37.2, longitude: -93.3, timezone: 'America/Chicago' }] }
      }
      const days = Math.round((Date.parse(input.endDate) - Date.parse(input.date)) / 86_400_000) + 1
      return syntheticWeather({ startDate: input.date, days, timezone: input.timezone ?? 'UTC',
        hourly: { temperature_2m: Array(days * 24).fill(2) },
        freshUntil: new Date(Date.now() + 3_600_000).toISOString(), fetchedAt: new Date().toISOString() })
    },
    readProducts: async (query) => {
      const rows = catalog.filter(row => !query.category || row.category === query.category)
      const start = (query.page - 1) * query.limit
      return { data: rows.slice(start, start + query.limit), meta: { page: query.page, limit: query.limit, total: rows.length } }
    },
    getProduct: async (id) => {
      const row = catalog.find(item => item.id === id)
      if (!row) throw notFound()
      return row
    },
    listLooks: async (input, ctx) => {
      const rows = looksByOwner.get(ctx.userId) ?? []
      return { data: rows, meta: { page: input.page, limit: input.limit, total: rows.length } }
    },
    getDesign: async (id, ctx) => {
      const row = (designsByOwner.get(ctx.userId) ?? []).find(item => item.id === id)
      if (!row) throw notFound()
      return row
    },
    listDesigns: async (_input, ctx) => ({ data: designsByOwner.get(ctx.userId) ?? [], meta: { total: 0 } }),
  }
}

async function register(email) {
  const { body } = await http.post('/api/v1/auth/register').send({ email, password }).expect(201)
  return body.data
}

let alice
let bob
beforeAll(async () => {
  repl = await startReplicaSet()
  await connectDb(repl.getUri('waldorf_climate_test'))
  await Promise.all([UserModel.init(), SessionModel.init()])
  alice = await register('alice-climate@example.test')
  bob = await register('bob-climate@example.test')
  looksByOwner.set(alice.user.id, [{ id: 'b1'.repeat(12), productRefs: ['a3'.repeat(12), 'a4'.repeat(12), 'a1'.repeat(12), 'ffffffffffffffffffffffff'] }])
  designsByOwner.set(alice.user.id, [{ id: 'c1'.repeat(12), kind: 'fabric', name: 'Synthetic wool design', revisionId: 'c2'.repeat(12), version: 1,
    spec: { composition: [{ fiberId: 'wool', pct: 100 }], structure: 'twill', targetGsm: 320 } }])
})
afterAll(async () => {
  delete process.env.CLIMATE_PLAN_STORAGE
  delete process.env.CLIMATE_RATE_LIMIT_PER_MINUTE
  configureClimatePorts(null)
  await mongoose.disconnect()
  await repl?.stop()
})
afterEach(() => {
  weatherImpl = null
  weatherCalls = []
  vi.restoreAllMocks()
})

const auth = (req, who = alice) => req.auth(who.token, { type: 'bearer' })

// Only meaningful while Berra's platform modules are absent; platform.integration.test.js covers the merged state.
const platformPresent = existsSync(fileURLToPath(new URL('../../../services/data/index.js', import.meta.url)))
describe.skipIf(platformPresent)('pending integration on the reviewed baseline', () => {
  test('the registered /climate route and status report pending ports without fixtures', async () => {
    configureClimatePorts(null)
    const { body } = await http.get('/api/v1/climate').expect(503)
    expect(body.error).toMatchObject({ code: 'FEATURE_UNAVAILABLE', details: { port: 'getWeather', owner: 'Berra', status: 'pending_integration' } })
    const status = await auth(http.get('/api/v1/climate/status')).expect(200)
    expect(status.body.data.ports.getWeather.status).toBe('pending_integration')
    const capsule = await auth(http.post('/api/v1/climate/capsule')).send({ destination: { coordinates: { latitude: 41, longitude: 29 },
      timezone: 'UTC' }, startDate: today, endDate: today, limit: 3 }).expect(200)
    expect(capsule.body.data.weather.status).toBe('error')
    expect(capsule.body.data.candidateScope.wardrobeError.code).toBe('FEATURE_UNAVAILABLE')
  })
})

describe('climate API with synthetic ports', () => {
  beforeAll(() => configureClimatePorts(fixturePorts()))

  test('plan storage is an unapproved proposal: disabled by default, no collections created', async () => {
    delete process.env.CLIMATE_PLAN_STORAGE
    const { body } = await auth(http.get('/api/v1/climate/plans')).expect(503)
    expect(body.error).toMatchObject({ code: 'FEATURE_UNAVAILABLE', details: { port: 'planStorage', status: 'pending_contract_approval' } })
    await auth(http.post('/api/v1/climate/plans')).send({ name: 'x', input: { destination: { city: 'Paris' },
      startDate: today, endDate: today, limit: 1 } }).expect(503)
    expect(weatherCalls).toHaveLength(0) // the gate runs before any capsule computation or provider call
    const names = (await mongoose.connection.db.listCollections().toArray()).map(row => row.name)
    expect(names).not.toContain('climatePlans')
    expect(names).not.toContain('climatePlanRevisions')
    expect((await auth(http.get('/api/v1/climate/status')).expect(200)).body.data.planStorage).toBe('pending_contract_approval')
    process.env.CLIMATE_PLAN_STORAGE = 'enabled' // explicit opt-in for the remaining isolated tests
  })

  test('weather and write routes are rate limited with a typed 429', async () => {
    process.env.CLIMATE_RATE_LIMIT_PER_MINUTE = '1'
    try {
      await auth(http.get('/api/v1/climate/forecast')).query({ city: 'Paris', startDate: plusDays(40) })
      const { body } = await auth(http.get('/api/v1/climate/forecast')).query({ city: 'Paris', startDate: plusDays(40) }).expect(429)
      expect(body.error.code).toBe('RATE_LIMIT')
    } finally {
      // The remaining isolated tests issue many requests from one address within a minute.
      process.env.CLIMATE_RATE_LIMIT_PER_MINUTE = '600'
    }
  })

  test('auth is required for private climate routes', async () => {
    await http.get('/api/v1/climate/forecast?city=Paris&startDate=' + today).expect(401)
    await http.post('/api/v1/climate/capsule').send({}).expect(401)
    await http.get('/api/v1/climate/plans').expect(401)
  })

  test('forecast range is normalized, passes actor context and validates input', async () => {
    // Use Istanbul's own calendar date: near midnight UTC it differs from the UTC date.
    const istanbulToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date())
    const istanbulPlus = n => new Date(Date.parse(istanbulToday) + n * 86_400_000).toISOString().slice(0, 10)
    const { body } = await auth(http.get('/api/v1/climate/forecast')).query({ latitude: 41.01, longitude: 28.98, timezone: 'Europe/Istanbul',
      startDate: istanbulToday, endDate: istanbulPlus(1) }).expect(200)
    expect(body.data.kind).toBe('forecast')
    expect(body.data.forecast).toMatchObject({ timezone: 'Europe/Istanbul', units: { temperature: '°C', wind: 'km/h' }, stale: false,
      coveredDates: [istanbulToday, istanbulPlus(1)] })
    // Only the requested days are returned, sliced from one canonical gateway window (today … today+15).
    expect(body.data.forecast.hourly).toHaveLength(48)
    expect(weatherCalls[0].input).toEqual({ coordinates: { latitude: 41.01, longitude: 28.98 }, timezone: 'Europe/Istanbul',
      units: { temperature: 'celsius', wind: 'kmh', precipitation: 'mm' }, date: istanbulToday, endDate: istanbulPlus(15) })
    expect(weatherCalls[0].ctx.userId).toBe(alice.user.id)
    // A different range for the same place asks the gateway the identical question, so it reuses one cache entry.
    await auth(http.get('/api/v1/climate/forecast')).query({ latitude: 41.01, longitude: 28.98, timezone: 'Europe/Istanbul',
      startDate: istanbulPlus(3), endDate: istanbulPlus(6) }).expect(200)
    expect(weatherCalls[1].input).toEqual(weatherCalls[0].input)
    await auth(http.get('/api/v1/climate/forecast')).query({ latitude: 91, longitude: 0, startDate: today }).expect(400)
    await auth(http.get('/api/v1/climate/forecast')).query({ city: 'Paris', timezone: 'Mars/Base', startDate: today }).expect(400)
    await auth(http.get('/api/v1/climate/forecast')).query({ city: 'Paris', startDate: plusDays(2), endDate: plusDays(1) }).expect(400)
    await auth(http.get('/api/v1/climate/forecast')).query({ city: 'Paris', latitude: 1, longitude: 1, startDate: today }).expect(400)
  })

  test('out-of-horizon dates make no gateway call; disambiguation is explicit', async () => {
    const { body } = await auth(http.get('/api/v1/climate/forecast')).query({ city: 'Paris', startDate: plusDays(40) }).expect(200)
    expect(body.data).toMatchObject({ kind: 'unavailable', beyond: [plusDays(40)] })
    expect(weatherCalls).toHaveLength(0)
    const ambiguous = await auth(http.get('/api/v1/climate/forecast')).query({ city: 'Springfield', startDate: today }).expect(200)
    expect(ambiguous.body.data.kind).toBe('disambiguation')
    expect(ambiguous.body.data.locations).toHaveLength(2)
  })

  test('provider 503, 429 and malformed payloads surface typed errors', async () => {
    weatherImpl = () => { throw new ApiError(503, 'WEATHER_UPSTREAM', 'Weather information is temporarily unavailable.') }
    expect((await auth(http.get('/api/v1/climate/forecast')).query({ city: 'Paris', startDate: today }).expect(503)).body.error.code).toBe('WEATHER_UPSTREAM')
    weatherImpl = () => { throw new ApiError(429, 'RATE_LIMIT', 'Too many requests.') }
    expect((await auth(http.get('/api/v1/climate/forecast')).query({ city: 'Paris', startDate: today }).expect(429)).body.error.code).toBe('RATE_LIMIT')
    weatherImpl = () => ({ scenarioType: 'forecast', weather: { timezone: 'UTC' } })
    expect((await auth(http.get('/api/v1/climate/forecast')).query({ city: 'Paris', startDate: today }).expect(503)).body.error.code).toBe('WEATHER_UPSTREAM')
  })

  test('compatibility compares owned design, catalogue product and manual composition', async () => {
    const { body } = await auth(http.post('/api/v1/climate/compatibility')).send({
      context: { kind: 'forecast', location: { coordinates: { latitude: 41, longitude: 29 }, timezone: 'UTC' }, date: today },
      fabrics: [{ type: 'design', designId: 'c1'.repeat(12) }, { type: 'product', productId: 'a3'.repeat(12) },
        { type: 'composition', name: 'Manual linen', composition: [{ fiberId: 'linen', pct: 100 }] }],
      preferences: { sensitivity: 'runs-cold' },
    }).expect(200)
    expect(body.data.climateProfile).toMatchObject({ kind: 'forecast', provider: 'Open-Meteo', stale: false })
    const [design, product, manual] = body.data.results
    expect(design.result.score).toBeGreaterThan(manual.result.score)
    expect(product.product.availabilityStatus).toBe('archival')
    expect(design.result.criteria[0].basis.join()).toMatch(/user_entered/)
    // Bob cannot use Alice's design.
    await auth(http.post('/api/v1/climate/compatibility'), bob).send({ context: { kind: 'manual', conditions: { temperatureMinC: 1, temperatureMaxC: 4 } },
      fabrics: [{ type: 'design', designId: 'c1'.repeat(12) }] }).expect(404)
  })

  test('a complete FabricSpec (Cemre/Berra contract) is accepted; an incomplete one is rejected, not completed', async () => {
    const spec = { composition: [{ fiberId: 'wool', pct: 70 }, { fiberId: 'polyester', pct: 30 }], structure: 'twill',
      pattern: { kind: 'solid', colors: ['#26364F'], scale: 1, angleDeg: 0, repeat: 1 },
      weave: { rows: 2, cols: 2, cells: [0, 1, 1, 0], warpColor: '#26364F', weftColor: '#354C41' },
      targetGsm: 280, use: null, modelId: 'blazer', sources: [] }
    const context = { kind: 'manual', conditions: { temperatureMinC: 0, temperatureMaxC: 5 } }
    const { body } = await auth(http.post('/api/v1/climate/compatibility')).send({ context,
      fabrics: [{ type: 'spec', name: 'Studio draft', spec }] }).expect(200)
    const thermal = body.data.results[0].result.criteria.find(row => row.key === 'thermal')
    // fibers: 0.7*0.9 + 0.3*0.5 = 0.78; mass (280-80)/320 = 0.625 (user_entered); averaged = 0.703
    expect(thermal.detail.fabricWarmth).toBe(0.703)
    expect(thermal.basis).toEqual(['fiber-trait-heuristic-v1', 'fabric mass 280 g/m² (user_entered)'])
    const partial = { ...spec, composition: [{ fiberId: 'wool', pct: 70 }] }
    await auth(http.post('/api/v1/climate/compatibility')).send({ context, fabrics: [{ type: 'spec', name: 'Partial', spec: partial }] }).expect(400)
  })

  test('manual context is labeled; unknown keys and operator payloads are rejected', async () => {
    const { body } = await auth(http.post('/api/v1/climate/compatibility')).send({
      context: { kind: 'manual', conditions: { temperatureMinC: 28, temperatureMaxC: 35, humidityMeanPct: 80 } },
      fabrics: [{ type: 'composition', name: 'Linen', composition: [{ fiberId: 'linen', pct: 100 }] }] }).expect(200)
    expect(body.data.climateProfile.label).toMatch(/not a weather forecast/)
    await auth(http.post('/api/v1/climate/compatibility')).send({ context: { kind: 'manual', conditions: { temperatureMinC: 1, temperatureMaxC: 4 } },
      fabrics: [{ type: 'design', designId: { $gt: '' } }] }).expect(400)
    await auth(http.post('/api/v1/climate/compatibility')).send({ context: { kind: 'manual', conditions: { temperatureMinC: 1, temperatureMaxC: 4 } },
      fabrics: [{ type: 'composition', name: 'X', composition: [{ fiberId: 'linen', pct: 100 }] }], userId: bob.user.id }).expect(400)
    await auth(http.post('/api/v1/climate/compatibility')).send({ context: { kind: 'manual', conditions: { temperatureMinC: 5, temperatureMaxC: 1 } },
      fabrics: [{ type: 'composition', name: 'X', composition: [{ fiberId: 'linen', pct: 100 }] }] }).expect(400)
    await auth(http.post('/api/v1/climate/compatibility')).send({ context: { kind: 'manual', conditions: { temperatureMinC: 1, temperatureMaxC: 4 } },
      fabrics: [{ type: 'composition', name: 'X', composition: [{ fiberId: 'linen', pct: 60 }] }] }).expect(400)
  })

  test('forecast context beyond the horizon requires a manual assumption', async () => {
    const { body } = await auth(http.post('/api/v1/climate/compatibility')).send({
      context: { kind: 'forecast', location: { city: 'Paris' }, date: plusDays(60) },
      fabrics: [{ type: 'composition', name: 'Linen', composition: [{ fiberId: 'linen', pct: 100 }] }] }).expect(422)
    expect(body.error.code).toBe('FORECAST_OUT_OF_RANGE')
  })

  test('catalogue recommendations are DB-port only, ranked, deduped and paginated', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const { body } = await auth(http.post('/api/v1/climate/recommend')).send({
      context: { kind: 'manual', conditions: { temperatureMinC: -3, temperatureMaxC: 2 } }, source: 'catalog', category: 'outerwear_coat', limit: 1 }).expect(200)
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(body.data.items).toHaveLength(1)
    expect(body.data.items[0].product).toMatchObject({ id: 'a1'.repeat(12), availabilityStatus: 'archival' })
    expect(body.data.page).toMatchObject({ total: 2, unrankableTotal: 1 })
    expect(body.data.unrankable[0].product.id).toBe('a6'.repeat(12))
    expect(body.data.candidateScope).toMatchObject({ source: 'catalog', evaluated: 3, total: 3, truncated: false })
    const page2 = await auth(http.post('/api/v1/climate/recommend')).send({
      context: { kind: 'manual', conditions: { temperatureMinC: -3, temperatureMaxC: 2 } }, source: 'catalog', category: 'outerwear_coat', limit: 1, page: 2 }).expect(200)
    expect(page2.body.data.items[0].product.id).toBe('a2'.repeat(12))
  })

  test('wardrobe recommendations use only the actor\'s looks and skip withdrawn products', async () => {
    const { body } = await auth(http.post('/api/v1/climate/recommend')).send({
      context: { kind: 'manual', conditions: { temperatureMinC: -3, temperatureMaxC: 2 } }, source: 'wardrobe' }).expect(200)
    expect(body.data.items.map(row => row.product.id).sort()).toEqual(['a1'.repeat(12), 'a3'.repeat(12), 'a4'.repeat(12)].sort())
    expect(body.data.candidateScope.unavailable).toEqual(['ffffffffffffffffffffffff'])
    const empty = await auth(http.post('/api/v1/climate/recommend'), bob).send({
      context: { kind: 'manual', conditions: { temperatureMinC: -3, temperatureMaxC: 2 } }, source: 'wardrobe' }).expect(200)
    expect(empty.body.data.items).toEqual([])
  })

  const capsuleInput = (overrides = {}) => ({ destination: { label: 'Synthetic City', coordinates: { latitude: 41.012345, longitude: 28.987654 },
    timezone: 'UTC' }, startDate: today, endDate: plusDays(2), limit: 4, includeCatalog: true, ...overrides })

  test('capsule mixes forecast, manual and unknown days and never exceeds the limit', async () => {
    const { body } = await auth(http.post('/api/v1/climate/capsule')).send(capsuleInput({ endDate: plusDays(17),
      manualAssumptions: [{ date: plusDays(17), conditions: { temperatureMinC: 20, temperatureMaxC: 25 } },
        { date: today, conditions: { temperatureMinC: 30, temperatureMaxC: 35 } }] })).expect(200)
    const { data } = body
    expect(data.capsule.length).toBeLessThanOrEqual(4)
    expect(data.weather.coveredDates).toHaveLength(16)
    expect(data.weather.manualDates).toEqual([plusDays(17)])
    expect(data.weather.unknownDates).toEqual([plusDays(16)])
    expect(data.weather.ignoredAssumptions).toEqual([today])
    expect(data.capsule.filter(item => item.owned).length).toBeGreaterThan(0)
    expect(data.forecastSnapshot).toMatchObject({ available: true, snapshotId: expect.stringMatching(/^[a-f0-9]{24}$/) })
    await auth(http.post('/api/v1/climate/capsule')).send(capsuleInput({ locked: ['a3'.repeat(12)], excluded: ['a3'.repeat(12)] })).expect(422)
    await auth(http.post('/api/v1/climate/capsule')).send(capsuleInput({ endDate: plusDays(30) })).expect(400)
    await auth(http.post('/api/v1/climate/capsule')).send(capsuleInput({ limit: 41 })).expect(400)
    await auth(http.post('/api/v1/climate/capsule')).send(capsuleInput({ destination: { coordinates: { latitude: 41, longitude: 29 },
      timezone: 'Mars/Base' } })).expect(400)
    // A trip that started yesterday: the past day is explicit and never filled with invented weather.
    const past = await auth(http.post('/api/v1/climate/capsule')).send(capsuleInput({ startDate: plusDays(-1), endDate: today })).expect(200)
    expect(past.body.data.weather).toMatchObject({ pastDates: [plusDays(-1)], unknownDates: [plusDays(-1)], coveredDates: [today] })
    expect(past.body.data.days[0]).toMatchObject({ source: 'unknown', weatherKnown: false })
  })

  test('plans: owner CRUD, privacy rounding, revisions, optimistic conflict, restore, soft delete and IDOR', async () => {
    const created = await auth(http.post('/api/v1/climate/plans')).send({ name: 'Synthetic trip', input: capsuleInput() }).expect(201)
    const plan = created.body.data
    expect(plan).toMatchObject({ version: 1, ownerId: alice.user.id })
    expect(plan.input.destination.coordinates).toEqual({ latitude: 41.01, longitude: 28.99 })
    expect(plan.result.capsule.length).toBeLessThanOrEqual(4)

    const list = await auth(http.get('/api/v1/climate/plans')).expect(200)
    expect(list.body.data.map(row => row.id)).toContain(plan.id)
    expect(list.body.meta.total).toBe(1)

    await auth(http.get('/api/v1/climate/plans/' + plan.id), bob).expect(404)
    await auth(http.patch('/api/v1/climate/plans/' + plan.id), bob).send({ expectedVersion: 1, name: 'Hijack' }).expect(404)
    await auth(http.delete('/api/v1/climate/plans/' + plan.id), bob).expect(404)
    expect((await auth(http.get('/api/v1/climate/plans'), bob).expect(200)).body.data).toEqual([])

    const renamed = await auth(http.patch('/api/v1/climate/plans/' + plan.id)).send({ expectedVersion: 1, name: 'Renamed trip' }).expect(200)
    expect(renamed.body.data).toMatchObject({ version: 2, name: 'Renamed trip' })
    expect((await auth(http.patch('/api/v1/climate/plans/' + plan.id)).send({ expectedVersion: 1, name: 'Stale' }).expect(409)).body.error.code).toBe('VERSION_CONFLICT')

    const edited = await auth(http.patch('/api/v1/climate/plans/' + plan.id)).send({ expectedVersion: 2, input: capsuleInput({ limit: 2, locked: ['a1'.repeat(12)] }) }).expect(200)
    expect(edited.body.data.result.capsule[0]).toMatchObject({ id: 'a1'.repeat(12), locked: true })
    expect(edited.body.data.result.capsule.length).toBeLessThanOrEqual(2)
    const refreshed = await auth(http.patch('/api/v1/climate/plans/' + plan.id)).send({ expectedVersion: 3, refresh: true }).expect(200)
    expect(refreshed.body.data.version).toBe(4)

    const revisions = await auth(http.get(`/api/v1/climate/plans/${plan.id}/revisions`)).expect(200)
    expect(revisions.body.data.map(row => [row.version, row.reason])).toEqual([[4, 'refresh'], [3, 'edit'], [2, 'rename'], [1, 'create']])
    expect(revisions.body.data[3].snapshot.result.capsule.length).toBe(plan.result.capsule.length)
    await auth(http.get(`/api/v1/climate/plans/${plan.id}/revisions`), bob).expect(404)

    const restored = await auth(http.post(`/api/v1/climate/plans/${plan.id}/restore`)).send({ revisionId: plan.revisionId, expectedVersion: 4 }).expect(200)
    expect(restored.body.data).toMatchObject({ version: 5, name: 'Synthetic trip' })
    expect(restored.body.data.result).toEqual(plan.result)
    expect(await ClimatePlanRevisionModel.countDocuments({ planId: plan.id })).toBe(5)

    const passport = await getPlanRevisionForPassport(plan.id, plan.revisionId, { userId: alice.user.id })
    expect(passport).toMatchObject({ kind: 'travel-capsule', version: 1, destination: 'Synthetic City' })
    expect(JSON.stringify(passport)).not.toContain('28.987654')
    expect(await getPlanRevisionForPassport(plan.id, plan.revisionId, { userId: bob.user.id })).toBeNull()

    await auth(http.delete('/api/v1/climate/plans/' + plan.id)).expect(204)
    await auth(http.get('/api/v1/climate/plans/' + plan.id)).expect(404)
    expect(await ClimatePlanRevisionModel.countDocuments({ planId: plan.id })).toBe(5)
    await auth(http.get('/api/v1/climate/plans/not-an-id')).expect(400)
  })

  test('oversized payloads are rejected', async () => {
    await auth(http.post('/api/v1/climate/capsule')).set('content-type', 'application/json')
      .send(JSON.stringify({ destination: { city: 'x'.repeat(300_000) } })).expect(413)
  })

  test('DOROTA getForecast port returns a read-only summary without private data', async () => {
    const result = await getForecast({ latitude: 41, longitude: 29, date: today }, { userId: alice.user.id })
    expect(result).toMatchObject({ kind: 'forecast', units: { temperature: '°C' } })
    expect(result.daily[0].date).toBe(today)
    expect(Object.keys(result)).not.toContain('hourly')
    await expect(getForecast({ date: today }, {})).rejects.toMatchObject({ code: 'WEATHER_LOCATION' })
    await expect(getForecast({ city: 'Paris', userId: 'x' }, {})).rejects.toThrow()
  })
})
