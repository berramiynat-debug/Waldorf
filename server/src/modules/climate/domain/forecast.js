import { dateRange, hoursInLocalDay, isValidTimeZone, localWallToUtc } from './time.js'

export const FORECAST_SCHEMA_VERSION = 'climate-forecast-v1'

// Canonical wire units. Provider values are converted explicitly, never assumed.
export const UNITS = Object.freeze({
  temperature: '°C', humidity: '%', wind: 'km/h', precipitation: 'mm', precipitationProbability: '%',
})

const temperatureConverters = {
  '°C': value => value, 'celsius': value => value,
  '°F': value => (value - 32) * 5 / 9, 'fahrenheit': value => (value - 32) * 5 / 9,
}
const windConverters = {
  'km/h': value => value, 'kmh': value => value,
  'm/s': value => value * 3.6, 'ms': value => value * 3.6,
  'mp/h': value => value * 1.609344, 'mph': value => value * 1.609344,
  'kn': value => value * 1.852, 'knots': value => value * 1.852,
}
const precipitationConverters = {
  'mm': value => value, 'inch': value => value * 25.4, 'in': value => value * 25.4,
}

export class ForecastShapeError extends Error {}

function converter(table, unit, label) {
  const convert = table[unit]
  if (!convert) throw new ForecastShapeError(`Unsupported ${label} unit: ${unit}`)
  return value => (Number.isFinite(value) ? round(convert(value), 2) : null)
}

