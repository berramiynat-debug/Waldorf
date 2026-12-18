import { describe, expect, test } from 'vitest'
import { inspectImageFile, MAX_FILE_BYTES, readImageDimensions, sniffMime } from '../image.js'
import { measureRegion } from '../measure.js'
import { assessComposition, parseComposition } from '../composition.js'
import { deltaE76, extractPaletteResult, srgbToLab } from '../palette.js'

// Synthetic headers only (test fixtures), no real photos.
function png(width, height) {
  const bytes = new Uint8Array(64)
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82])
  const view = new DataView(bytes.buffer)
  view.setUint32(16, width)
  view.setUint32(20, height)
  return bytes
}
function jpeg(width, height) {
  // SOI, APP0 (16 bytes), SOF0 with height/width.
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, ...new Array(14).fill(0), 0xff, 0xc0, 0, 17, 8,
    height >> 8, height & 255, width >> 8, width & 255, 3, ...new Array(20).fill(0)])
}
function webpVp8x(width, height) {
  const bytes = new Uint8Array(40)
  bytes.set([...'RIFF'].map(c => c.charCodeAt(0)))
  bytes.set([...'WEBPVP8X'].map(c => c.charCodeAt(0)), 8)
  const w = width - 1
  const h = height - 1
  bytes.set([w & 255, w >> 8 & 255, w >> 16 & 255, h & 255, h >> 8 & 255, h >> 16 & 255], 24)
  return bytes
}
const file = (bytes, type) => new File([bytes], 'fixture', { type })

