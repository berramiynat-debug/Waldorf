import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { blendTotal, checkBlend, matchesCatalogBlend, moveFiber, normalizeBlend } from '../blend.js'
import { makeSampler, patternHash, validPattern, textureSize } from '../pattern.js'
import { KNITS, knitRepeat, readKnit, wovenRepeat } from '../weave.js'
import { ghostCutHandoff, parseLabelHandoff, parsePaletteHandoff, renderHandoff } from '../ports.js'
import { buildProfile, compositionDistance, estimateAdditiveProxy } from '../../../../../server/src/modules/material/profile.js'

const fixtureSource = { provider: 'synthetic-test', rights: 'allowed' }
const fibers = new Set(['cotton', 'wool', 'silk'])
const blend = [
  { fiberId: 'cotton', pct: 60, locked: false },
  { fiberId: 'wool', pct: 40, locked: false },
]
const pattern = { kind: 'floral', colors: ['#112233', '#445566', '#778899'], angleDeg: 31, scale: 0.5, repeat: 3 }
const spec = { composition: blend, structure: 'twill', targetGsm: 185, pattern, modelId: 'dress' }

export const cases = [
  ['accepts an exact 60/40 blend and preserves hundredths', () => {
    assert.equal(checkBlend(blend, fibers), '')
    assert.equal(blendTotal([{ pct: '66.67' }, { pct: '33.33' }]), 100)
    assert.equal(checkBlend([{ fiberId: 'cotton', pct: '4.3e1' }], fibers).includes('percentages'), true)
  }],
  ['distinguishes an edited catalog blend from a reordered or reformatted original', () => {
    assert.equal(matchesCatalogBlend([{ fiberId: 'wool', pct: '40.00' }, { fiberId: 'cotton', pct: '60' }], blend), true)
    assert.equal(matchesCatalogBlend(normalizeBlend([{ fiberId: 'cotton', pct: '65' }, { fiberId: 'wool', pct: '35' }]), blend), false)
    assert.equal(matchesCatalogBlend([{ fiberId: 'cotton', pct: '' }, { fiberId: 'wool', pct: '40' }], blend), false)
  }],
  ['rejects partial, unknown, zero, over-precision and duplicate composition', () => {
    assert.match(checkBlend([], fibers), /Add/)
    assert.match(checkBlend([blend[0]], fibers), /total/)
    assert.match(checkBlend([{ fiberId: 'not-known', pct: 100 }], fibers), /outside/)
    assert.match(checkBlend([{ ...blend[0], pct: 0 }, { ...blend[1], pct: 100 }], fibers), /greater/)
    assert.match(checkBlend([{ ...blend[0], pct: 59.999 }, { ...blend[1], pct: 40.001 }], fibers), /decimal/)
    assert.match(checkBlend([blend[0], blend[0]], fibers), /once/)
  }],
  ['normalizes ties deterministically and leaves input untouched', () => {
    const rows = ['cotton', 'wool', 'silk'].map(fiberId => ({ fiberId, pct: '1' }))
    assert.deepEqual(normalizeBlend(rows).map(row => row.pct), ['33.34', '33.33', '33.33'])
    assert.deepEqual(rows.map(row => row.pct), ['1', '1', '1'])
    assert.deepEqual(moveFiber(rows, 0, 2).map(row => row.fiberId), ['wool', 'silk', 'cotton'])
  }],
  ['reserves a locked 70% and rejects missing positive unlocked mass', () => {
    const fixed = { fiberId: 'cotton', pct: '70', locked: true }
    assert.deepEqual(normalizeBlend([fixed, { fiberId: 'wool', pct: '20' }, { fiberId: 'silk', pct: '5' }])
      .map(row => row.pct), ['70', '24', '6'])
    assert.throws(() => normalizeBlend([fixed]), /positive share/)
    assert.throws(() => normalizeBlend([{ ...fixed, pct: '100' }, blend[1]]), /positive share/)
    assert.throws(() => normalizeBlend([fixed, { ...blend[1], pct: 0 }]), /positive weights/)
  }],
  ['restores periodic stripes, checks and seeded motifs across tile edges', () => {
    for (const kind of ['stripe', 'plaid', 'floral', 'dot', 'geometric']) {
      const first = makeSampler({ ...pattern, kind }, { offsetX: 0.2, offsetY: -0.1 })
      const again = makeSampler({ ...pattern, kind }, { offsetX: 0.2, offsetY: -0.1 })
      for (const u of [0.023, 0.213, 0.383, 0.823]) {
        const v = 0.728
        assert.equal(first(u, v), again(u, v))
        assert.equal(first(u, v), first(u + 1, v))
        assert.equal(first(u, v), first(u, v + 1))
      }
    }
  }],
  ['hashes canonical pattern parameters and bounds preview work', async () => {
    const hash = await patternHash(pattern)
    assert.match(hash, /^[0-9a-f]{64}$/)
    assert.equal(hash, await patternHash({ ...pattern, colors: pattern.colors.map(hex => hex.toLowerCase()) }))
    assert.notEqual(hash, await patternHash(pattern, { offsetX: 0.5 }))
    assert.throws(() => makeSampler(pattern, { offsetX: Infinity }), /Offsets/)
    assert.equal(validPattern({ ...pattern, repeat: 500 }), false)
    assert.equal(validPattern({ ...pattern, colors: ['red'] }), false)
    assert.throws(() => textureSize(4096), /1024/)
  }],
  ['distinguishes plain, twill, satin and bounded custom lift grids', () => {
    assert.deepEqual(wovenRepeat('plain', 2, 2).cells, [0, 1, 1, 0])
    const twill = wovenRepeat('twill', 4, 4).cells
    assert.deepEqual(twill.slice(0, 4), [1, 1, 0, 0])
    assert.deepEqual(twill.slice(4, 8), [0, 1, 1, 0])
    const satin = wovenRepeat('satin', 5, 5, 2).cells
    for (let i = 0; i < 5; i += 1) {
      assert.equal(satin.slice(i * 5, i * 5 + 5).filter(cell => cell === 0).length, 1)
      assert.equal(satin.filter((cell, j) => cell === 0 && j % 5 === i).length, 1)
    }
    assert.throws(() => wovenRepeat('plain', 3, 4), /even/)
    assert.throws(() => wovenRepeat('twill', 5, 4), /close/)
    assert.throws(() => wovenRepeat('satin', 6, 6, 2), /coprime/)
    assert.throws(() => wovenRepeat('custom', 33, 32), /32/)
    assert.deepEqual(JSON.parse(JSON.stringify(wovenRepeat('custom', 1, 3))).cells, [0, 0, 0])
  }],
  ['serializes each knit schematic and detects unknown stored repeats', () => {
    for (const kind of KNITS) assert.equal(readKnit(JSON.parse(JSON.stringify(knitRepeat(kind)))), kind)
    assert.equal(readKnit(wovenRepeat('plain', 2, 2)), null)
  }],
  ['calculates distance across distinct fibers and excludes unknown matches', () => {
    assert.equal(compositionDistance(blend, [{ fiberId: 'cotton', pct: 60 }, { fiberId: 'silk', pct: 40 }]), 80)
    assert.equal(compositionDistance(blend, [{ fiberId: 'silk', pct: 100 }]), 200)
    assert.equal(compositionDistance(blend, null), null)
  }],
  ['estimates only eligible proxies with compatible units and methods', () => {
    const cotton = { fiberId: 'cotton', unit: 'demo-unit', method: 'demo-method', value: 5, source: fixtureSource }
    const wool = { ...cotton, fiberId: 'wool', value: 10 }
    const units = { unit: cotton.unit, method: cotton.method }
    assert.equal(estimateAdditiveProxy(blend, [cotton, wool], units).value, 7)
    assert.equal(estimateAdditiveProxy(blend, [cotton, { ...wool, unit: 'other' }], units).coverage, 0.6)
    assert.equal(estimateAdditiveProxy(blend, [{ ...cotton, method: 'other' }], units), null)
    assert.equal(estimateAdditiveProxy(blend, [cotton, { ...cotton, value: 7 }], units), null)
  }],
  ['reports sample observations and user target without imputing engineering metrics', () => {
    const measured = { id: 'swatch-a', name: 'Synthetic test swatch', measuredGsm: 230, structure: 'twill',
      composition: blend, source: fixtureSource }
    const profile = buildProfile(spec, { samples: [measured, { ...measured, structure: 'plain' },
      { ...measured, source: { rights: 'restricted' } }, { ...measured, id: 'unknown', composition: null }] })
    assert.equal(profile.comparableCount, 2)
    assert.equal(profile.propertyMetrics[0].status, 'user_entered')
    assert.equal(profile.propertyMetrics[1].sampleCount, 1)
    assert.equal(profile.propertyMetrics[1].evidence[0].value, 230)
    assert.equal(profile.propertyMetrics[1].method, null)
    assert.equal(profile.propertyMetrics.find(row => row.key === 'stretch').value, null)
    assert.equal(buildProfile({ ...spec, structure: 'knit' }, { samples: [measured] }).propertyMetrics[1].coverage, null)
  }],
  ['accepts evidence handoffs only with version, review and valid ratios', () => {
    const palette = { version: 1, sourceRef: 'synthetic-source', colors: [{ hex: '#aa00bb', proportion: 1 }] }
    assert.equal(parsePaletteHandoff(palette).colors[0].hex, '#AA00BB')
    assert.throws(() => parsePaletteHandoff({ ...palette, colors: [{ hex: '#AA00BB', proportion: 0.5 }] }), /totaling/)
    assert.throws(() => parsePaletteHandoff({ ...palette, version: 0 }), /version/)
    const label = { version: 1, sourceRef: 'synthetic-label', reviewed: true, composition: [{ fiberId: 'wool', pct: 40 }] }
    assert.equal(parseLabelHandoff(label).composition[0].pct, 40)
    assert.throws(() => parseLabelHandoff({ ...label, reviewed: false }), /reviewed/)
    assert.equal(ghostCutHandoff(spec, null).widthStatus, 'unavailable')
    assert.throws(() => ghostCutHandoff(spec, -1), /width/)
    assert.equal(renderHandoff(spec).modelId, 'dress')
  }],
]

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const [name, run] of cases) test(name, run)
}