export const round = (value, digits = 1) => {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

// WMO weather interpretation codes used by Open-Meteo.
const wmo = [
  [[0], 'Clear sky'], [[1], 'Mainly clear'], [[2], 'Partly cloudy'], [[3], 'Overcast'], [[45, 48], 'Fog'], [[51, 53, 55, 56, 57], 'Drizzle'],
  [[61, 63, 65, 66, 67], 'Rain'], [[71, 73, 75, 77], 'Snow'], [[80, 81, 82], 'Rain showers'],
  [[85, 86], 'Snow showers'], [[95, 96, 99], 'Thunderstorm'],
]
export function weatherLabel(code) {
  if (!Number.isInteger(code)) return null
  return wmo.find(([codes]) => codes.includes(code))?.[1] ?? null
}

const mean = values => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null
const valid = values => values.filter(Number.isFinite)

/**
 * Summarizes one local calendar day using only valid samples.
 * Totals over an incomplete day are flagged, never extrapolated.
 */
export function summarizeDay(date, hours, timeZone) {
  const expectedHours = hoursInLocalDay(date, timeZone)
  const temps = valid(hours.map(hour => hour.temperatureC))
  const humidity = valid(hours.map(hour => hour.humidityPct))
  const wind = valid(hours.map(hour => hour.windKmh))
  const rain = valid(hours.map(hour => hour.precipitationMm))
  const probability = valid(hours.map(hour => hour.precipitationProbabilityPct))
  const complete = temps.length >= expectedHours
  const precipitationComplete = rain.length >= expectedHours
  // WMO codes rise with severity, so the highest code is the day's most severe condition.
  const codes = hours.map(hour => hour.weatherCode).filter(Number.isInteger)
  const dominant = codes.length ? Math.max(...codes) : null
  return {
    date, expectedHours, sampleCount: temps.length, complete,
    temperatureMinC: temps.length ? round(Math.min(...temps)) : null,
    temperatureMaxC: temps.length ? round(Math.max(...temps)) : null,
    humidityMeanPct: humidity.length ? round(mean(humidity), 0) : null,
    windMaxKmh: wind.length ? round(Math.max(...wind)) : null,
    precipitationTotalMm: rain.length ? round(rain.reduce((sum, value) => sum + value, 0), 1) : null,
    precipitationComplete,
    precipitationProbabilityMaxPct: probability.length ? Math.max(...probability) : null,
    weatherCode: dominant, weatherLabel: weatherLabel(dominant),
  }
}

/**
 * Normalizes the shared WeatherProvider result (Berra `getWeather`) into the climate forecast DTO.
 * `requestedDates` lists every local date the caller asked about, so uncovered dates are explicit.
 */
export function normalizeForecast(result, { now = new Date(), requestedDates } = {}) {
  if (!result || result.scenarioType !== 'forecast' || !result.weather?.hourly?.time) {
    throw new ForecastShapeError('The weather gateway did not return a forecast.')
  }
  const { weather, location, source, meta } = result
  const timeZone = weather.timezone ?? location?.timezone
  if (!isValidTimeZone(timeZone)) throw new ForecastShapeError('The forecast timezone is invalid.')
  const units = weather.hourly_units ?? {}
  const series = weather.hourly
  const temperature = converter(temperatureConverters, units.temperature_2m ?? '°C', 'temperature')
  const wind = converter(windConverters, units.wind_speed_10m ?? 'km/h', 'wind')
  const precipitation = converter(precipitationConverters, units.precipitation ?? 'mm', 'precipitation')
  const pick = (key, index) => (Array.isArray(series[key]) ? series[key][index] ?? null : null)
  const percent = value => (Number.isFinite(value) && value >= 0 && value <= 100 ? value : null)

  const hourly = series.time.map((time, index) => ({
    time,
    utc: localWallToUtc(time, timeZone).toISOString(),
    date: time.slice(0, 10),
    temperatureC: temperature(pick('temperature_2m', index)),
    humidityPct: percent(pick('relative_humidity_2m', index)),
    windKmh: wind(pick('wind_speed_10m', index)),
    precipitationMm: precipitation(pick('precipitation', index)),
    precipitationProbabilityPct: percent(pick('precipitation_probability', index)),
    weatherCode: Number.isInteger(pick('weather_code', index)) ? pick('weather_code', index) : null,
    weatherLabel: weatherLabel(pick('weather_code', index)),
  }))

  const byDate = new Map()
  for (const hour of hourly) {
    if (!byDate.has(hour.date)) byDate.set(hour.date, [])
    byDate.get(hour.date).push(hour)
  }
  const providerDates = [...byDate.keys()].sort()
  const dates = requestedDates ?? providerDates
  const daily = dates.filter(date => byDate.has(date)).map(date => summarizeDay(date, byDate.get(date), timeZone))
  const coveredDates = daily.filter(day => day.sampleCount > 0).map(day => day.date)
  const uncoveredDates = dates.filter(date => !coveredDates.includes(date))
  const freshUntil = meta?.freshUntil ?? null
  const fetchedAt = source?.fetchedAt ?? null
  const stale = freshUntil ? now.getTime() >= Date.parse(freshUntil) : true

  return {
    schemaVersion: FORECAST_SCHEMA_VERSION,
    kind: 'forecast',
    location: {
      name: location?.name ?? null, country: location?.country ?? null, admin1: location?.admin1 ?? null,
      latitude: location?.latitude ?? null, longitude: location?.longitude ?? null, timezone: timeZone,
    },
    timezone: timeZone,
    units: UNITS,
    interval: { start: hourly[0]?.utc ?? null, end: hourly.at(-1)?.utc ?? null,
      firstLocalDate: providerDates[0] ?? null, lastLocalDate: providerDates.at(-1) ?? null },
    hourly,
    daily,
    requestedDates: dates,
    coveredDates,
    uncoveredDates,
    complete: uncoveredDates.length === 0 && daily.every(day => day.complete),
    precipitationProbabilityAvailable: hourly.some(hour => hour.precipitationProbabilityPct !== null),
    fetchedAt,
    freshUntil,
    stale,
    cacheHit: Boolean(meta?.cacheHit),
    source: source ? { provider: source.provider, mode: source.mode, license: source.license,
      fetchedAt: source.fetchedAt, url: source.url, externalId: source.externalId, rights: source.rights } : null,
    attribution: 'Weather data by Open-Meteo.com (CC BY 4.0). Forecasts are model output, not observations.',
  }
}

/** Splits a requested inclusive range into forecastable and out-of-horizon dates. */
export function planForecastWindow({ startDate, endDate, today, horizonDays }) {
  const dates = dateRange(startDate, endDate)
  const limit = horizonDays - 1
  const past = []
  const forecastable = []
  const beyond = []
  for (const date of dates) {
    const offset = Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000)
    if (offset < 0) past.push(date)
    else if (offset > limit) beyond.push(date)
    else forecastable.push(date)
  }
  return { dates, past, forecastable, beyond }
}
