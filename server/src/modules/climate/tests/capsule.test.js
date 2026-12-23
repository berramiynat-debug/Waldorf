import { describe, expect, test } from 'vitest'
import { buildCapsule, CapsuleInputError, dayNeeds } from '../domain/capsule.js'
import { assessConditions, layerSuggestions } from '../domain/comfort.js'
import { sliceForecastDates } from '../services/forecast.js'
import { conditions, syntheticProduct, syntheticWeather } from './fixtures.js'

describe('advice and packing use the same layering thresholds', () => {
  test('layer text and capsule needs agree across a temperature sweep', () => {
    for (let temp = -20; temp <= 30; temp += 0.5) {
      const assessment = assessConditions({ temperatureMinC: temp, temperatureMaxC: temp + 4 })
      const needs = dayNeeds(assessment)
      const rules = layerSuggestions(assessment).map(row => row.rule)
      expect(needs.includes('base'), `base at ${temp}`).toBe(rules.includes('cold'))
      expect(needs.includes('outer'), `outer at ${temp}`).toBe(rules.includes('cold') || rules.includes('cool-outer'))
      expect(needs.includes('mid'), `mid at ${temp}`).toBe(rules.some(rule => ['cold', 'cool-outer', 'cool'].includes(rule)))
    }
  })

  test('precipitation probability only counts when supplied; missing stays unknown, not dry', () => {
    const base = { temperatureMinC: 15, temperatureMaxC: 20, precipitationTotalMm: 0 }
    expect(assessConditions({ ...base, precipitationProbabilityMaxPct: 70 }).wet).toBe(true)
    expect(assessConditions({ ...base, precipitationProbabilityMaxPct: 40 }).wet).toBe(false)
    expect(assessConditions({ ...base, precipitationProbabilityMaxPct: null }).wet).toBe(false)
    // With neither amount nor probability, precipitation is reported missing rather than assumed dry.
    expect(assessConditions({ temperatureMinC: 15, temperatureMaxC: 20 }).missing).toContain('precipitation')
  })
})

describe('canonical forecast window', () => {
  test('slices every hourly series to the requested local dates and keeps alignment', () => {
    const weather = syntheticWeather({ startDate: '2026-12-16', days: 3,
      hourly: { temperature_2m: Array.from({ length: 72 }, (_, index) => index) } })
    const sliced = sliceForecastDates(weather, ['2026-12-17'])
    expect(sliced.weather.hourly.time).toHaveLength(24)
    expect(sliced.weather.hourly.time[0]).toBe('2026-12-17T00:00')
    expect(sliced.weather.hourly.temperature_2m[0]).toBe(24)
    expect(sliced.weather.hourly.precipitation).toHaveLength(24)
    expect(weather.weather.hourly.time).toHaveLength(72) // input is not mutated
  })
})

const hex = (char) => char.repeat(24)
const wardrobe = () => [
  syntheticProduct({ id: hex('1'), category: 'tshirt_polo', composition: [{ fiberId: 'cotton', pct: 100 }], origin: 'wardrobe' }),
  syntheticProduct({ id: hex('2'), category: 'sweater_cardigan', composition: [{ fiberId: 'wool', pct: 100 }], origin: 'wardrobe' }),
  syntheticProduct({ id: hex('3'), category: 'trousers', composition: [{ fiberId: 'wool', pct: 80 }, { fiberId: 'polyester', pct: 20 }], origin: 'wardrobe' }),
  syntheticProduct({ id: hex('4'), category: 'outerwear_coat', composition: [{ fiberId: 'wool', pct: 100 }], origin: 'wardrobe' }),
  syntheticProduct({ id: hex('5'), category: 'shorts', composition: [{ fiberId: 'linen', pct: 100 }], origin: 'wardrobe' }),
  syntheticProduct({ id: hex('6'), category: 'shirt_blouse', composition: [{ fiberId: 'linen', pct: 100 }], origin: 'wardrobe' }),
  syntheticProduct({ id: hex('7'), category: 'swimwear', composition: [{ fiberId: 'nylon', pct: 100 }], origin: 'wardrobe' }),
]
const day = (date, cond, source = 'forecast') => ({ date, conditions: cond, source })

