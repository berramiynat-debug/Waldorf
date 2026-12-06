import { expect, test } from 'vitest'
import { MatchInput } from '@waldorf/contracts'
import { rankMaterials, scoreMaterial } from '../services/match.js'
import { fabric, productData } from '../../../../../tests/support/specs.js'

const id = '000000000000000000000001'
const product = { ...productData(), id }
const settings = filters => MatchInput.parse({ spec: fabric, market: 'TR', filters })
test('identical, disjoint, and booklet weighted vector', () => {
  const compositionOnly = { composition: 50, pattern: 0, color: 0, structure: 0, use: 0 }
  const set = composition => ({ ...product, garmentParts: [{ part: 'shell', composition }] })
  expect(scoreMaterial(fabric, set(fabric.composition), compositionOnly).score).toBe(100)
  expect(scoreMaterial(fabric, set([{ fiberId: 'silk', pct: 100 }]), compositionOnly).score).toBe(0)
  const sample = scoreMaterial(fabric, product)
  expect(sample.score.toFixed(2)).toBe('93.53')
  expect(sample.coverage).toBe(.85)
  expect(sample.breakdown[0].score).toBe(95)
})

test('missing shells, scope filters, rights and stable ordering', () => {
  const missing = { ...product, id: id.slice(0, -1) + '2', garmentParts: [{ part: 'shell', composition: null }] }
  const disallowed = { ...product, id: id.slice(0, -1) + '3', source: { ...product.source, rights: 'unknown' } }
  const tie = { ...product, id: id.slice(0, -1) + '4' }
  const result = rankMaterials(settings({}), [tie, missing, disallowed, product])
  expect(result.matches.map(item => item.id)).toEqual([id, tie.id])
  expect(result.lowCoverage).toMatchObject([{ id: missing.id, score: null, coverage: .35 }])
  expect(rankMaterials(settings({ currency: 'EUR', maxPrice: 5000 }), [product]).totalCandidates).toBe(0)
  expect(rankMaterials(settings({ currency: 'TRY', maxPrice: 1200 }), [product]).totalCandidates).toBe(1)
  expect(rankMaterials(settings({ excludeFibers: ['cotton'] }), [product, missing]).totalCandidates).toBe(0)
  expect(rankMaterials(settings({ excludeFibers: ['viscose'] }), [product]).totalCandidates).toBe(1)
})
