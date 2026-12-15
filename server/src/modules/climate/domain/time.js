// Calendar helpers that never derive a local day from a UTC date.
// All conversions use the IANA timezone returned with the forecast.

const DAY_MS = 86_400_000
const isoDate = /^(\d{4})-(\d{2})-(\d{2})$/
const wallTime = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/

export function isValidTimeZone(value) {
  if (typeof value !== 'string' || !value || value.length > 64) return false
  try {
    new Intl.DateTimeFormat('en', { timeZone: value })
    return true
  } catch {
    return false
  }
}

export function isIsoDate(value) {
  const match = isoDate.exec(value ?? '')
  if (!match) return false
  const date = new Date(Date.UTC(+match[1], +match[2] - 1, +match[3]))
  return date.toISOString().slice(0, 10) === value
}

const formatters = new Map()
function partsFormatter(timeZone) {
  if (!formatters.has(timeZone)) {
    if (formatters.size > 64) formatters.clear()
    formatters.set(timeZone, new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    }))
  }
  return formatters.get(timeZone)
}

function zonedParts(instant, timeZone) {
  const values = {}
  for (const part of partsFormatter(timeZone).formatToParts(instant)) values[part.type] = part.value
  return { year: +values.year, month: +values.month, day: +values.day, hour: +values.hour % 24,
    minute: +values.minute, second: +values.second }
}

/** Offset of the zone from UTC at an instant, in milliseconds. */
export function zoneOffsetMs(instant, timeZone) {
  const p = zonedParts(instant, timeZone)
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000
}

/**
 * Converts a local wall time such as 2026-03-29T02:00 into a UTC instant.
 * Nonexistent spring-forward times resolve forward; ambiguous fall-back times use the first occurrence.
 */
export function localWallToUtc(value, timeZone) {
  const match = wallTime.exec(value ?? '')
  if (!match) throw new TypeError('Expected a local wall time YYYY-MM-DDTHH:mm.')
  const guess = Date.UTC(+match[1], +match[2] - 1, +match[3], +match[4], +match[5], +(match[6] ?? 0))
  const target = `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}`
  const before = zoneOffsetMs(new Date(guess - DAY_MS / 2), timeZone)
  const after = zoneOffsetMs(new Date(guess + DAY_MS / 2), timeZone)
  const valid = [guess - before, guess - after].filter(time => zoneWall(new Date(time), timeZone) === target)
  if (valid.length) return new Date(Math.min(...valid))
  // The wall time falls inside a spring-forward gap: the pre-transition offset lands just after the gap.
  return new Date(guess - before)
}
function zoneWall(instant, timeZone) {
  const p = zonedParts(instant, timeZone)
  const pad = value => String(value).padStart(2, '0')
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`
}

/** Calendar date of an instant in a timezone. */
export function localDate(instant, timeZone) {
  const p = zonedParts(instant, timeZone)
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`
}

export function addDays(date, count) {
  if (!isIsoDate(date)) throw new TypeError('Expected YYYY-MM-DD.')
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d) + count * DAY_MS).toISOString().slice(0, 10)
}

export function daysBetween(start, end) {
  return Math.round((Date.parse(end + 'T00:00:00Z') - Date.parse(start + 'T00:00:00Z')) / DAY_MS)
}

/** Inclusive list of calendar dates. */
export function dateRange(start, end, max = 400) {
  const span = daysBetween(start, end)
  if (span < 0) throw new RangeError('The end date precedes the start date.')
  if (span + 1 > max) throw new RangeError('The date range is too long.')
  return Array.from({ length: span + 1 }, (_, index) => addDays(start, index))
}

/** Number of real hours in a local calendar day: 23, 24 or 25 around DST changes. */
export function hoursInLocalDay(date, timeZone) {
  const start = localWallToUtc(date + 'T00:00', timeZone)
  const next = localWallToUtc(addDays(date, 1) + 'T00:00', timeZone)
  return Math.round((next - start) / 3_600_000)
}
