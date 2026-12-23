import { randomUUID } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { z } from 'zod'
import { ApiError } from '../../utils/http.js'
import { digest, enabled, allowOutbound, integer } from './policy.js'
import { requestJson } from './http.js'
import { reserveBudget } from './budget.js'
import { WeatherCache } from './models.js'

const variables = ['temperature_2m', 'relative_humidity_2m', 'precipitation', 'precipitation_probability', 'wind_speed_10m', 'weather_code']
const units = z.strictObject({
  temperature: z.enum(['celsius', 'fahrenheit']).default('celsius'),
  wind: z.enum(['kmh', 'ms', 'mph', 'kn']).default('kmh'),
  precipitation: z.enum(['mm', 'inch']).default('mm'),
})
const coordinates = z.strictObject({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) })
const weatherInput = z.strictObject({
  city: z.string().trim().min(2).max(100).optional(), coordinates: coordinates.optional(),
  date: z.iso.date(), endDate: z.iso.date().optional(),
  variables: z.array(z.enum(variables)).min(1).max(variables.length).optional(),
  units: units.prefault({}), timezone: z.string().trim().min(1).max(60).optional(),
})
const geoLocation = z.object({
  id: z.int(), latitude: coordinates.shape.latitude, longitude: coordinates.shape.longitude,
  name: z.string().min(1).max(100), country: z.string().max(100).optional(),
  admin1: z.string().max(100).optional(), timezone: z.string().max(60).optional(),
})
const responseSchema = z.object({
  timezone: z.string(), hourly_units: z.record(z.string(), z.string()),
  hourly: z.object({ time: z.array(z.string()).min(1).max(400) }).catchall(z.array(z.number().nullable()).max(400)),
})
const unavailable = () => new ApiError(503, 'WEATHER_UPSTREAM', 'Weather information is temporarily unavailable.')
const forecastUrl = 'https://api.open-meteo.com/v1/forecast'
const geoUrl = 'https://geocoding-api.open-meteo.com/v1/search'
const now = () => new Date()

