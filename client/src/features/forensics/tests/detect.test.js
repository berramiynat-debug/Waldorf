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

describe('LOOMTRACE local contrast on photographs', () => {
  test('preserves the original stain and thread in full-resolution coordinates', () => {
    const result = detectDefects({ ...base(), scaleX: 4, scaleY: 2.5, photoMode: true, chroma: true })
    const expected = truth.map(b => ({ x: 4 * b.x, y: 2.5 * b.y, w: 4 * b.w, h: 2.5 * b.h }))
    expect(evaluateDetections(result.candidates.map(c => c.boxPx), expected)).toMatchObject({ tp: 2, fp: 0, fn: 0 })
  })

  test('keeps small holes on a full preview and suppresses repeated weave', () => {
    const box = { x: 402, y: 320, w: 5, h: 5, value: 15 }
    const input = { width: 800, height: 600, roi: { x: 40, y: 30, w: 720, h: 540 },
      reference: { x: 64, y: 48, w: 120, h: 90 }, photoMode: true, chroma: true }
    const result = detectDefects({ ...input, rgba: fabric(800, 600, [box]) })
    expect(evaluateDetections(result.candidates.map(c => c.boxPx), [box])).toMatchObject({ tp: 1, fp: 0 })
    expect(detectDefects({ ...input, rgba: fabric(800, 600, []) }).candidates).toEqual([])
  })

  test('keeps a small spot and a three-pixel thread on shaded weave without marking the shadow', () => {
    const boxes = [{ x: 120, y: 45, w: 5, h: 5, value: 35 }, truth[1]]
    const rgba = fabric(width, height, boxes)
    for (let i = 0; i < width * height; i++) {
      const shadow = (i % width) * 0.4
      for (let c = 0; c < 3; c++) rgba[i * 4 + c] -= shadow
    }
    const progress = []
    const result = detectDefects({ ...base(), rgba, photoMode: true }, p => progress.push(p))
    expect(evaluateDetections(result.candidates.map(c => c.boxPx), boxes)).toMatchObject({ tp: 2, fp: 0, fn: 0 })
    expect(result.warnings.map(w => w.code)).toContain('UNEVEN_LIGHT')
    expect(progress).toEqual([...progress].sort((a, b) => a - b))
    expect(progress.at(-1)).toBe(1)
  })

  test('rejects invalid settings and hidden RGB near the local window', () => {
    expect(() => detectDefects({ ...base(), photoMode: 'false' })).toThrow(/settings/)
    const input = base()
    input.rgba[4 * (80 * width + 6) + 3] = 0
    expect(() => detectDefects({ ...input, photoMode: true })).toThrow(/Transparent/)
  })

  test('warns about a smoother reference even when weave is suppressed in the mask', () => {
    const input = base()
    const rgba = fabric(width, height, [])
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      if (x > 55 || y > 55) continue
      for (let c = 0; c < 3; c++) rgba[(y * width + x) * 4 + c] = 150 + (x + y) % 2
    }
    const result = detectDefects({ ...input, rgba, photoMode: true })
    expect(result.warnings.map(w => w.code)).toContain('REFERENCE_MISMATCH')
    expect(result.candidates).toEqual([])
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

describe('LOOMTRACE edge cases (spec V3)', () => {
  test('uniform noise without defects yields no candidates at z = 3', () => {
    const { candidates, warnings } = detectDefects({ ...base(), rgba: fabric(width, height, [], 99) })
    expect(candidates).toEqual([])
    expect(warnings).toEqual([])
  })
  test('a defect touching the ROI edge is clipped to the ROI', () => {
    const edge = fabric(width, height, [{ x: 175, y: 60, w: 30, h: 10, value: 30 }])
    const { candidates } = detectDefects({ ...base(), rgba: edge })
    expect(candidates).toHaveLength(1)
    const box = candidates[0].boxPx
    expect(box.x + box.w).toBeLessThanOrEqual(190)
    expect(box.x).toBeGreaterThanOrEqual(173)
  })
  test('two touching defects form one 8-connected region; separated ones stay apart', () => {
    const touching = fabric(width, height, [{ x: 60, y: 60, w: 10, h: 10, value: 30 }, { x: 70, y: 70, w: 10, h: 10, value: 30 }])
    expect(detectDefects({ ...base(), rgba: touching }).candidates).toHaveLength(1)
    const apart = fabric(width, height, [{ x: 60, y: 60, w: 10, h: 10, value: 30 }, { x: 100, y: 100, w: 10, h: 10, value: 30 }])
    expect(detectDefects({ ...base(), rgba: apart }).candidates).toHaveLength(2)
  })
  test('3 × 3 opening then closing removes thin mask noise but keeps the solid stain', () => {
    const count = mask => mask.reduce((sum, value) => sum + value, 0)
    const raw = detectDefects({ ...base(), threshold: 1.5, cleanMask: false, minArea: 1 })
    const clean = detectDefects({ ...base(), threshold: 1.5, minArea: 1 })
    expect(count(clean.mask)).toBeLessThan(count(raw.mask))
    expect(clean.candidates.length).toBeLessThan(raw.candidates.length)
    expect(clean.candidates.some(c => iou(c.boxPx, truth[0]) > 0.5)).toBe(true)
  })
})

describe('worker scan cancellation', () => {
  test('aborting terminates the worker and rejects; a pre-aborted signal never starts one', async () => {
    const { scanImage } = await import('../lib/scan.js')
    const workers = []
    globalThis.Worker = class {
      constructor() { this.terminated = false; workers.push(this) }
      postMessage() { this.onmessage({ data: { progress: 0.3 } }) }
      terminate() { this.terminated = true }
    }
    const controller = new AbortController()
    const progress = []
    const running = scanImage({ rgba: new Uint8ClampedArray(4) }, { signal: controller.signal, onProgress: value => progress.push(value) })
    controller.abort(new DOMException('Scan cancelled.', 'AbortError'))
    await expect(running).rejects.toMatchObject({ name: 'AbortError' })
    expect(workers[0].terminated).toBe(true)
    expect(progress).toEqual([0.3])
    await expect(scanImage({ rgba: new Uint8ClampedArray(4) }, { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' })
    expect(workers).toHaveLength(1)
    delete globalThis.Worker
  })
})

describe('LOOMTRACE optional capture aids', () => {
  // Test-only fixture: plain texture under a strong left-to-right shading ramp (like a fold or side light),
  // with one dark stain on the bright side and the reference on the dark side.
  function shaded(stain) {
    const rgba = fabric(width, height, [])
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const i = 4 * (y * width + x)
      const shade = x * 0.5
      for (let c = 0; c < 3; c++) rgba[i + c] = rgba[i + c] + shade
      if (stain && x >= 150 && x < 162 && y >= 70 && y < 82) { rgba[i] -= 60; rgba[i + 1] -= 60; rgba[i + 2] -= 60 }
    }
    return rgba
  }
  const stain = { x: 150, y: 70, w: 12, h: 12 }
  const input = rgba => ({ rgba, width, height, roi: { x: 10, y: 10, w: 180, h: 140 }, reference: { x: 12, y: 60, w: 30, h: 30 } })

  test('shading correction removes the illumination ramp and keeps the stain', () => {
    const plain = detectDefects(input(shaded(true)))
    expect(evaluateDetections(plain.candidates.map(c => c.boxPx), [stain], 0.5).tp).toBe(0)
    const flat = detectDefects({ ...input(shaded(true)), flattenRadius: 12 })
    const scores = evaluateDetections(flat.candidates.map(c => c.boxPx), [stain], 0.5)
    expect(scores).toMatchObject({ tp: 1, fp: 0 })
    expect(detectDefects({ ...input(shaded(false)), flattenRadius: 12 }).candidates).toEqual([])
  })

  test('colour channels find a stain with unchanged luminance', () => {
    const rgba = fabric(width, height, [])
    const box = { x: 90, y: 60, w: 14, h: 14 }
    for (let y = box.y; y < box.y + box.h; y++) for (let x = box.x; x < box.x + box.w; x++) {
      const i = 4 * (y * width + x)
      const luma = 0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2]
      // Reddish pixel with the same Rec.709 luminance as the original.
      rgba[i] = luma + 40; rgba[i + 2] = luma; rgba[i + 1] = (luma - 0.2126 * rgba[i] - 0.0722 * rgba[i + 2]) / 0.7152
    }
    const settings = { rgba, width, height, roi: { x: 10, y: 10, w: 180, h: 140 }, reference: { x: 12, y: 12, w: 40, h: 40 } }
    expect(evaluateDetections(detectDefects(settings).candidates.map(c => c.boxPx), [box], 0.5).tp).toBe(0)
    const scores = evaluateDetections(detectDefects({ ...settings, chroma: true }).candidates.map(c => c.boxPx), [box], 0.5)
    expect(scores).toMatchObject({ tp: 1, fp: 0 })
    const local = detectDefects({ ...settings, chroma: true, photoMode: true })
    expect(evaluateDetections(local.candidates.map(c => c.boxPx), [box])).toMatchObject({ tp: 1, fp: 0 })
  })

  test('rejects invalid aid settings', () => {
    expect(() => detectDefects({ ...base(), flattenRadius: -1 })).toThrow(RangeError)
    expect(() => detectDefects({ ...base(), flattenRadius: 1.5 })).toThrow(RangeError)
    expect(() => detectDefects({ ...base(), flattenRadius: 129 })).toThrow(RangeError)
    expect(() => detectDefects({ ...base(), chroma: 'yes' })).toThrow(RangeError)
  })

  test('defaults leave the original detector unchanged', () => {
    const a = detectDefects(base())
    const b = detectDefects({ ...base(), flattenRadius: 0, chroma: false })
    expect(b.candidates).toEqual(a.candidates)
  })
})

test.each(['roi', 'reference'])('transparent %s cannot produce an empty clean scan', part => {
  const input = base()
  const box = input[part]
  for (let y = box.y; y < box.y + box.h; y++) {
    for (let x = box.x; x < box.x + box.w; x++) input.rgba[4 * (y * width + x) + 3] = 0
  }
  expect(() => detectDefects(input)).toThrow(/transparent/i)
})

test('late worker progress cannot overwrite the next scan after cancellation', async () => {
  const { scanImage } = await import('../lib/scan.js')
  let worker
  globalThis.Worker = class {
    constructor() { worker = this }
    postMessage() {}
    terminate() {}
  }
  try {
    const controller = new AbortController()
    const values = []
    const running = scanImage(base(), { signal: controller.signal, onProgress: n => values.push(n) })
    controller.abort()
    worker.onmessage?.({ data: { progress: 0.8 } })
    await expect(running).rejects.toMatchObject({ name: 'AbortError' })
    expect(values).toEqual([])
  } finally { delete globalThis.Worker }
})

test('an opaque blank ROI cannot be validated by a separate textured reference', () => {
  const roi = { x: 90, y: 70, w: 50, h: 40 }
  const rgba = fabric(width, height, [{ ...roi, value: 255 }])
  expect(() => detectDefects({ ...base(), rgba, roi })).toThrow(/no visible texture/i)
})
