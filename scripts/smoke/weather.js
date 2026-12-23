import mongoose from 'mongoose'
import { createWeatherService } from '../../server/src/services/data/weather.js'
import { ProviderUsage, WeatherCache } from '../../server/src/services/data/models.js'
import { connectDb } from '../../server/src/config/db.js'
import { startReplicaSet } from '../../tests/support/repl.js'

if (process.env.WALDORF_WEATHER_SMOKE !== 'true') throw new Error('Set WALDORF_WEATHER_SMOKE=true for the bounded educational smoke.')
const repl = await startReplicaSet()
try {
  await connectDb(repl.getUri('waldorf_weather_smoke'))
  await Promise.all([ProviderUsage.init(), WeatherCache.init()])
  let calls = 0
  const statuses = []
  const env = { EXTERNAL_REQUESTS_ENABLED: 'true', WEATHER_NONCOMMERCIAL_ENABLED: 'true',
    WEATHER_DAILY_REQUESTS: '2', WEATHER_TIMEOUT_MS: '7000' }
  const weather = createWeatherService({ env, fetcher: async (...args) => {
    calls += 1
    const response = await fetch(...args)
    statuses.push(response.status)
    return response
  } })
  const timezone = 'Europe/Istanbul'
  const date = new Intl.DateTimeFormat('sv', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
  const query = { coordinates: { latitude: 41.0082, longitude: 28.9784 }, timezone, date }
  const first = await weather.getWeather(query)
  const second = await weather.getWeather(query)
  if (first.meta.cacheHit || !second.meta.cacheHit || first.source.fetchedAt !== second.source.fetchedAt ||
      statuses.filter(status => status === 200).length !== 1 || !statuses.includes(200)) {
    throw new Error('Open-Meteo cache smoke did not observe a live miss followed by a fresh database hit.')
  }
  console.log(JSON.stringify({ calls, statuses, location: first.location, date, units: first.weather.hourly_units,
    first: { source: first.source, meta: first.meta }, second: { source: second.source, meta: second.meta } }, null, 2))
} finally {
  await mongoose.disconnect()
  await repl.stop()
}