describe('image intake (V0)', () => {
  test('magic bytes and header dimensions for PNG, JPEG and WebP', () => {
    expect(readImageDimensions(png(1600, 720))).toEqual({ width: 1600, height: 720 })
    expect(readImageDimensions(jpeg(640, 480))).toEqual({ width: 640, height: 480 })
    expect(readImageDimensions(webpVp8x(3000, 2000))).toEqual({ width: 3000, height: 2000 })
    expect(sniffMime(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBeNull()
  })
  test('SVG, spoofed MIME, oversize, corrupt and decompression-bomb headers are rejected before decoding', async () => {
    await expect(inspectImageFile(file(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>'), 'image/svg+xml'))).rejects.toThrow(/SVG/)
    await expect(inspectImageFile(file(png(100, 100), 'image/jpeg'))).rejects.toThrow(/valid PNG/)
    await expect(inspectImageFile(file(png(5000, 4000), 'image/png'))).rejects.toThrow(/16 megapixels/)
    await expect(inspectImageFile(file(png(0, 10), 'image/png'))).rejects.toThrow(/corrupt/)
    await expect(inspectImageFile(file(new Uint8Array(MAX_FILE_BYTES + 1), 'image/png'))).rejects.toThrow(/10 MB/)
    await expect(inspectImageFile(file(jpeg(4000, 4000), 'image/jpeg'))).resolves.toEqual({ mime: 'image/jpeg', width: 4000, height: 4000 })
  })
})

const solid = (pixels, rgba) => {
  const data = new Uint8ClampedArray(pixels * 4)
  for (let p = 0; p < pixels; p++) data.set(typeof rgba === 'function' ? rgba(p) : rgba, p * 4)
  return data
}

describe('Chromatic Extraction PaletteResult (V2)', () => {
  test('single colour, two equal colours with stable tie break, transparent region', () => {
    const one = extractPaletteResult(solid(400, [104, 31, 53, 255]))
    expect(one.colors).toEqual([{ hex: '#681F35', count: 400, proportion: 1, lab: expect.any(Array) }])
    expect(one).toMatchObject({ method: 'kmeans-lab-d65-v1', sampledCount: 400, validCount: 400 })
    const two = extractPaletteResult(solid(400, p => p % 2 ? [255, 255, 255, 255] : [0, 0, 0, 255]))
    expect(two.colors.map(c => [c.hex, c.proportion])).toEqual([['#000000', 0.5], ['#FFFFFF', 0.5]])
    const clear = extractPaletteResult(solid(400, [10, 20, 30, 0]))
    expect(clear).toMatchObject({ colors: [], validCount: 0, sampledCount: 400 })
  })
  test('near duplicates (ΔE76 < 6) merge; distinct colours stay; K and iterations are bounded', () => {
    expect(deltaE76(srgbToLab(255, 255, 255), [100, 0, 0])).toBeLessThan(0.01)
    const near = extractPaletteResult(solid(1000, p => p % 2 ? [200, 30, 30, 255] : [203, 31, 30, 255]), { k: 4 })
    expect(near.colors).toHaveLength(1)
    expect(() => extractPaletteResult(solid(4, [0, 0, 0, 255]), { k: 1 })).toThrow(/2 to 12/)
    expect(() => extractPaletteResult(solid(4, [0, 0, 0, 255]), { k: 13 })).toThrow(/2 to 12/)
  })
  test('large input is sampled with a bounded stride and reruns are identical; proportions sum to 1', () => {
    const big = solid(1_000_000, p => p % 3 === 0 ? [53, 76, 65, 255] : [189, 161, 110, 255])
    const first = extractPaletteResult(big)
    expect(first.sampledCount).toBeLessThanOrEqual(50_000)
    expect(extractPaletteResult(big)).toEqual(first)
    expect(first.colors.reduce((sum, c) => sum + c.proportion, 0)).toBeCloseTo(1, 12)
  })
})

describe('Mirror region measurements (V1)', () => {
  test('uniform region: chromaticity, luma, zero contrast and no edges', () => {
    const stats = measureRegion(solid(100, [189, 161, 110, 255]), 10, 10)
    expect(stats).toMatchObject({ pixels: 100, meanHex: '#BDA16E', lumaStd: 0, edgeDensity: 0, method: 'mirror-region-stats-v1' })
    expect(stats.normalizedRgb.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 3)
    expect(stats.lumaMean).toBeCloseTo(0.2126 * 189 + 0.7152 * 161 + 0.0722 * 110, 6)
  })
  test('a vertical stripe gives edges above the threshold; transparent region gives no result', () => {
    const stripes = solid(100, p => (p % 10) < 5 ? [0, 0, 0, 255] : [255, 255, 255, 255])
    const stats = measureRegion(stripes, 10, 10)
    expect(stats.edgeDensity).toBeCloseTo(2 / 8, 6)
    expect(stats.lumaStd).toBeCloseTo(127.5, 1)
    expect(measureRegion(solid(4, [0, 0, 0, 0]), 2, 2)).toMatchObject({ pixels: 0, meanHex: null })
    expect(() => measureRegion(new Uint8ClampedArray(8), 3, 3)).toThrow(/Invalid region/)
  })
})

// Test-only alias list in the shape of GET /library fibres.
const fibers = [
  { id: 'cotton', name: 'Cotton', synonyms: ['pamuk'] }, { id: 'polyester', name: 'Polyester', synonyms: ['poliester'] },
  { id: 'viscose', name: 'Viscose', synonyms: ['viskon'] }, { id: 'elastane', name: 'Elastane', synonyms: ['elastan'] },
]

describe('Label Decoder parsing and review status (V1)', () => {
  test('“cotton 80 %” order, trim part, spans and lining never merged into shell', () => {
    const parts = parseComposition('Shell: cotton 80 %, polyester 20 %\nLining: 100% viscose\nTrim: 95% polyester 5% elastane', fibers)
    expect(parts.shell.map(r => [r.fiberId, r.pct])).toEqual([['cotton', 80], ['polyester', 20]])
    expect(parts.lining.map(r => [r.fiberId, r.pct])).toEqual([['viscose', 100]])
    expect(parts.trim.map(r => [r.fiberId, r.pct])).toEqual([['polyester', 95], ['elastane', 5]])
    const [start, end] = parts.shell[0].span
    expect('shell: cotton 80 %, polyester 20 %'.slice(start, end)).toBe('cotton 80 %')
  })
  test('70 + 20 is partial, unknown material is preserved, duplicates and >100 are conflicts', () => {
    const incomplete = parseComposition('%70 pamuk %20 poliester', fibers).shell
    expect(assessComposition(incomplete)).toEqual({ status: 'partial', total: 90, conflicts: [] })
    const unknown = parseComposition('60% cotton 40% yak hair', fibers).shell
    expect(unknown[1]).toMatchObject({ label: 'yak hair', fiberId: null, pct: 40 })
    expect(assessComposition(unknown).conflicts).toEqual([{ code: 'UNMAPPED', label: 'yak hair' }])
    const conflicting = parseComposition('80% cotton 30% pamuk', fibers).shell
    expect(assessComposition(conflicting).conflicts.map(c => c.code)).toEqual(['DUPLICATE_FIBER', 'OVER_100'])
    expect(assessComposition([])).toEqual({ status: 'unknown', total: 0, conflicts: [] })
    expect(assessComposition(parseComposition('60% cotton 40% polyester', fibers).shell).status).toBe('complete')
  })
  test('no OCR result: text without percentages yields no rows', () => {
    const parts = parseComposition('MADE IN TÜRKİYE\n30°C', fibers)
    expect(Object.values(parts).flat()).toEqual([])
  })
})