describe('travel capsule (K4)', () => {
  test('daily needs follow the documented thresholds', () => {
    expect(dayNeeds(assessConditions(conditions.mild))).toEqual(['top', 'bottom'])
    expect(dayNeeds(assessConditions(conditions.cold))).toEqual(['top', 'bottom', 'mid', 'outer', 'base'])
    expect(dayNeeds(assessConditions(conditions.rainyCool))).toEqual(['top', 'bottom', 'mid', 'outer', 'base', 'rain-protection'])
    expect(dayNeeds({ known: false })).toEqual(['top', 'bottom'])
  })

  test('one cold day: greedy picks by marginal weight with stable ties, never exceeds limit', () => {
    const result = buildCapsule({ days: [day('2026-12-16', conditions.cold)], candidates: wardrobe(), limit: 4 })
    expect(result.capsule.map(item => item.id)).toEqual([hex('1'), hex('3'), hex('2'), hex('4')])
    expect(result.capsule.length).toBeLessThanOrEqual(4)
    expect(result.days[0].outfit).toEqual({ top: hex('1'), bottom: hex('3'), mid: hex('2'), outer: hex('4') })
    expect(result.days[0].unmet).toEqual([{ need: 'base', reason: expect.stringMatching(/No selected base/) }])
    expect(result.coverage).toMatchObject({ coveredWeight: 10, totalWeight: 11 })
    expect(result.skipped).toContainEqual({ id: hex('7'), reason: 'Category is outside weather layering.' })
    expect(result.capsule.every(item => item.owned)).toBe(true)
  })

  test('multiple days with different weather; shorts are excluded in cold', () => {
    const result = buildCapsule({ days: [day('2026-12-16', conditions.hot), day('2026-12-17', conditions.cold)],
      candidates: wardrobe(), limit: 6 })
    const ids = result.capsule.map(item => item.id)
    expect(result.days[0].outfit.bottom).toBe(hex('5'))
    expect(result.days[1].outfit.bottom).toBe(hex('3'))
    expect(ids.length).toBeLessThanOrEqual(6)
    expect(result.feasible).toBe(true)
  })

  test('identical input yields identical output', () => {
    const input = { days: [day('2026-12-16', conditions.rainyCool), day('2026-12-17', conditions.mild)], candidates: wardrobe(), limit: 5 }
    expect(buildCapsule(input)).toEqual(buildCapsule(input))
  })

  test('limit zero and too-small limit warn instead of exceeding', () => {
    const zero = buildCapsule({ days: [day('2026-12-16', conditions.cold)], candidates: wardrobe(), limit: 0 })
    expect(zero.capsule).toEqual([])
    expect(zero.warnings.map(row => row.code)).toContain('ZERO_LIMIT')
    const small = buildCapsule({ days: [day('2026-12-16', conditions.cold)], candidates: wardrobe(), limit: 1 })
    expect(small.capsule).toHaveLength(1)
    expect(small.warnings.map(row => row.code)).toContain('LIMIT_TOO_SMALL')
    expect(() => buildCapsule({ days: [day('2026-12-16', conditions.cold)], candidates: [], limit: 41 })).toThrow(CapsuleInputError)
    expect(() => buildCapsule({ days: [day('2026-12-16', conditions.cold)], candidates: [], limit: -1 })).toThrow(CapsuleInputError)
  })

  test('locked items are kept, excluded items removed, conflicts and over-limit locks are explicit', () => {
    const locked = buildCapsule({ days: [day('2026-12-16', conditions.cold)], candidates: wardrobe(), limit: 3, locked: [hex('6')] })
    expect(locked.capsule[0]).toMatchObject({ id: hex('6'), locked: true })
    expect(locked.capsule).toHaveLength(3)
    const excluded = buildCapsule({ days: [day('2026-12-16', conditions.cold)], candidates: wardrobe(), limit: 4, excluded: [hex('4')] })
    expect(excluded.capsule.map(item => item.id)).not.toContain(hex('4'))
    expect(excluded.days[0].unmet.map(row => row.need)).toContain('outer')
    expect(() => buildCapsule({ days: [day('2026-12-16', conditions.cold)], candidates: wardrobe(), limit: 3,
      locked: [hex('1')], excluded: [hex('1')] })).toThrow(expect.objectContaining({ code: 'LOCK_EXCLUDE_CONFLICT' }))
    const over = buildCapsule({ days: [day('2026-12-16', conditions.cold)], candidates: wardrobe(), limit: 1,
      locked: [hex('1'), hex('2')] })
    expect(over).toMatchObject({ feasible: false, capsule: [] })
    expect(over.warnings.map(row => row.code)).toContain('LOCKS_EXCEED_LIMIT')
    const missing = buildCapsule({ days: [day('2026-12-16', conditions.mild)], candidates: wardrobe(), limit: 2, locked: [hex('9')] })
    expect(missing.warnings.map(row => row.code)).toContain('LOCKED_UNAVAILABLE')
  })

  test('no candidates and duplicate candidates', () => {
    const none = buildCapsule({ days: [day('2026-12-16', conditions.mild)], candidates: [], limit: 3 })
    expect(none.warnings.map(row => row.code)).toContain('NO_CANDIDATES')
    expect(none.days[0].unmet.map(row => row.need)).toEqual(['top', 'bottom'])
    const items = wardrobe()
    const dup = buildCapsule({ days: [day('2026-12-16', conditions.mild)], candidates: [...items, ...items], limit: 10 })
    expect(new Set(dup.capsule.map(item => item.id)).size).toBe(dup.capsule.length)
  })

  test('partly unknown forecast keeps unknown days explicit and rain protection unmet without evidence', () => {
    const result = buildCapsule({ days: [day('2026-12-16', conditions.rainyCool), { date: '2027-01-30', conditions: null, source: 'unknown' }],
      candidates: wardrobe(), limit: 6 })
    expect(result.days[1]).toMatchObject({ weatherKnown: false, source: 'unknown', needs: ['top', 'bottom'] })
    expect(result.days[0].unmet).toContainEqual({ need: 'rain-protection', reason: expect.stringMatching(/water resistance/) })
    expect(result.unmetNeeds).toContain('rain-protection')
  })

  test('manual assumptions are used and labeled as manual', () => {
    const result = buildCapsule({ days: [day('2027-02-10', conditions.cold, 'manual')], candidates: wardrobe(), limit: 4 })
    expect(result.days[0].source).toBe('manual')
    expect(result.days[0].conditions.flags).toContain('cold')
  })

  test('one-piece covers top and bottom', () => {
    const dress = syntheticProduct({ id: hex('8'), category: 'dresses', composition: [{ fiberId: 'linen', pct: 100 }], origin: 'catalog' })
    const result = buildCapsule({ days: [day('2026-12-16', conditions.hot)], candidates: [dress], limit: 1 })
    expect(result.days[0].outfit).toEqual({ onepiece: hex('8') })
    expect(result.days[0].unmet).toEqual([])
    expect(result.capsule[0].owned).toBe(false)
  })
})
