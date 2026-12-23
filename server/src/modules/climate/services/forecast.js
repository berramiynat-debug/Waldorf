import { createHash } from 'node:crypto'
import { ApiError } from '../../../utils/http.js'
import { ForecastShapeError, normalizeForecast, planForecastWindow } from '../domain/forecast.js'
import { addDays, isIsoDate, localDate } from '../domain/time.js'
import { DorotaForecastArgs, ForecastQuery } from '../contracts.js'
import { resolvePort } from '../ports.js'

// The shared gateway accepted dates up to 16 local days ahead when this module was written
// (feat/berra-platform server/src/services/data/weather.js). It is configuration, not a provider guarantee:
// the dates actually covered are always read back from the returned forecast.
export function horizonDays(env = process.env) {
  const value = Number(env.CLIMATE_FORECAST_HORIZON_DAYS ?? 16)
  return Number.isInteger(value) && value >= 1 && value <= 16 ? value : 16
}

const invalidForecast = () => new ApiError(503, 'WEATHER_UPSTREAM', 'The weather gateway returned an unusable forecast.')

function locationDto(row) {
  return { name: row.name ?? null, country: row.country ?? null, admin1: row.admin1 ?? null,
    latitude: row.latitude, longitude: row.longitude, timezone: row.timezone ?? null }
}

/** Keeps only the hourly rows of the given local dates (provider wall times start with YYYY-MM-DD). */
export function sliceForecastDates(result, dates) {
  const keep = new Set(dates)
  const hourly = result.weather.hourly
  const rows = hourly.time.map((time, index) => (keep.has(String(time).slice(0, 10)) ? index : -1)).filter(index => index >= 0)
  const sliced = Object.fromEntries(Object.entries(hourly).map(([key, values]) =>
    [key, Array.isArray(values) ? rows.map(index => values[index]) : values]))
  return { ...result, weather: { ...result.weather, hourly: sliced } }
}

/**
 * Reads a forecast range through the shared WeatherProvider.
 * - Known location timezone: one canonical request for today…today+horizon-1, sliced locally. Every dashboard,
 *   comparison, recommendation and capsule for the same place then shares one gateway cache entry, so repeated
 *   use costs at most one upstream call per freshness window.
 * - Unknown timezone (city search): the clipped range, plus at most one retry that trims the edge the gateway
 *   rejected, because the UTC estimate of "today" can differ by one day from the location's calendar.
 * location: { city } | { coordinates:{latitude,longitude}, timezone? }
 */
export async function readForecastRange({ location, startDate, endDate = startDate }, ctx = {},
  { now = new Date(), env = process.env } = {}) {
  const getWeather = await resolvePort('getWeather')
  const days = horizonDays(env)
  const zoneKnown = Boolean(location.timezone)
  const zone = location.timezone ?? 'UTC'
  const today = localDate(now, zone)
  const horizonEnd = addDays(today, days - 1)
  const window = planForecastWindow({ startDate, endDate, today, horizonDays: days })
  const base = { requestedDates: window.dates, past: window.past, beyond: window.beyond,
    horizon: { days, basis: 'shared gateway date policy (configurable via CLIMATE_FORECAST_HORIZON_DAYS)', today, timezone: zone } }
  if (!window.forecastable.length) return { kind: 'unavailable', forecast: null, ...base, reason: 'No requested date is inside the forecast horizon.' }

  let first = zoneKnown ? today : window.forecastable[0]
  let last = zoneKnown ? horizonEnd : window.forecastable.at(-1)
  const request = { units: { temperature: 'celsius', wind: 'kmh', precipitation: 'mm' } }
  if (location.coordinates) request.coordinates = location.coordinates
  else request.city = location.city
  if (location.timezone) request.timezone = location.timezone

  let result
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      result = await getWeather({ ...request, date: first, endDate: last }, ctx)
      break
    } catch (error) {
      if (error.code !== 'DATE_OUT_OF_RANGE' || zoneKnown || attempt > 0) throw error
      // Ahead of UTC, "today" may already be past; behind UTC, the horizon end may be one day too far.
      const touchesStart = first === today
      const touchesEnd = last === horizonEnd
      if (!touchesStart && !touchesEnd) throw error
      if (touchesStart) first = addDays(first, 1)
      if (touchesEnd) last = addDays(last, -1)
      if (Date.parse(last) < Date.parse(first)) throw error
    }
  }
  if (result?.scenarioType === 'disambiguation') {
    return { kind: 'disambiguation', locations: (result.locations ?? []).slice(0, 8).map(locationDto), ...base }
  }
  let forecast
  try {
    if (result?.scenarioType === 'forecast' && Array.isArray(result.weather?.hourly?.time)) {
      result = sliceForecastDates(result, window.forecastable)
    }
    forecast = normalizeForecast(result, { now, requestedDates: window.dates })
  } catch (error) {
    if (error instanceof ForecastShapeError) throw invalidForecast()
    throw error
  }
  return { kind: 'forecast', forecast, ...base }
}

