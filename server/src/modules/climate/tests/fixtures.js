// SYNTHETIC TEST FIXTURES ONLY. IDs are fabricated hex strings and never refer to real catalogue rows.
// The weather payload mimics the shape of the shared gateway (`getWeather`) and is not a real forecast.

export const SYNTHETIC = 'synthetic-fixture'

export function syntheticWeather({ startDate = '2026-12-16', days = 1, timezone = 'Europe/Istanbul', hourly = {},
  units = {}, fetchedAt = '2026-12-15T09:00:00.000Z', freshUntil = '2026-12-15T10:00:00.000Z', location } = {}) {
  const time = []
  const [y, m, d] = startDate.split('-').map(Number)
  for (let day = 0; day < days; day++) {
    const date = new Date(Date.UTC(y, m - 1, d + day)).toISOString().slice(0, 10)
    for (let hour = 0; hour < 24; hour++) time.push(`${date}T${String(hour).padStart(2, '0')}:00`)
  }
  const fill = (fn) => time.map((_, index) => fn(index))
  return {
    scenarioType: 'forecast', date: startDate, endDate: time.at(-1).slice(0, 10),
    location: location ?? { id: 1, name: 'Synthetic City', country: 'Testland', latitude: 41.01, longitude: 28.98, timezone },
    weather: {
      timezone,
      hourly_units: { temperature_2m: '°C', relative_humidity_2m: '%', precipitation: 'mm', wind_speed_10m: 'km/h',
        weather_code: 'wmo code', ...units },
      hourly: {
        time,
        temperature_2m: hourly.temperature_2m ?? fill(index => 10 + (index % 24) / 4),
        relative_humidity_2m: hourly.relative_humidity_2m ?? fill(() => 60),
        precipitation: hourly.precipitation ?? fill(() => 0),
        wind_speed_10m: hourly.wind_speed_10m ?? fill(() => 10),
        weather_code: hourly.weather_code ?? fill(() => 1),
        ...(hourly.precipitation_probability ? { precipitation_probability: hourly.precipitation_probability } : {}),
      },
    },
    source: { provider: 'Open-Meteo', externalId: SYNTHETIC, url: 'https://api.open-meteo.com/v1/forecast?synthetic=1',
      fetchedAt, mode: 'snapshot', rights: 'allowed', license: 'CC BY 4.0' },
    meta: { cacheHit: true, freshUntil },
  }
}

const shellSource = { provider: 'Synthetic', externalId: 'x', url: 'https://example.test/p', fetchedAt: '2026-12-01T00:00:00.000Z',
  mode: 'snapshot', license: 'CC BY 4.0', rights: 'allowed' }

let counter = 0
export function syntheticProduct({ id, category = 'trousers', composition = [{ fiberId: 'cotton', pct: 100 }],
  name, structure = null, origin, parts } = {}) {
  counter += 1
  const hex = id ?? ('f' + String(counter).padStart(23, '0'))
  return {
    id: hex, provider: 'Synthetic', externalId: 'syn-' + hex, brand: 'Synthetic Brand', market: 'TR',
    name: name ?? `Synthetic ${category} ${counter}`, category, url: 'https://example.test/products/' + hex,
    garmentParts: parts ?? [{ part: 'shell', composition }], pattern: null, structure, colorHex: null,
    price: null, currency: null, imageUrl: null, source: { ...shellSource, externalId: 'syn-' + hex },
    ...(origin ? { origin } : {}),
  }
}

export const conditions = {
  cold: { temperatureMinC: -2, temperatureMaxC: 3, humidityMeanPct: 70, windMaxKmh: 12, precipitationTotalMm: 0, source: 'forecast' },
  mild: { temperatureMinC: 18, temperatureMaxC: 23, humidityMeanPct: 55, windMaxKmh: 8, precipitationTotalMm: 0, source: 'forecast' },
  hot: { temperatureMinC: 27, temperatureMaxC: 36, humidityMeanPct: 75, windMaxKmh: 8, precipitationTotalMm: 0, source: 'forecast' },
  rainyCool: { temperatureMinC: 8, temperatureMaxC: 13, humidityMeanPct: 85, windMaxKmh: 45, precipitationTotalMm: 7.5, source: 'forecast' },
}
