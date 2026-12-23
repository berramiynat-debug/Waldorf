// Isolated browser-test API for the Climate rooms.
// SYNTHETIC FIXTURES ONLY: ephemeral replica set, fabricated product IDs and a fake forecast shaped like the
// shared gateway output. This is NOT live weather or catalogue data and never touches Atlas.
import mongoose from 'mongoose'
import { createApp } from '../../../../../server/src/app.js'
import { connectDb } from '../../../../../server/src/config/db.js'
import { ApiError, notFound } from '../../../../../server/src/utils/http.js'
import { SessionModel, UserModel } from '../../../../../server/src/modules/platform/models/auth.js'
import { configureClimatePorts } from '../../../../../server/src/modules/climate/ports.js'
import { syntheticProduct, syntheticWeather } from '../../../../../server/src/modules/climate/tests/fixtures.js'
import { startReplicaSet } from '../../../../../tests/support/repl.js'

const port = Number(process.env.E2E_API_PORT || 3000)
// Isolated test API only: opt in to the proposed plan storage and allow a browser run's request burst.
process.env.CLIMATE_PLAN_STORAGE = 'enabled'
process.env.CLIMATE_RATE_LIMIT_PER_MINUTE = '600'
const catalog = [
  syntheticProduct({ id: 'e1'.repeat(12), name: 'Synthetic wool coat', category: 'outerwear_coat', composition: [{ fiberId: 'wool', pct: 100 }] }),
  syntheticProduct({ id: 'e2'.repeat(12), name: 'Synthetic cotton tee', category: 'tshirt_polo', composition: [{ fiberId: 'cotton', pct: 100 }] }),
  syntheticProduct({ id: 'e3'.repeat(12), name: 'Synthetic wool trousers', category: 'trousers', composition: [{ fiberId: 'wool', pct: 70 }, { fiberId: 'polyester', pct: 30 }] }),
  syntheticProduct({ id: 'e4'.repeat(12), name: 'Synthetic acrylic cardigan', category: 'sweater_cardigan', composition: [{ fiberId: 'acrylic', pct: 100 }] }),
  syntheticProduct({ id: 'e5'.repeat(12), name: 'Synthetic linen shirt', category: 'shirt_blouse', composition: [{ fiberId: 'linen', pct: 100 }] }),
  syntheticProduct({ id: 'e6'.repeat(12), name: 'Synthetic polyester jacket', category: 'outerwear_jacket', composition: [{ fiberId: 'polyester', pct: 100 }] }),
]
const wardrobeRefs = ['e2'.repeat(12), 'e3'.repeat(12), 'e4'.repeat(12), 'e1'.repeat(12)]

function forecast(input) {
  const latitude = input.coordinates?.latitude
  if (latitude === -10) throw new ApiError(503, 'WEATHER_UPSTREAM', 'Weather information is temporarily unavailable.')
  if (input.city === 'Twin') {
    return { scenarioType: 'disambiguation', date: input.date, locations: [
      { id: 1, name: 'Twin', country: 'North Synthetic', latitude: 50.1, longitude: 8.6, timezone: 'Europe/Berlin' },
      { id: 2, name: 'Twin', country: 'South Synthetic', latitude: -33.9, longitude: 18.4, timezone: 'Africa/Johannesburg' }] }
  }
  const days = Math.round((Date.parse(input.endDate) - Date.parse(input.date)) / 86_400_000) + 1
  const stale = latitude === 10
  const temps = Array.from({ length: days * 24 }, (_, index) => (index === 30 ? null : 3 + 6 * Math.sin(((index % 24) - 8) / 24 * Math.PI * 2)))
  const rain = Array.from({ length: days * 24 }, (_, index) => (index % 24 > 14 && index % 24 < 18 ? 1.2 : 0))
  return syntheticWeather({ startDate: input.date, days, timezone: input.timezone ?? 'Europe/Istanbul',
    location: { id: 9, name: 'Synthetic City', country: 'Testland', latitude: latitude ?? 41.01, longitude: input.coordinates?.longitude ?? 28.98,
      timezone: input.timezone ?? 'Europe/Istanbul' },
    hourly: { temperature_2m: temps, precipitation: rain, wind_speed_10m: Array(days * 24).fill(18),
      precipitation_probability: rain.map((value, index) => (index === 13 ? null : value ? 70 : 20)) },
    fetchedAt: new Date(Date.now() - (stale ? 7_200_000 : 60_000)).toISOString(),
    freshUntil: new Date(Date.now() + (stale ? -3_600_000 : 3_600_000)).toISOString() })
}

configureClimatePorts({
  getWeather: async input => forecast(input),
  readProducts: async query => {
    const rows = catalog.filter(row => !query.category || row.category === query.category)
    const start = (query.page - 1) * query.limit
    return { data: rows.slice(start, start + query.limit), meta: { page: query.page, limit: query.limit, total: rows.length } }
  },
  getProduct: async id => catalog.find(row => row.id === id) ?? (() => { throw notFound() })(),
  listLooks: async input => ({ data: [{ id: 'f0'.repeat(12), name: 'Synthetic look', productRefs: wardrobeRefs }],
    meta: { page: input.page, limit: input.limit, total: 1 } }),
})

const repl = await startReplicaSet()
await connectDb(repl.getUri('waldorf_climate_browser_test'))
await Promise.all([UserModel.init(), SessionModel.init()])
const listener = createApp().listen(port, '127.0.0.1', () => console.log('Climate synthetic test API on', port))
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => listener.close(async () => {
    await mongoose.disconnect()
    await repl.stop()
  }))
}
