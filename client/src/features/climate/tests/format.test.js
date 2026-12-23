import { describe, expect, test } from 'vitest'
import { addDays, capsuleExport, citySearchDates, compositionTotal, dayLabel, formatInstant, isIsoDate, linePath, measure, niceRange, todayIn, wallHour, windValue } from '../format.js'
import { conditionsError, emptyConditions, makeInput, toApiLocation } from '../input.js'

describe('climate client helpers', () => {
  test('wall times are shown from their text, not reinterpreted in the browser zone', () => {
    expect(wallHour('2026-12-16T23:00')).toBe('23:00')
    expect(wallHour('bad')).toBe('—')
    expect(dayLabel('2026-12-16')).toBe('Wed 16 Dec')
  })

  test('an instant reads as a date in the zone of the place', () => {
    expect(formatInstant('2026-12-23T09:59:35.201Z', 'Europe/Istanbul')).toMatch(/^23 Dec 2026, 12:59 /)
    expect(formatInstant('bad')).toBe('unknown time')
  })

  test('a city search asks for today and tomorrow, so either calendar day of the city is covered', () => {
    const { startDate, endDate } = citySearchDates()
    expect(startDate).toBe(todayIn())
    expect(endDate).toBe(addDays(startDate, 1))
  })

  test('units and missing values', () => {
    expect(windValue(36, 'm/s')).toBe(10)
    expect(windValue(12.34, 'km/h')).toBe(12.3)
    expect(windValue(null, 'km/h')).toBeNull()
    expect(measure(null, '°C')).toBe('n/a')
    expect(measure(4.26, 'mm')).toBe('4.3 mm')
  })

  test('chart paths break at gaps instead of drawing zeros', () => {
    expect(linePath([0, 10, null, 10], { width: 30, height: 10, min: 0, max: 10 })).toBe('M0 10L10 0M30 0')
    expect(linePath([], { width: 30, height: 10, min: 0, max: 10 })).toBe('')
    expect(niceRange([null, 2, 5])).toEqual({ min: 1, max: 6 })
    expect(niceRange([null])).toBeNull()
  })

  test('inclusive dates and composition totals', () => {
    expect(isIsoDate('2026-12-30')).toBe(true)
    expect(isIsoDate('2026-02-30')).toBe(false)
    expect(isIsoDate('2026-1')).toBe(false) // partial value while typing
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01')
    expect(compositionTotal([{ pct: 33.33 }, { pct: 66.67 }])).toBe(100)
  })

  test('export carries attribution and archival notice', () => {
    const text = JSON.parse(capsuleExport({ input: { limit: 3 } }))
    expect(text.notice).toMatch(/Open-Meteo/)
    expect(text.notice).toMatch(/not current/)
  })
})

describe('Travel Capsule request builder', () => {
  const state = {
    destination: { label: 'Synthetic City', coordinates: { latitude: 41.01, longitude: 28.99 }, timezone: 'UTC' },
    startDate: '2026-12-16', endDate: '2026-12-18', limit: 4, includeCatalog: true, market: ' tr ', categories: ['trousers', 'dresses'],
    preferences: { exposure: 'outdoor', comfortLowerC: 18, activity: 'rest', comfortUpperC: 24, sensitivity: 'neutral' },
    locked: ['b', 'a'], excluded: [],
    assumptions: { '2026-12-18': { temperatureMinC: '2', temperatureMaxC: '6', humidityMeanPct: '', windMaxKmh: '', precipitationTotalMm: '' },
      '2026-12-30': { temperatureMinC: '1', temperatureMaxC: '3', humidityMeanPct: '', windMaxKmh: '', precipitationTotalMm: '' } },
  }

  test('normalizes order, market and assumptions outside the trip', () => {
    const input = makeInput(state)
    expect(input.market).toBe('TR')
    expect(input.locked).toEqual(['a', 'b'])
    expect(input.catalogCategories).toEqual(['dresses', 'trousers'])
    expect(Object.keys(input.preferences)).toEqual(['comfortLowerC', 'comfortUpperC', 'sensitivity', 'activity', 'exposure'])
    expect(input.manualAssumptions).toEqual([{ date: '2026-12-18', conditions: { temperatureMinC: 2, temperatureMaxC: 6,
      humidityMeanPct: null, windMaxKmh: null, precipitationTotalMm: null } }])
  })

  test('a reopened saved plan compares equal to its rebuilt state (no false "inputs changed")', () => {
    // What the server stores: Zod key order, empty preferences, assumptions as numbers/null.
    const stored = { destination: { coordinates: { latitude: 41.01, longitude: 28.99 }, timezone: 'UTC', label: 'Synthetic City' },
      startDate: '2026-12-16', endDate: '2026-12-18', limit: 4, preferences: {}, includeCatalog: false, market: 'TR', locked: [], excluded: [],
      manualAssumptions: [{ date: '2026-12-18', conditions: { temperatureMinC: 2, temperatureMaxC: 6, humidityMeanPct: null, windMaxKmh: null, precipitationTotalMm: null } }] }
    const defaults = { comfortLowerC: 18, comfortUpperC: 24, sensitivity: 'neutral', activity: 'rest', exposure: 'outdoor' }
    const restore = input => ({ destination: input.destination, startDate: input.startDate, endDate: input.endDate, limit: input.limit,
      preferences: { ...defaults, ...input.preferences }, includeCatalog: input.includeCatalog, market: input.market,
      categories: input.catalogCategories ?? [], locked: input.locked, excluded: input.excluded,
      assumptions: Object.fromEntries(input.manualAssumptions.map(row => [row.date, { ...emptyConditions,
        ...Object.fromEntries(Object.entries(row.conditions).map(([key, value]) => [key, value ?? ''])) }])) })
    const reopened = restore(stored)
    // The page's state after reopening, with the user's untouched preference object in a different key order.
    const current = { ...reopened, preferences: { exposure: 'outdoor', activity: 'rest', sensitivity: 'neutral', comfortUpperC: 24, comfortLowerC: 18 } }
    expect(JSON.stringify(makeInput(current))).toBe(JSON.stringify(makeInput(reopened)))
    expect(JSON.stringify(makeInput({ ...current, limit: 5 }))).not.toBe(JSON.stringify(makeInput(reopened)))
  })

  test('assumptions start empty and must be entered; ranges are validated', () => {
    expect(conditionsError(emptyConditions)).toBe('Enter minimum and maximum temperatures.')
    expect(conditionsError({ ...emptyConditions, temperatureMinC: '5', temperatureMaxC: '2' })).toMatch(/not be below/)
    expect(conditionsError({ ...emptyConditions, temperatureMinC: '0', temperatureMaxC: '4', humidityMeanPct: '120' })).toMatch(/Humidity/)
    expect(conditionsError({ ...emptyConditions, temperatureMinC: '0', temperatureMaxC: '4' })).toBeNull()
    expect(toApiLocation({ city: 'Paris' })).toEqual({ city: 'Paris' })
  })
})
