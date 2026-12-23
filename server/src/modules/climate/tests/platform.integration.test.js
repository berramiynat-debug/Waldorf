// Integration against Berra's REAL platform modules (weather gateway, cache, budget, catalogue, designs, looks).
// Runs only where those modules exist (after feat/berra-platform merges); skipped on the reviewed baseline.
// Upstream Open-Meteo is replaced by a SYNTHETIC fetcher and the database is an ephemeral replica set.
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import mongoose from 'mongoose'
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { configureClimatePorts } from '../ports.js'

const dataUrl = new URL('../../../services/data/index.js', import.meta.url)
const platformPresent = existsSync(fileURLToPath(dataUrl)) &&
  existsSync(fileURLToPath(new URL('../../platform/models/archive.js', import.meta.url)))

const fabric = {
  composition: [{ fiberId: 'wool', pct: 100 }], structure: 'twill',
  pattern: { kind: 'solid', colors: ['#26364F'], scale: 1, angleDeg: 0, repeat: 1 },
  weave: { rows: 2, cols: 2, cells: [0, 1, 1, 0], warpColor: '#26364F', weftColor: '#354C41' },
  targetGsm: 300, use: null, modelId: 'blazer', sources: [],
}
const row = (externalId, category, composition, rights = 'allowed') => ({
  provider: 'synthetic-fixture', externalId, brand: 'synthetic', market: 'TR', name: 'Synthetic ' + category + ' ' + externalId,
  category, url: 'https://example.test/p/' + externalId, pattern: null, structure: null, colorHex: null, price: null,
  currency: null, imageUrl: null, garmentParts: [{ part: 'shell', composition }],
  source: { provider: 'synthetic-fixture', externalId, url: 'https://example.test/p/' + externalId,
    fetchedAt: '2026-12-01T00:00:00.000Z', mode: 'snapshot', license: 'Fixture only', rights },
  status: 'published', catalogKind: 'fashion', canonicalKey: 'synthetic-' + externalId, dataVersion: 'fixture-v1',
  shellVerified: true, shellEvidence: 'Synthetic', identityEvidence: 'Synthetic',
})

