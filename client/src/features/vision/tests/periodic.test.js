import { expect, test } from 'vitest'
import { extractPalette, extractPaletteResult, kmeansPalette } from '../palette.js'

const hexes = ['#FF0000', '#0000FF', '#00FF00', '#FFFF00', '#FF00FF', '#00FFFF', '#000000', '#FFFFFF']
const colors = hexes.map(hex => [...hex.slice(1).match(/../g).map(pair => parseInt(pair, 16)), 255])
const patterns = [
  ['alternating', 2, i => i], ['vertical', 2, (_, x) => Math.floor(x / 3)],
  ['horizontal', 2, (_, x, y) => y], ['checkerboard', 2, (_, x, y) => x + y],
  ...[3, 4, 5, 8].map(k => ['period ' + k, k, i => i]),
  ['large', 8, i => i, 4000], ['solid', 1, () => 0], ['partial alpha', 2, i => i, 300, true],
]

test.each(patterns)('%s has representative, deterministic samples', (_, n, pattern, side = 300, partial = false) => {
  const data = new Uint8ClampedArray(side * side * 4)
  for (let i = 0; i < side * side; i++) {
    data.set(colors[pattern(i, i % side, Math.floor(i / side)) % n], i * 4)
    if (partial && i % 2) data[i * 4 + 3] = 127
  }
  const k = Math.max(2, n)
  const result = extractPaletteResult(data, { k })
  expect(result.sampledCount).toBeLessThanOrEqual(50000)
  expect(result.validCount).toBe(partial ? result.sampledCount / 2 : result.sampledCount)
  expect(extractPaletteResult(data, { k })).toEqual(result)
  const count = partial ? 1 : n
  for (const palette of [extractPalette(data, k), result.colors, kmeansPalette(data, k)]) {
    expect(palette).toHaveLength(count)
    expect(palette.reduce((s, c) => s + c.proportion, 0)).toBeCloseTo(1, 12)
    for (const hex of hexes.slice(0, count)) {
      const proportion = palette.find(c => c.hex === hex)?.proportion
      // 25k sampled pixel pairs, worst-case standard error ~0.0032 for an unbiased random sample.
      expect(Math.abs(proportion - 1 / count)).toBeLessThanOrEqual(0.01)
      if (_ === 'alternating') expect(proportion).toBe(0.5)
    }
  }
})

test('transparent input has no palette', () => {
  expect(extractPaletteResult(new Uint8ClampedArray(360000))).toMatchObject({ validCount: 0, colors: [], iterations: 0 })
})
