import { describe, expect, test } from 'vitest'
import { addDays, dateRange, hoursInLocalDay, isIsoDate, isValidTimeZone, localDate, localWallToUtc } from '../domain/time.js'
import { normalizeForecast, planForecastWindow, summarizeDay, weatherLabel } from '../domain/forecast.js'
import { assessConditions, fiberProfile, layerSuggestions, resolvePreferences, scoreFabric } from '../domain/comfort.js'
import { productFabric, rankProducts, shellComposition, slotForCategory, specFabric } from '../domain/garments.js'
import { conditions, syntheticProduct, syntheticWeather } from './fixtures.js'

describe('time semantics (K1)', () => {
  test('validates IANA zones and ISO dates', () => {
    expect(isValidTimeZone('Europe/Istanbul')).toBe(true)
    expect(isValidTimeZone('Mars/Olympus')).toBe(false)
    expect(isIsoDate('2026-02-29')).toBe(false)
    expect(isIsoDate('2028-02-29')).toBe(true)
    expect(isIsoDate('2026-1-1')).toBe(false)
  })

  test('local day does not shift through UTC', () => {
    // 23:30 local in Istanbul (UTC+3) is 20:30 UTC on the same date; 01:00 local is the previous UTC day.
    expect(localWallToUtc('2026-12-16T01:00', 'Europe/Istanbul').toISOString()).toBe('2026-12-15T22:00:00.000Z')
    expect(localDate(new Date('2026-12-15T22:00:00Z'), 'Europe/Istanbul')).toBe('2026-12-16')
    expect(localDate(new Date('2026-12-15T22:00:00Z'), 'America/New_York')).toBe('2026-12-15')
  })

  test('DST days have 23 and 25 hours; gaps resolve forward, overlaps to the first instant', () => {
    expect(hoursInLocalDay('2026-03-29', 'Europe/Berlin')).toBe(23)
    expect(hoursInLocalDay('2026-10-25', 'Europe/Berlin')).toBe(25)
    expect(hoursInLocalDay('2026-12-16', 'Europe/Istanbul')).toBe(24)
    expect(localWallToUtc('2026-03-29T02:30', 'Europe/Berlin').toISOString()).toBe('2026-03-29T01:30:00.000Z')
    expect(localWallToUtc('2026-10-25T02:30', 'Europe/Berlin').toISOString()).toBe('2026-10-25T00:30:00.000Z')
    expect(localWallToUtc('2026-11-01T01:30', 'America/New_York').toISOString()).toBe('2026-11-01T05:30:00.000Z')
  })

  test('inclusive ranges and invalid order', () => {
    expect(dateRange('2026-12-30', '2027-01-02')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'])
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(() => dateRange('2026-12-02', '2026-12-01')).toThrow(RangeError)
  })
})

describe('forecast normalization (K1)', () => {
  test('daily summaries use valid samples, flag gaps and keep gaps null', () => {
    const temps = Array.from({ length: 24 }, (_, hour) => hour)
    temps[5] = null
    const rain = Array(24).fill(0.5)
    rain[6] = null
    const result = normalizeForecast(syntheticWeather({ hourly: { temperature_2m: temps, precipitation: rain } }),
      { now: new Date('2026-12-15T09:30:00Z') })
    const [day] = result.daily
    expect(day).toMatchObject({ date: '2026-12-16', expectedHours: 24, sampleCount: 23, complete: false,
      temperatureMinC: 0, temperatureMaxC: 23, precipitationTotalMm: 11.5, precipitationComplete: false,
      precipitationProbabilityMaxPct: null })
    expect(result.hourly[5].temperatureC).toBeNull()
    expect(result.hourly[0]).toMatchObject({ time: '2026-12-16T00:00', utc: '2026-12-15T21:00:00.000Z' })
    expect(result.stale).toBe(false)
    expect(result.precipitationProbabilityAvailable).toBe(false)
    expect(result.complete).toBe(false)
  })

  test('precipitation probability keeps the daily maximum and leaves missing hours unknown', () => {
    const chance = Array(24).fill(10)
    chance[4] = null
    chance[18] = 80
    const result = normalizeForecast(syntheticWeather({ hourly: { precipitation_probability: chance } }))
    expect(result.precipitationProbabilityAvailable).toBe(true)
    expect(result.daily[0].precipitationProbabilityMaxPct).toBe(80)
    expect(result.hourly[4].precipitationProbabilityPct).toBeNull()
  })

  test('labels cloud cover codes 0 to 3 as separate WMO conditions', () => {
    expect([0, 1, 2, 3].map(weatherLabel)).toEqual(['Clear sky', 'Mainly clear', 'Partly cloudy', 'Overcast'])
    expect(weatherLabel(4)).toBeNull()
    expect(weatherLabel(null)).toBeNull()
  })

  test('converts provider units explicitly', () => {
    const result = normalizeForecast(syntheticWeather({
      units: { temperature_2m: '°F', wind_speed_10m: 'm/s', precipitation: 'inch' },
      hourly: { temperature_2m: Array(24).fill(212), wind_speed_10m: Array(24).fill(10), precipitation: Array(24).fill(1) },
    }))
    expect(result.hourly[0]).toMatchObject({ temperatureC: 100, windKmh: 36, precipitationMm: 25.4 })
    expect(() => normalizeForecast(syntheticWeather({ units: { wind_speed_10m: 'furlongs' } }))).toThrow(/Unsupported wind/)
  })

  test('stale after freshUntil; requested dates beyond data are uncovered', () => {
    const result = normalizeForecast(syntheticWeather(), {
      now: new Date('2026-12-15T10:00:00Z'), requestedDates: ['2026-12-16', '2026-12-17'] })
    expect(result.stale).toBe(true)
    expect(result.coveredDates).toEqual(['2026-12-16'])
    expect(result.uncoveredDates).toEqual(['2026-12-17'])
  })

  test('summarizes a 23-hour DST day as complete with 23 samples', () => {
    const hours = Array.from({ length: 23 }, () => ({ temperatureC: 5, humidityPct: 50, windKmh: 3, precipitationMm: 0,
      precipitationProbabilityPct: null, weatherCode: 3 }))
    expect(summarizeDay('2026-03-29', hours, 'Europe/Berlin')).toMatchObject({ expectedHours: 23, complete: true })
  })

  test('rejects disambiguation and malformed payloads', () => {
    expect(() => normalizeForecast({ scenarioType: 'disambiguation', locations: [] })).toThrow()
  })

  test('splits a trip into past, forecastable and out-of-horizon dates', () => {
    expect(planForecastWindow({ startDate: '2026-12-14', endDate: '2026-12-31', today: '2026-12-15', horizonDays: 16 }))
      .toMatchObject({ past: ['2026-12-14'], forecastable: dateRange('2026-12-15', '2026-12-30'), beyond: ['2026-12-31'] })
  })
})

describe('comfort heuristic (K2)', () => {
  const wool = { composition: [{ fiberId: 'wool', pct: 100 }] }
  const linen = { composition: [{ fiberId: 'linen', pct: 100 }] }

  test('cold and heat stress use the documented band', () => {
    const cold = assessConditions({ temperatureMinC: 3, temperatureMaxC: 10 })
    expect(cold).toMatchObject({ known: true, cold: 1, heat: 0 })
    const neutral = assessConditions({ temperatureMinC: 18, temperatureMaxC: 24 })
    expect(neutral).toMatchObject({ cold: 0, heat: 0, flags: [] })
    const hot = assessConditions({ temperatureMinC: 25, temperatureMaxC: 30 })
    expect(hot.heat).toBe(0.5)
    expect(assessConditions({ temperatureMinC: null, temperatureMaxC: 3 }).known).toBe(false)
    expect(() => assessConditions({ temperatureMinC: 5, temperatureMaxC: 2 })).toThrow(RangeError)
  })

  test('preferences shift the band; activity raises effective temperature', () => {
    expect(resolvePreferences({ sensitivity: 'runs-cold' })).toMatchObject({ lowerC: 20, upperC: 26 })
    expect(assessConditions({ temperatureMinC: 14, temperatureMaxC: 16 }, { activity: 'active' }).effectiveMinC).toBe(18)
    expect(() => resolvePreferences({ comfortLowerC: 25, comfortUpperC: 20 })).toThrow(RangeError)
  })

  test('ideal warmth and the warmer fabric advantage are monotonic as temperature drops', () => {
    const thermal = (fabric, temp) => scoreFabric(fabric, assessConditions({ temperatureMinC: temp, temperatureMaxC: temp })).criteria[0]
    let ideal = -Infinity
    let advantage = -Infinity
    for (const temp of [40, 30, 24, 21, 18, 15, 8, 0, -10]) {
      const woolRow = thermal(wool, temp)
      const linenRow = thermal(linen, temp)
      expect(woolRow.detail.idealWarmth).toBeGreaterThanOrEqual(ideal)
      expect(woolRow.score - linenRow.score).toBeGreaterThanOrEqual(advantage - 1e-9)
      ideal = woolRow.detail.idealWarmth
      advantage = woolRow.score - linenRow.score
    }
    // Inside the comfort band the ideal is neutral; at full cold or heat stress it saturates.
    expect(thermal(wool, 21).detail.idealWarmth).toBe(0.5)
    expect(thermal(wool, -20).detail.idealWarmth).toBe(1)
    expect(thermal(wool, 45).detail.idealWarmth).toBe(0)
  })

  test('explicit numeric expectations for thermal and moisture', () => {
    const cold = scoreFabric(wool, assessConditions(conditions.cold))
    // cold stress 1 => ideal warmth 1; wool warmth 0.9 => thermal 0.9
    expect(cold.criteria[0]).toMatchObject({ key: 'thermal', score: 0.9, status: 'estimated' })
    expect(cold).toMatchObject({ score: 90, coverage: 1, rankValue: 90, confidence: 'high' })
    const hot = scoreFabric(linen, assessConditions(conditions.hot))
    // heat stress 1 => ideal 0; linen 0.15 => thermal 0.85; moisture 1 => (0.5*0.85+0.3*1)/0.8 = 90.6
    expect(hot.criteria.map(row => [row.key, row.score])).toEqual([['thermal', 0.85], ['moisture', 1]])
    expect(hot.score).toBe(90.6)
  })

  test('rain and wind are unknown without evidence, lowering coverage, never imputed', () => {
    const result = scoreFabric({ composition: [{ fiberId: 'polyester', pct: 100 }] }, assessConditions(conditions.rainyCool))
    const rain = result.criteria.find(row => row.key === 'rain')
    const wind = result.criteria.find(row => row.key === 'wind')
    expect(rain).toMatchObject({ score: null, status: 'unknown' })
    expect(wind).toMatchObject({ score: null, status: 'unknown' })
    // Required: thermal 0.5 + moisture 0.3 (damp cold) + rain 0.2 + wind 0.1; known: thermal + moisture.
    expect(result.coverage).toBe(0.727)
    expect(result.rankValue).toBeCloseTo(result.score * result.coverage, 1)
    expect(result.notes.join(' ')).toMatch(/water resistance/)
    const evidenced = scoreFabric({ composition: [{ fiberId: 'polyester', pct: 100 }],
      waterResistance: { value: true, status: 'measured' } }, assessConditions(conditions.rainyCool))
    expect(evidenced.criteria.find(row => row.key === 'rain')).toMatchObject({ score: 1, status: 'measured' })
  })

  test('unknown composition and unknown fibers are unrankable or reduce known share', () => {
    expect(scoreFabric({ composition: null }, assessConditions(conditions.mild))).toMatchObject({
      score: null, rankValue: null, confidence: 'unrankable' })
    expect(fiberProfile([{ fiberId: 'mystery', pct: 60 }, { fiberId: 'wool', pct: 40 }])).toMatchObject({
      knownShare: 0.4, unknownFibers: ['mystery'] })
    expect(scoreFabric({ composition: [{ fiberId: 'mystery', pct: 60 }, { fiberId: 'wool', pct: 40 }] },
      assessConditions(conditions.cold)).confidence).toBe('unrankable')
  })

  test('user-entered GSM counts only with a status; pile adds documented warmth', () => {
    const light = scoreFabric({ ...specFabric({ composition: wool.composition, structure: 'plain', targetGsm: 80 }) },
      assessConditions(conditions.cold))
    expect(light.criteria[0].detail.fabricWarmth).toBe(0.45)
    expect(light.criteria[0].basis.join()).toMatch(/user_entered/)
    const noStatus = scoreFabric({ composition: wool.composition, gsm: 80 }, assessConditions(conditions.cold))
    expect(noStatus.criteria[0].detail.fabricWarmth).toBe(0.9)
    const pile = scoreFabric({ composition: [{ fiberId: 'cotton', pct: 100 }], structure: 'pile' }, assessConditions(conditions.cold))
    expect(pile.criteria[0].detail.fabricWarmth).toBe(0.45)
  })

  test('identical input is repeatable; extremes stay bounded', () => {
    const a = scoreFabric(wool, assessConditions({ temperatureMinC: -60, temperatureMaxC: 60, windMaxKmh: 200 }))
    const b = scoreFabric(wool, assessConditions({ temperatureMinC: -60, temperatureMaxC: 60, windMaxKmh: 200 }))
    expect(a).toEqual(b)
    expect(a.score).toBeGreaterThanOrEqual(0)
    expect(a.score).toBeLessThanOrEqual(100)
  })

  test('layer rules for cold, heat, swing, rain and wind', () => {
    const rules = assess => layerSuggestions(assessConditions(assess)).map(row => row.rule)
    expect(rules(conditions.cold)).toContain('cold')
    expect(rules(conditions.hot)).toEqual(expect.arrayContaining(['hot', 'humid']))
    expect(rules({ temperatureMinC: 8, temperatureMaxC: 31 })).toContain('swing')
    expect(rules(conditions.rainyCool)).toEqual(expect.arrayContaining(['rain', 'wind']))
    expect(rules(conditions.mild)).toEqual(['comfortable'])
    expect(assessConditions(conditions.rainyCool, { exposure: 'indoor' }).flags).not.toContain('wet')
  })
})

describe('garment mapping and ranking (K3)', () => {
  test('maps documented categories, excludes others, never guesses', () => {
    expect(slotForCategory('outerwear_coat').slot).toBe('outer')
    expect(slotForCategory('dresses').slot).toBe('onepiece')
    expect(slotForCategory('swimwear')).toMatchObject({ slot: null })
    expect(slotForCategory('mystery_cat').slot).toBeNull()
    expect(slotForCategory(null).slot).toBeNull()
  })

  test('shell composition requires exactly one complete shell part', () => {
    expect(shellComposition(syntheticProduct({ parts: [{ part: 'lining', composition: [{ fiberId: 'silk', pct: 100 }] }] }))).toBeNull()
    expect(shellComposition(syntheticProduct({ composition: [{ fiberId: 'cotton', pct: 60 }] }))).toBeNull()
    expect(shellComposition(syntheticProduct({ parts: [{ part: 'shell', composition: null }] }))).toBeNull()
    const product = syntheticProduct({ parts: [{ part: 'shell', composition: [{ fiberId: 'wool', pct: 70 }, { fiberId: 'nylon', pct: 30 }] },
      { part: 'lining', composition: [{ fiberId: 'viscose', pct: 100 }] }] })
    expect(productFabric(product).composition).toEqual([{ fiberId: 'wool', pct: 70 }, { fiberId: 'nylon', pct: 30 }])
  })

  test('ranks deterministically, dedupes IDs, keeps archival nulls and separates unrankable', () => {
    const woolCoat = syntheticProduct({ id: 'a'.repeat(24), category: 'outerwear_coat', composition: [{ fiberId: 'wool', pct: 100 }] })
    const twinA = syntheticProduct({ id: 'b'.repeat(24), category: 'outerwear_coat', composition: [{ fiberId: 'acrylic', pct: 100 }] })
    const twinB = syntheticProduct({ id: 'c'.repeat(24), category: 'outerwear_coat', composition: [{ fiberId: 'acrylic', pct: 100 }] })
    const unknown = syntheticProduct({ id: 'd'.repeat(24), parts: [] })
    const shorts = syntheticProduct({ id: 'e'.repeat(24), category: 'shorts', composition: [{ fiberId: 'wool', pct: 100 }] })
    const { ranked, unrankable } = rankProducts([twinB, unknown, woolCoat, twinA, woolCoat, shorts], conditions.cold, {})
    expect(ranked.map(row => row.product.id)).toEqual(['a'.repeat(24), 'b'.repeat(24), 'c'.repeat(24), 'e'.repeat(24)])
    expect(ranked.at(-1).exposedInCold).toBe(true)
    expect(unrankable.map(row => row.product.id)).toEqual(['d'.repeat(24)])
    expect(ranked[0].product).toMatchObject({ availabilityStatus: 'archival', imageUrl: null, colorHex: null })
  })
})
