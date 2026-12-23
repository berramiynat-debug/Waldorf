export const MAX_FIBERS = 100
const HUNDRED_PERCENT = 10000

function hundredths(value) {
  if (typeof value === 'string' && !/^\d+(?:\.\d{1,2})?$/.test(value.trim())) return null
  if (typeof value !== 'number' && typeof value !== 'string') return null
  const number = Number(value)
  return Number.isFinite(number) && number > 0 && number <= 100 &&
    Number(number.toFixed(2)) === number ? Math.round(number * 100) : null
}

export function blendTotal(rows) {
  return rows.reduce((sum, { pct }) => sum + (hundredths(pct) ?? 0), 0) / 100
}

/** The share still missing from 100%, without binary rounding noise such as 91.96000000000001. */
export function remainingShare(rows) {
  return String(Math.max(0, HUNDRED_PERCENT - Math.round(blendTotal(rows) * 100)) / 100)
}

export function checkBlend(rows, permitted) {
  const ids = new Set(rows.map(row => row.fiberId))
  if (!rows.length || rows.length > MAX_FIBERS) return 'Add between 1 and 100 fibers.'
  if (ids.size !== rows.length) return 'Each fiber can appear once.'
  if (permitted && rows.some(row => !permitted.has(row.fiberId))) return 'Replace fibers outside the permitted library.'
  if (rows.some(row => hundredths(row.pct) === null)) return 'Use percentages greater than zero with up to two decimal places.'
  if (blendTotal(rows) !== 100) return 'The total must equal 100%.'
  return ''
}

export function matchesCatalogBlend(rows, original) {
  if (rows.length !== original.length || checkBlend(rows)) return false
  const percentages = new Map(original.map(row => [row.fiberId, hundredths(row.pct)]))
  return rows.every(row => percentages.get(row.fiberId) === hundredths(row.pct))
}

export function normalizeBlend(rows) {
  const weights = rows.map(row => hundredths(row.pct))
  if (weights.some(weight => weight === null)) throw new RangeError('Normalization requires positive weights with up to two decimal places.')
  const locked = rows.reduce((total, row, index) => total + (row.locked ? weights[index] : 0), 0)
  const remaining = HUNDRED_PERCENT - locked
  const unlocked = rows.flatMap((row, index) => row.locked ? [] : [index])
  if (remaining <= 0 || !unlocked.length) throw new RangeError('Leave a positive share of the total for unlocked fibers.')
  const total = unlocked.reduce((sum, index) => sum + weights[index], 0)
  const allocation = unlocked.map(index => {
    const numerator = weights[index] * remaining
    return { index, points: Math.floor(numerator / total), remainder: numerator % total }
  })
  const unallocated = remaining - allocation.reduce((sum, row) => sum + row.points, 0)
  allocation.sort((a, b) => b.remainder - a.remainder || a.index - b.index)
  for (let index = 0; index < unallocated; index += 1) allocation[index].points += 1
  if (allocation.some(row => row.points === 0)) throw new RangeError('The unlocked share is too small to keep each fiber above zero.')
  const byIndex = new Map(allocation.map(row => [row.index, row.points]))
  return rows.map((row, index) => row.locked ? row : { ...row, pct: String(byIndex.get(index) / 100) })
}

export function moveFiber(rows, from, to) {
  if (from < 0 || from >= rows.length || to < 0 || to >= rows.length || from === to) return rows
  const next = rows.slice()
  const [row] = next.splice(from, 1)
  next.splice(to, 0, row)
  return next
}