describe.skipIf(!platformPresent)('climate on real platform modules (synthetic upstream, test DB)', () => {
  let repl
  let http
  let upstream = []
  let users = {}
  let products = []
  // All locations here are in Europe/Istanbul, whose calendar date can differ from UTC near midnight.
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date())
  const plus = n => new Date(Date.parse(today) + n * 86_400_000).toISOString().slice(0, 10)

  function syntheticOpenMeteo(url) {
    upstream.push(String(url))
    const target = new URL(url)
    let body
    if (target.hostname.startsWith('geocoding')) {
      body = { results: [{ id: 7, name: 'Synthetic City', country: 'Testland', latitude: 41.01, longitude: 28.98, timezone: 'Europe/Istanbul' }] }
    } else {
      const start = target.searchParams.get('start_date')
      const end = target.searchParams.get('end_date')
      const days = Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000) + 1
      const time = []
      for (let day = 0; day < days; day++) {
        const date = new Date(Date.parse(start) + day * 86_400_000).toISOString().slice(0, 10)
        for (let hour = 0; hour < 24; hour++) time.push(`${date}T${String(hour).padStart(2, '0')}:00`)
      }
      const hourly = { time }
      const units = {}
      for (const key of target.searchParams.get('hourly').split(',')) {
        hourly[key] = time.map((_, index) => key === 'temperature_2m' ? 1 + (index % 24) / 6 : key === 'weather_code' ? 3 :
          key === 'precipitation_probability' ? 40 : 0)
        units[key] = { temperature_2m: '°C', relative_humidity_2m: '%', precipitation: 'mm', precipitation_probability: '%', wind_speed_10m: 'km/h', weather_code: 'wmo code' }[key]
      }
      body = { timezone: target.searchParams.get('timezone'), hourly_units: units, hourly }
    }
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }))
  }

  beforeAll(async () => {
    const { startReplicaSet } = await import('../../../../../tests/support/repl.js')
    const { connectDb } = await import('../../../config/db.js')
    const { createApp } = await import('../../../app.js')
    const data = await import(dataUrl.href)
    const { createWeatherService } = await import('../../../services/data/weather.js')
    const { UserModel, SessionModel } = await import('../../platform/models/auth.js')
    const archive = await import('../../platform/models/archive.js')
    const { ProductModel } = await import('../../discovery/models/product.js')
    repl = await startReplicaSet()
    await connectDb(repl.getUri('waldorf_climate_platform_test'))
    await data.initializeGateway({ bootstrapLibrary: true })
    process.env.CLIMATE_PLAN_STORAGE = 'enabled'
    process.env.CLIMATE_RATE_LIMIT_PER_MINUTE = '600'
    await Promise.all([UserModel.init(), SessionModel.init(),
      ...['DesignModel', 'RevisionModel', 'LookModel', 'CollectionModel'].map(name => archive[name].init())])
    products = await ProductModel.insertMany([
      row('coat-1', 'outerwear_coat', [{ fiberId: 'wool', pct: 100 }]),
      row('tee-1', 'tshirt_polo', [{ fiberId: 'cotton', pct: 100 }]),
      row('trousers-1', 'trousers', [{ fiberId: 'wool', pct: 70 }, { fiberId: 'polyester', pct: 30 }]),
      row('restricted-1', 'outerwear_coat', [{ fiberId: 'wool', pct: 100 }], 'restricted'),
    ])
    // Real gateway logic (validation, horizon, cache, lease, budget) with a synthetic upstream only.
    const weather = createWeatherService({ env: { EXTERNAL_REQUESTS_ENABLED: 'true', WEATHER_NONCOMMERCIAL_ENABLED: 'true' },
      fetcher: syntheticOpenMeteo })
    configureClimatePorts({ getWeather: weather.getWeather })
    http = request(createApp())
    for (const name of ['alice', 'bob']) {
      const { body } = await http.post('/api/v1/auth/register').send({ email: name + '-platform@example.test', password: 'test-only-password' }).expect(201)
      users[name] = body.data
    }
  })
  afterAll(async () => {
    delete process.env.CLIMATE_PLAN_STORAGE
    delete process.env.CLIMATE_RATE_LIMIT_PER_MINUTE
    configureClimatePorts(null)
    await mongoose.disconnect()
    await repl?.stop()
  })
  const as = (req, name = 'alice') => req.auth(users[name].token, { type: 'bearer' })

  test('all owner ports resolve to the real platform implementations', async () => {
    const { body } = await as(http.get('/api/v1/climate/status')).expect(200)
    expect(Object.values(body.data.ports).every(port => port.status === 'available')).toBe(true)
  })

  test('forecast miss then cache hit through the real gateway; out-of-horizon makes no call', async () => {
    const query = { latitude: 41.01, longitude: 28.98, timezone: 'Europe/Istanbul', startDate: today }
    const first = await as(http.get('/api/v1/climate/forecast')).query(query).expect(200)
    const second = await as(http.get('/api/v1/climate/forecast')).query(query).expect(200)
    expect(upstream.filter(url => url.includes('/v1/forecast'))).toHaveLength(1)
    expect(first.body.data.forecast).toMatchObject({ cacheHit: false, source: { provider: 'Open-Meteo', mode: 'live' } })
    expect(second.body.data.forecast).toMatchObject({ cacheHit: true, source: { mode: 'snapshot' } })
    expect(second.body.data.forecast.fetchedAt).toBe(first.body.data.forecast.fetchedAt)
    expect(upstream.find(url => url.includes('/v1/forecast'))).toContain('precipitation_probability')
    expect(first.body.data.forecast.precipitationProbabilityAvailable).toBe(true)
    expect(first.body.data.forecast.daily[0].precipitationProbabilityMaxPct).toBe(40)
    const before = upstream.length
    await as(http.get('/api/v1/climate/forecast')).query({ ...query, startDate: plus(30) }).expect(200)
    expect(upstream.length).toBe(before)
  })

  test('a different date range and a comparison for the same place reuse the one cached gateway window', async () => {
    const before = upstream.length
    await as(http.get('/api/v1/climate/forecast')).query({ latitude: 41.01, longitude: 28.98, timezone: 'Europe/Istanbul',
      startDate: plus(4), endDate: plus(9) }).expect(200)
    await as(http.post('/api/v1/climate/compatibility')).send({
      context: { kind: 'forecast', location: { coordinates: { latitude: 41.01, longitude: 28.98 }, timezone: 'Europe/Istanbul' }, date: plus(2) },
      fabrics: [{ type: 'composition', name: 'Linen', composition: [{ fiberId: 'linen', pct: 100 }] }] }).expect(200)
    expect(upstream.length).toBe(before)
  })

  test('city search goes through the gateway geocoder; the registered GET /climate works', async () => {
    const { body } = await http.get('/api/v1/climate').query({ city: 'Synthetic City', date: today }).expect(200)
    expect(body.data.forecast.location).toMatchObject({ name: 'Synthetic City', timezone: 'Europe/Istanbul' })
    expect(upstream.some(url => url.includes('geocoding'))).toBe(true)
  })

  test('catalogue ranking uses the real DB service only and excludes restricted rights', async () => {
    const before = upstream.length
    const { body } = await as(http.post('/api/v1/climate/recommend')).send({
      context: { kind: 'manual', conditions: { temperatureMinC: -2, temperatureMaxC: 3 } }, source: 'catalog', category: 'outerwear_coat' }).expect(200)
    expect(body.data.items.map(item => item.product.id)).toEqual([String(products[0]._id)])
    expect(upstream.length).toBe(before)
  })

  test('real saved design and owned look feed compatibility, wardrobe ranking, capsule and plan', async () => {
    const { createDesign } = await import('../../platform/services/designs.js')
    const { looks } = await import('../../platform/services/looks.js')
    const ctx = { userId: users.alice.user.id, role: 'user' }
    const design = await createDesign({ kind: 'fabric', name: 'Synthetic flannel', spec: fabric }, ctx)
    await looks.create({ name: 'Synthetic look', fabricRevisionId: design.revisionId, fragranceRevisionId: null,
      productRefs: [String(products[1]._id), String(products[2]._id)], modelId: 'blazer' }, ctx)

    const compat = await as(http.post('/api/v1/climate/compatibility')).send({
      context: { kind: 'forecast', location: { coordinates: { latitude: 41.01, longitude: 28.98 }, timezone: 'Europe/Istanbul' }, date: today },
      fabrics: [{ type: 'design', designId: design.id }] }).expect(200)
    expect(compat.body.data.results[0].ref).toMatchObject({ type: 'design', id: design.id, revisionId: design.revisionId })
    await as(http.post('/api/v1/climate/compatibility'), 'bob').send({ context: { kind: 'manual', conditions: { temperatureMinC: 1, temperatureMaxC: 3 } },
      fabrics: [{ type: 'design', designId: design.id }] }).expect(404)

    const wardrobe = await as(http.post('/api/v1/climate/recommend')).send({
      context: { kind: 'manual', conditions: { temperatureMinC: 1, temperatureMaxC: 3 } }, source: 'wardrobe' }).expect(200)
    expect(wardrobe.body.data.items.map(item => item.product.id).sort()).toEqual([String(products[1]._id), String(products[2]._id)].sort())
    const empty = await as(http.post('/api/v1/climate/recommend'), 'bob').send({
      context: { kind: 'manual', conditions: { temperatureMinC: 1, temperatureMaxC: 3 } }, source: 'wardrobe' }).expect(200)
    expect(empty.body.data.items).toEqual([])

    const plan = await as(http.post('/api/v1/climate/plans')).send({ name: 'Synthetic platform trip', input: {
      destination: { label: 'Synthetic City', coordinates: { latitude: 41.01, longitude: 28.98 }, timezone: 'Europe/Istanbul' },
      startDate: today, endDate: today, limit: 3 } }).expect(201)
    expect(plan.body.data.result.capsule.every(item => item.owned)).toBe(true)
    expect(plan.body.data.forecastSnapshot.available).toBe(true)

    // Digital Passport: a fabric design pins one owned plan revision.
    const { id: planId, revisionId } = plan.body.data
    const link = { kind: 'travelPlan', id: planId, revisionId }
    const linked = await as(http.patch('/api/v1/designs/' + design.id)).send({ expectedVersion: 1, references: [link] }).expect(200)
    expect(linked.body.data.references).toEqual([link])
    const facts = `/api/v1/climate/plans/${planId}/revisions/${revisionId}/passport`
    const before = await as(http.get(facts)).expect(200)
    expect(before.body.data).toMatchObject({ kind: 'travel-capsule', name: 'Synthetic platform trip', version: 1, destination: 'Synthetic City' })
    expect(before.body.data.items[0].name).toEqual(expect.any(String))
    expect(JSON.stringify(before.body.data)).not.toContain('latitude')

    const foreign = await as(http.post('/api/v1/designs'), 'bob').send({ kind: 'fabric', name: 'Foreign link', spec: fabric, references: [link] })
    expect(foreign.status).toBe(404)
    await as(http.get(facts), 'bob').expect(404)
    await http.get(facts).expect(401)
    // The plan and revision must belong together, and the revision is required.
    await as(http.patch('/api/v1/designs/' + design.id)).send({ expectedVersion: 2, references: [{ ...link, id: design.id }] }).expect(404)
    await as(http.patch('/api/v1/designs/' + design.id)).send({ expectedVersion: 2, references: [{ kind: 'travelPlan', id: planId }] }).expect(400)

    // Later edits and deletion leave the pinned facts unchanged.
    await as(http.patch('/api/v1/climate/plans/' + planId)).send({ expectedVersion: 1, name: 'Renamed later' }).expect(200)
    await as(http.delete('/api/v1/climate/plans/' + planId)).expect(204)
    expect((await as(http.get(facts)).expect(200)).body.data).toEqual(before.body.data)
  })
  test('with weather switched off climate reports 503 while catalogue, library and saved designs keep working', async () => {
    const { createWeatherService } = await import('../../../services/data/weather.js')
    // The previous tests cached this place, so use another one: a cached forecast may still be served when offline.
    configureClimatePorts({ getWeather: createWeatherService({ env: {}, fetcher: syntheticOpenMeteo }).getWeather })
    const before = upstream.length
    const offline = await http.get('/api/v1/climate').query({ latitude: 48.85, longitude: 2.35, date: today }).expect(503)
    expect(offline.body.error.code).toBe('PROVIDER_DISABLED')
    expect(upstream.length).toBe(before)

    await http.get('/api/v1/health').expect(200)
    await http.get('/api/v1/library').expect(200)
    const catalogue = await http.get('/api/v1/products').query({ market: 'TR' }).expect(200)
    expect(catalogue.body.data.length).toBeGreaterThan(0)
    await as(http.post('/api/v1/designs')).send({ kind: 'fabric', name: 'Saved without weather', spec: fabric }).expect(201)
  })
})
