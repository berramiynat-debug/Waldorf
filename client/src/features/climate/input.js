// Pure request builders for the Climate rooms (no React, unit-tested).

export function toApiLocation(location) {
  if (!location) return null
  const out = {}
  if (location.coordinates) out.coordinates = { latitude: location.coordinates.latitude, longitude: location.coordinates.longitude }
  else if (location.city) out.city = location.city
  if (location.timezone) out.timezone = location.timezone
  if (location.label) out.label = location.label.slice(0, 160)
  if (location.geolocated) out.geolocated = true
  return out
}

// Starts empty on purpose: an assumption must be the user's own numbers, never a pre-filled climate value.
export const emptyConditions = { temperatureMinC: '', temperatureMaxC: '', humidityMeanPct: '', windMaxKmh: '', precipitationTotalMm: '' }

export function conditionsPayload(value) {
  const optional = raw => (raw === '' || raw === null || raw === undefined ? null : Number(raw))
  return { temperatureMinC: Number(value.temperatureMinC), temperatureMaxC: Number(value.temperatureMaxC),
    humidityMeanPct: optional(value.humidityMeanPct), windMaxKmh: optional(value.windMaxKmh), precipitationTotalMm: optional(value.precipitationTotalMm) }
}

export function conditionsError(value) {
  const raw = [value.temperatureMinC, value.temperatureMaxC]
  if (raw.some(item => item === '' || item === null || item === undefined)) return 'Enter minimum and maximum temperatures.'
  const payload = conditionsPayload(value)
  if (!Number.isFinite(payload.temperatureMinC) || !Number.isFinite(payload.temperatureMaxC)) return 'Enter minimum and maximum temperatures.'
  if (payload.temperatureMaxC < payload.temperatureMinC) return 'The maximum must not be below the minimum.'
  if (payload.temperatureMinC < -60 || payload.temperatureMaxC > 60) return 'Temperatures must be between -60 and 60 °C.'
  if (payload.humidityMeanPct !== null && (payload.humidityMeanPct < 0 || payload.humidityMeanPct > 100)) return 'Humidity must be 0–100%.'
  if (payload.windMaxKmh !== null && (payload.windMaxKmh < 0 || payload.windMaxKmh > 300)) return 'Wind must be 0–300 km/h.'
  if (payload.precipitationTotalMm !== null && (payload.precipitationTotalMm < 0 || payload.precipitationTotalMm > 1000)) return 'Precipitation must be 0–1000 mm.'
  return null
}

const preferenceKeys = ['comfortLowerC', 'comfortUpperC', 'sensitivity', 'activity', 'exposure']

/**
 * The one place a Travel Capsule request is built. New runs, reopened saved plans and the "inputs changed"
 * check all use it, so an unchanged plan compares equal regardless of key order or stored defaults.
 */
export function makeInput({ destination, startDate, endDate, limit, preferences, includeCatalog, market, categories, locked, excluded, assumptions }) {
  const input = {
    destination: toApiLocation(destination), startDate, endDate, limit,
    preferences: Object.fromEntries(preferenceKeys.filter(key => preferences[key] !== undefined).map(key => [key, preferences[key]])),
    includeCatalog, market: market.trim().toUpperCase() || 'TR', locked: [...locked].sort(), excluded: [...excluded].sort(),
    // Only assumptions inside the current trip are submitted; others stay in the editor.
    manualAssumptions: Object.entries(assumptions).filter(([date]) => date >= startDate && date <= endDate)
      .sort(([a], [b]) => a.localeCompare(b)).map(([date, value]) => ({ date, conditions: conditionsPayload(value) })),
  }
  if (includeCatalog && categories.length) input.catalogCategories = [...categories].sort()
  return input
}