function normalizeZone(value) {
  try { return new Intl.DateTimeFormat('en', { timeZone: value }).resolvedOptions().timeZone }
  catch { throw new ApiError(422, 'WEATHER_TIMEZONE', 'Provide a supported IANA timezone.') }
}
function calendarDay(date, timezone) {
  const parts = new Intl.DateTimeFormat('en', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(date).filter(item => ['year', 'month', 'day'].includes(item.type))
  const values = Object.fromEntries(parts.map(item => [item.type, item.value]))
  return [values.year, values.month, values.day].join('-')
}
function enforceDates(start, end, zone, at) {
  const today = Date.parse(calendarDay(at, zone))
  const first = Date.parse(start)
  const last = Date.parse(end)
  if (first < today || last < first || last - today >= 16 * 86400000) {
    throw new ApiError(422, 'DATE_OUT_OF_RANGE', 'Choose a date in the next 16 forecast days.')
  }
}

export function createWeatherService({ env = process.env, fetcher = fetch, clock = now } = {}) {
  const flights = new Map()

  function settings(kind) {
    const fresh = kind === 'geo' ? integer(env, 'WEATHER_GEOCODE_FRESH_SECONDS', 86400, 604800) :
      integer(env, 'WEATHER_FRESH_SECONDS', 3600, 86400)
    const retention = Math.max(fresh, integer(env, 'WEATHER_RETENTION_SECONDS', 86400, 604800))
    return { fresh, retention }
  }

  async function cached(kind, query, ctx, load) {
    const key = digest(JSON.stringify(['open-meteo', kind, query]))
    const present = await WeatherCache.findById(key).lean()
    const time = clock()
    if (present?.freshUntil > time && present.expiresAt > time) return { ...present, cacheHit: true }
    if (flights.has(key)) return { ...(await flights.get(key)), cacheHit: true }
    const flight = refresh(key, kind, ctx, load)
    flights.set(key, flight)
    try { return await flight }
    finally { flights.delete(key) }
  }

  async function refresh(key, kind, ctx, load) {
    allowOutbound(env)
    if (!enabled(env, 'WEATHER_NONCOMMERCIAL_ENABLED')) {
      throw new ApiError(503, 'WEATHER_DISABLED', 'Open-Meteo non-commercial use has not been enabled.')
    }
    const policy = settings(kind)
    const owner = randomUUID()
    const deadline = Date.now() + 17000
    while (Date.now() < deadline) {
      const asOf = clock()
      const leaseUntil = new Date(asOf.getTime() + 23000)
      let lease
      try {
        lease = await WeatherCache.findOneAndUpdate({
          _id: key,
          $and: [{ $or: [{ freshUntil: null }, { freshUntil: { $lte: asOf } }, { expiresAt: { $lte: asOf } }] },
            { $or: [{ leaseUntil: null }, { leaseUntil: { $lte: asOf } }] }],
        }, { $set: { leaseOwner: owner, leaseUntil, kind }, $max: { expiresAt: leaseUntil } },
        { upsert: true, returnDocument: 'after' }).lean()
      } catch (error) {
        if (error.code !== 11000) throw error
      }
      if (lease) {
        try {
          const data = await load(ctx)
          const fetchedAt = clock()
          const freshUntil = new Date(fetchedAt.getTime() + policy.fresh * 1000)
          const expiresAt = new Date(fetchedAt.getTime() + policy.retention * 1000)
          const saved = await WeatherCache.updateOne({ _id: key, leaseOwner: owner }, {
            $set: { data, fetchedAt, freshUntil, expiresAt }, $unset: { leaseOwner: 1, leaseUntil: 1 },
          })
          if (!saved.matchedCount) throw unavailable()
          return { data, fetchedAt, freshUntil, cacheHit: false }
        } catch (error) {
          await WeatherCache.updateOne({ _id: key, leaseOwner: owner }, { $unset: { leaseOwner: 1, leaseUntil: 1 } })
          throw error
        }
      }
      const winner = await WeatherCache.findById(key).lean()
      if (winner?.freshUntil > asOf && winner.expiresAt > asOf) return { ...winner, cacheHit: true }
      await wait(75)
    }
    throw unavailable()
  }

  async function http(url, ctx) {
    return requestJson(url, { fetcher, timeout: integer(env, 'WEATHER_TIMEOUT_MS', 3500, 7000), code: 'WEATHER',
      beforeAttempt: () => reserveBudget({ provider: 'open-meteo', units: 1,
        limit: integer(env, 'WEATHER_DAILY_REQUESTS', 300, 9999),
        additionalWindows: [
          { window: 'minute', limit: integer(env, 'WEATHER_MINUTE_REQUESTS', 30, 599) },
          { window: 'hour', limit: integer(env, 'WEATHER_HOURLY_REQUESTS', 100, 4999) },
        ],
      }, ctx) })
  }

  async function geocode(city, ctx) {
    const term = city.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase()
    const cachedResult = await cached('geo', [term, 'en'], ctx, async () => {
      const url = geoUrl + '?' + new URLSearchParams({ name: term, count: '8', language: 'en', format: 'json' })
      const raw = await http(url, ctx)
      const result = z.object({ results: z.array(geoLocation).max(8).optional() }).safeParse(raw)
      if (!result.success) throw unavailable()
      return result.data.results ?? []
    })
    return cachedResult.data
  }

  async function getWeather(input, ctx = {}) {
    const parsed = weatherInput.parse(input)
    let location = parsed.coordinates
    if (!location) {
      if (!parsed.city) throw new ApiError(422, 'WEATHER_LOCATION', 'Choose a city or coordinates.')
      const candidates = await geocode(parsed.city, ctx)
      if (!candidates.length) throw new ApiError(404, 'WEATHER_LOCATION_NOT_FOUND', 'No matching locations were found.')
      if (candidates.length > 1) return { scenarioType: 'disambiguation', locations: candidates, date: parsed.date }
      location = candidates[0]
    }
    const timezone = normalizeZone(parsed.timezone ?? location.timezone ?? 'UTC')
    const end = parsed.endDate ?? parsed.date
    enforceDates(parsed.date, end, timezone, clock())
    const latitude = Number(location.latitude.toFixed(4))
    const longitude = Number(location.longitude.toFixed(4))
    const hourly = [...new Set(parsed.variables ?? variables)].sort()
    const query = { latitude, longitude, timezone, hourly: hourly.join(','), start_date: parsed.date, end_date: end,
      temperature_unit: parsed.units.temperature, wind_speed_unit: parsed.units.wind, precipitation_unit: parsed.units.precipitation }
    const url = forecastUrl + '?' + new URLSearchParams(query)
    const result = await cached('forecast', query, ctx, async () => {
      const raw = responseSchema.safeParse(await http(url, ctx))
      if (!raw.success || hourly.some(key => raw.data.hourly[key]?.length !== raw.data.hourly.time.length ||
          !raw.data.hourly_units[key])) throw unavailable()
      return raw.data
    })
    return {
      location: { ...location, latitude, longitude, timezone: result.data.timezone }, date: parsed.date, endDate: end,
      weather: result.data, scenarioType: 'forecast',
      source: { provider: 'Open-Meteo', externalId: digest(JSON.stringify(query)), url,
        fetchedAt: result.fetchedAt.toISOString(), mode: result.cacheHit ? 'snapshot' : 'live',
        rights: 'allowed', license: 'CC BY 4.0' },
      meta: { cacheHit: result.cacheHit, freshUntil: result.freshUntil.toISOString() },
    }
  }

  return { getWeather }
}

const shared = createWeatherService()
export const getWeather = shared.getWeather
