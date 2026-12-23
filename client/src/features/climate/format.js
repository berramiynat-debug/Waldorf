// Pure display helpers. Forecast times arrive as local wall times ("2026-12-16T13:00") in the forecast's
// own timezone, so they are formatted from their text and never re-interpreted in the browser's zone.

export function wallHour(time) {
  return typeof time === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(time) ? time.slice(11, 16) : '—'
}

const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
export function dayLabel(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '')) return '—'
  return weekday.format(new Date(date + 'T12:00:00Z'))
}

export function formatInstant(iso, timeZone) {
  if (!iso) return 'unknown time'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return 'unknown time'
  try {
    return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
      timeZone: timeZone || undefined, timeZoneName: 'short' }).format(date)
  } catch {
    return date.toISOString()
  }
}

export function windValue(kmh, unit) {
  if (!Number.isFinite(kmh)) return null
  return unit === 'm/s' ? Math.round((kmh / 3.6) * 10) / 10 : Math.round(kmh * 10) / 10
}

export function measure(value, unit, digits = 1) {
  if (!Number.isFinite(value)) return 'n/a'
  const factor = 10 ** digits
  return `${Math.round(value * factor) / factor} ${unit}`
}

export function percent(value) {
  return Number.isFinite(value) ? `${Math.round(value * 100)}%` : 'n/a'
}

/** A complete, real calendar date (date inputs report partial values while the user types). */
export function isIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? '')) return false
  const time = Date.parse(value + 'T00:00:00Z')
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value
}

export function todayIn(timeZone) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: timeZone || undefined, year: 'numeric', month: '2-digit', day: '2-digit' })
      .format(new Date())
  } catch {
    return new Date().toISOString().slice(0, 10)
  }
}

export function addDays(date, count) {
  const time = Date.parse(date + 'T00:00:00Z')
  return Number.isNaN(time) ? date : new Date(time + count * 86_400_000).toISOString().slice(0, 10)
}

/** Dates for a city search. The city may already be on the next calendar day, or this browser may lag behind UTC. */
export function citySearchDates() {
  const startDate = todayIn()
  return { startDate, endDate: addDays(startDate, 1) }
}

/** Builds chart geometry with explicit gaps where values are null. */
export function linePath(values, { width, height, min, max }) {
  if (!values.length || !(max > min)) return ''
  const step = values.length > 1 ? width / (values.length - 1) : 0
  let path = ''
  let drawing = false
  values.forEach((value, index) => {
    if (!Number.isFinite(value)) {
      drawing = false
      return
    }
    const x = Math.round(index * step * 10) / 10
    const y = Math.round((height - ((value - min) / (max - min)) * height) * 10) / 10
    path += (drawing ? 'L' : 'M') + x + ' ' + y
    drawing = true
  })
  return path
}

export function niceRange(values, pad = 1) {
  const valid = values.filter(Number.isFinite)
  if (!valid.length) return null
  const min = Math.floor(Math.min(...valid) - pad)
  const max = Math.ceil(Math.max(...valid) + pad)
  return { min, max: max === min ? min + 1 : max }
}

export function compositionTotal(rows) {
  return rows.reduce((sum, row) => sum + (Number.isFinite(row.pct) ? Math.round(row.pct * 100) : 0), 0) / 100
}

const slotNames = { top: 'Top', mid: 'Mid layer', bottom: 'Bottom', onepiece: 'One-piece', outer: 'Outer layer', base: 'Base layer',
  'rain-protection': 'Rain protection' }
export const slotLabel = slot => slotNames[slot] ?? slot

export function capsuleExport(plan) {
  return JSON.stringify({ exportedAt: new Date().toISOString(), kind: 'waldorf-travel-capsule', ...plan,
    notice: 'Heuristic packing suggestion. Archived catalogue records; prices and availability are not current. Weather by Open-Meteo.com (CC BY 4.0).' }, null, 2)
}
