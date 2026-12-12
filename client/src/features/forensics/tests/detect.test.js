import { describe, expect, test } from 'vitest'
import { detectDefects } from '../lib/detect.js'
import { evaluateDetections, iou } from '../lib/evaluate.js'

// Synthetic fixture with known boxes (test-only): seeded plain-weave texture plus a dark stain and a thin pale line.
function fabric(width, height, defects, seed = 7) {
  let state = seed
  const random = () => (state = (state * 1664525 + 1013904223) >>> 0) / 2 ** 32
  const rgba = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const weave = ((x >> 1) + (y >> 1)) % 2 ? 6 : -6
      let value = 150 + weave + (random() - 0.5) * 8
      for (const d of defects) {
        if (x >= d.x && x < d.x + d.w && y >= d.y && y < d.y + d.h) value = d.value
      }
      const i = 4 * (y * width + x)
      rgba[i] = value
      rgba[i + 1] = value * 0.95
      rgba[i + 2] = value * 0.85
      rgba[i + 3] = 255
    }
  }
  return rgba
}

const width = 200
const height = 160
const truth = [{ x: 120, y: 40, w: 14, h: 12, value: 40 }, { x: 40, y: 110, w: 60, h: 3, value: 245 }]
const base = () => ({ rgba: fabric(width, height, truth), width, height,
  roi: { x: 10, y: 10, w: 180, h: 140 }, reference: { x: 12, y: 12, w: 40, h: 40 } })

describe('LOOMTRACE detector (K-T01)', () => {
  test('finds the synthetic known regions with IoU ≥ 0.5 and no false positives at z = 3', () => {
    const progress = []
    const { candidates, mask, heat, warnings } = detectDefects(base(), value => progress.push(value))
    const scores = evaluateDetections(candidates.map(c => c.boxPx), truth, 0.5)
    expect(scores).toMatchObject({ tp: 2, fp: 0, fn: 0, precision: 1, recall: 1 })
    expect(scores.meanIoU).toBeGreaterThan(0.6)
    expect(candidates.find(c => iou(c.boxPx, truth[1]) > 0.5).typeHint).toBe('yarn-anomaly')
    expect(mask).toBeInstanceOf(Uint8Array)
    expect(heat).toBeInstanceOf(Float32Array)
    expect(warnings).toEqual([])
    expect(progress.at(-1)).toBe(1)
    expect(progress).toEqual([...progress].sort((a, b) => a - b))
  })
  test('threshold and minimum area change the result', () => {
    // The stain region is 220 px (box grows by the 1 px gradient halo), the line 306 px.
    const strict = detectDefects({ ...base(), minArea: 250 }).candidates
    expect(strict.map(c => c.typeHint)).toEqual(['yarn-anomaly'])
    const loose = detectDefects({ ...base(), threshold: 1.2, cleanMask: false }).candidates
    expect(loose.length).toBeGreaterThan(2)
  })
  test('downscaled analysis returns boxes in original pixel coordinates', () => {
    const { candidates } = detectDefects({ ...base(), scaleX: 4, scaleY: 2.5 })
    const stain = candidates.find(c => c.boxPx.x === 119 * 4)
    expect(stain.boxPx).toEqual({ x: 476, y: 97.5, w: 64, h: 35 })
    expect(stain.areaPx).toBe(220 * 10)
  })
  test('a flat reference (ruler, label, background) and invalid regions are rejected', () => {
    const flat = fabric(width, height, [{ x: 0, y: 0, w: 60, h: 60, value: 255 }])
    expect(() => detectDefects({ ...base(), rgba: flat, reference: { x: 5, y: 5, w: 40, h: 40 } })).toThrow(/Unsupported reference/)
    expect(() => detectDefects({ ...base(), roi: { x: 0, y: 0, w: 10, h: 10 } })).toThrow(/border/)
    expect(() => detectDefects({ ...base(), threshold: 0 })).toThrow(/settings/)
    expect(() => detectDefects({ ...base(), width: 5000 })).toThrow(/dimensions/)
  })
  test('a reference from a different pattern phase produces a mismatch warning', () => {
    const stripes = fabric(width, height, Array.from({ length: 16 }, (_, i) => ({ x: 0, y: 60 + i * 6, w: width, h: 3, value: 60 })))
    const { warnings } = detectDefects({ ...base(), rgba: stripes })
    expect(warnings.map(w => w.code)).toContain('REFERENCE_MISMATCH')
  })
})

describe('evaluation metrics', () => {
  test('IoU, matching and empty sets', () => {
    expect(iou({ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: 0, w: 10, h: 10 })).toBeCloseTo(1 / 3)
    const result = evaluateDetections([{ x: 0, y: 0, w: 10, h: 10 }, { x: 50, y: 50, w: 5, h: 5 }], [{ x: 1, y: 0, w: 10, h: 10 }, { x: 90, y: 90, w: 5, h: 5 }])
    expect(result).toMatchObject({ tp: 1, fp: 1, fn: 1, precision: 0.5, recall: 0.5 })
    expect(evaluateDetections([], [])).toMatchObject({ precision: null, recall: null, meanIoU: null })
  })
})