export async function forecastFromQuery(query, ctx, options) {
  const parsed = ForecastQuery.parse(query)
  const location = parsed.city ? { city: parsed.city, timezone: parsed.timezone }
    : { coordinates: { latitude: parsed.latitude, longitude: parsed.longitude }, timezone: parsed.timezone }
  if (!location.timezone) delete location.timezone
  return readForecastRange({ location, startDate: parsed.startDate, endDate: parsed.endDate ?? parsed.startDate }, ctx, options)
}

/** Daily conditions for K2/K4 from a normalized forecast. */
export function conditionsByDate(forecast) {
  const map = new Map()
  for (const day of forecast?.daily ?? []) {
    if (day.sampleCount === 0) continue
    map.set(day.date, { temperatureMinC: day.temperatureMinC, temperatureMaxC: day.temperatureMaxC,
      humidityMeanPct: day.humidityMeanPct, windMaxKmh: day.windMaxKmh,
      precipitationTotalMm: day.precipitationComplete ? day.precipitationTotalMm : null,
      precipitationProbabilityMaxPct: day.precipitationProbabilityMaxPct, complete: day.complete })
  }
  return map
}

/** Compact, reproducible snapshot stored with a plan. */
export function forecastSnapshot(range) {
  if (range?.kind !== 'forecast') {
    return { snapshotId: null, available: false, reason: range?.reason ?? 'No forecast', horizon: range?.horizon ?? null }
  }
  const { forecast } = range
  const body = { location: forecast.location, timezone: forecast.timezone, units: forecast.units, daily: forecast.daily,
    fetchedAt: forecast.fetchedAt, freshUntil: forecast.freshUntil, source: forecast.source, attribution: forecast.attribution }
  const snapshotId = createHash('sha256').update(JSON.stringify(body)).digest('hex').slice(0, 24)
  return { snapshotId, available: true, schemaVersion: forecast.schemaVersion, ...body,
    coveredDates: forecast.coveredDates, uncoveredDates: forecast.uncoveredDates, horizon: range.horizon }
}

/**
 * DOROTA read tool port (Deniz's tool-registry probes this export).
 * Read-only, no private data, actor context passed through to the gateway budget.
 */
export async function getForecast(args = {}, ctx = {}, options = {}) {
  const parsed = DorotaForecastArgs.parse(args)
  const now = options.now ?? new Date()
  const hasCoordinates = parsed.latitude !== undefined && parsed.longitude !== undefined
  if (!parsed.city && !hasCoordinates) throw new ApiError(422, 'WEATHER_LOCATION', 'Choose a city or coordinates.')
  const date = parsed.date && isIsoDate(parsed.date) ? parsed.date : localDate(now, 'UTC')
  const location = hasCoordinates ? { coordinates: { latitude: parsed.latitude, longitude: parsed.longitude } } : { city: parsed.city }
  const read = day => readForecastRange({ location, startDate: day, endDate: day }, ctx, { ...options, now })
  const range = await read(date).catch(error => {
    // Without a requested date, a place ahead of UTC may already be on the next calendar day.
    if (parsed.date || error.code !== 'DATE_OUT_OF_RANGE') throw error
    return read(addDays(date, 1))
  })
  if (range.kind !== 'forecast') {
    return { kind: range.kind, locations: range.locations ?? [], reason: range.reason ?? null, horizon: range.horizon }
  }
  const { forecast } = range
  return {
    kind: 'forecast', schemaVersion: forecast.schemaVersion, location: forecast.location, timezone: forecast.timezone,
    units: forecast.units, daily: forecast.daily, fetchedAt: forecast.fetchedAt, stale: forecast.stale,
    attribution: forecast.attribution, source: { provider: forecast.source?.provider ?? null, mode: forecast.source?.mode ?? null },
  }
}

