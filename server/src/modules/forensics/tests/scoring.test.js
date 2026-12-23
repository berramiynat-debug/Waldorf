import { describe, expect, test } from 'vitest'
import {
  calibratePixelsPerMm, checkPerspective, defectPoints, GRADES, normalizeProfile, scoreInspection, segmentCoverage,
} from '../services/scoring.js'
import { validateGeometry } from '../services/inspections.js'
import { inside } from '../services/scoring.js'
import { IGNOU_PROFILE } from './profile.fixture.js'

const profile = normalizeProfile(IGNOU_PROFILE)
const score = input => scoreInspection(input, profile)

// K-T03 vectors. 4 px/mm keeps the arithmetic readable.
const ppm = 4
const inch = 25.4 * ppm
const base = (confirmed, overrides = {}) => ({
  roi: { x: 10, y: 20, w: 1524 * ppm, h: 10972.8 * ppm }, pixelsPerMm: ppm,
  segment: { widthMm: 1524, lengthMm: 10972.8, startMm: 0 }, candidates: [], confirmed,
  profileVersion: profile.id, ...overrides,
})
const defect = (id, yIn, lengthIn, type = 'stain') =>
  ({ id, type, status: 'approved', boxPx: { x: 20, y: 20 + yIn * inch, w: lengthIn * inch, h: 4 } })

describe('calibration', () => {
  test('400 px over 100 mm gives 4 px/mm and 320 px is 80 mm (3.15 in)', () => {
    const scale = calibratePixelsPerMm(400, 100, true)
    expect(scale).toBe(4)
    expect(320 / scale).toBe(80)
    expect((320 / scale / 25.4).toFixed(2)).toBe('3.15')
  })
  test('zero, negative and unconfirmed planes are rejected', () => {
    expect(() => calibratePixelsPerMm(0, 100, true)).toThrow(/positive/)
    expect(() => calibratePixelsPerMm(400, -1, true)).toThrow(/positive/)
    expect(() => calibratePixelsPerMm(400, 100, false)).toThrow(/same-plane/)
  })
  test('a second ruler with a different scale is a perspective mismatch', () => {
    expect(checkPerspective(4, 4.05)).toBeCloseTo(4.025)
    expect(() => checkPerspective(4, 4.5)).toThrow(/different scales/)
  })
})

describe('four-point boundaries', () => {
  test.each([[3, 1], [3.01, 2], [6, 2], [6.01, 3], [9, 3], [9.01, 4], [40, 4]])('regular %s in -> %s points', (lengthIn, points) => {
    expect(defectPoints('stain', lengthIn * 25.4, profile)).toBe(points)
  })
  test('hole profile: <=1 in is 2 points, >1 in is 4 points', () => {
    expect(defectPoints('hole', 25.3, profile)).toBe(2)
    expect(defectPoints('hole', 25.4, profile)).toBe(2)
    expect(defectPoints('hole', 25.5, profile)).toBe(4)
  })
  test('mm breakpoints just below, at and above 76.2 / 152.4 / 228.6 mm', () => {
    expect([76.1, 76.2, 76.3, 152.3, 152.4, 152.5, 228.5, 228.6, 228.7].map(mm => defectPoints('other', mm, profile)))
      .toEqual([1, 1, 2, 2, 2, 3, 3, 3, 4])
    expect(() => defectPoints('stain', 0, profile)).toThrow(/positive/)
  })
  test('the stored profile is validated before use', () => {
    expect(profile).toMatchObject({ id: 'four-point-ignou-v1', capPerLinearYard: 4, reviewThreshold: 40 })
    for (const broken of [{ lengthPoints: [1, 2, 3] }, { lengthBreakpointsMm: [152.4, 76.2, 228.6] }, { holePoints: [4, 2] },
      { linearYardMm: 0 }, { reportAreaYd2: -1 }, { sourceUrl: 'javascript:alert(1)' }, { id: '' }, null]) {
      expect(() => normalizeProfile(broken && { ...IGNOU_PROFILE, ...broken })).toThrow(/invalid/)
    }
  })
})

describe('scoreInspection', () => {
  test('60 in × 12 yd = 20 yd² with 5 points in different strips gives 25, within the review threshold 40', () => {
    // 4 points in strip 0 and 1 point in strip 2.
    const result = score(base([defect('a', 1, 10), defect('b', 80, 2)]))
    expect(result.areaYd2).toBeCloseTo(20, 10)
    expect(result).toMatchObject({ rawPoints: 5, cappedPoints: 5, grade: GRADES.within })
    expect(result.score100).toBeCloseTo(25, 10)
  })
  test('each linear yard strip is capped at 4 points and raw points stay visible', () => {
    const result = score(base([defect('a', 1, 10), defect('b', 2, 10), defect('c', 3, 2)]))
    expect(result).toMatchObject({ rawPoints: 9, cappedPoints: 4 })
    expect(result.score100).toBeCloseTo(20, 10)
    expect(result.grade).toBe(GRADES.within)
  })
  test('rejected decisions do not score and the strip uses the roll offset', () => {
    const rejected = { ...defect('r', 1, 10), status: 'rejected' }
    expect(score(base([rejected])).rawPoints).toBe(0)
    // Starting 30 in into a segment that begins at 10 in along the roll is still strip 1 (36 in boundary).
    const offset = base([defect('a', 30, 1)], { segment: { widthMm: 1524, lengthMm: 10972.8, startMm: 254 } })
    expect(score(offset).cappedPoints).toBe(1)
  })
  test('an empty confirmed list scores 0 and exactly one yard of length is one strip', () => {
    expect(score(base([]))).toMatchObject({ rawPoints: 0, cappedPoints: 0, score100: 0, grade: GRADES.within })
    // A defect starting exactly at 36 in belongs to strip 1, one just before to strip 0.
    const atBoundary = score(base([defect('a', 35.99, 10), defect('b', 36, 10), defect('c', 36.5, 10)]))
    expect(atBoundary).toMatchObject({ rawPoints: 12, cappedPoints: 8 })
  })
  test('scores above the review threshold are flagged for review, not graded', () => {
    const small = base([defect('a', 1, 10), defect('b', 40, 10), defect('c', 80, 10)],
      { roi: { x: 10, y: 20, w: 500 * ppm, h: 2743.2 * ppm }, segment: { widthMm: 500, lengthMm: 2743.2, startMm: 0 } })
    const result = score(small)
    expect(result.cappedPoints).toBe(12)
    expect(result.score100).toBeGreaterThan(40)
    expect(result.grade).toBe(GRADES.above)
  })
  test('invalid scale or a partial segment gives no roll grade', () => {
    expect(score(base([], { pixelsPerMm: null }))).toBeNull()
    const partial = base([], { roi: { x: 10, y: 20, w: 700 * ppm, h: 10972.8 * ppm } })
    expect(score(partial)).toBeNull()
    expect(segmentCoverage(partial)).toMatchObject({ calibrated: true, full: false, roiWidthMm: 700 })
  })
  test('unknown profile, incomplete review and boxes outside the ROI are rejected', () => {
    expect(() => score(base([], { profileVersion: 'x' }))).toThrow(/profile/)
    expect(() => score(base([], { candidates: [{ id: 'c1' }] }))).toThrow(/every candidate/)
    expect(() => score(base([{ ...defect('a', 1, 1), boxPx: { x: 0, y: 0, w: 5, h: 5 } }]))).toThrow(/outside/)
  })
})

test('a defect clipped by the region edge stays inside it after preview pixels are scaled back', () => {
  // A 3000 x 2000 photo is analysed at 1024 x 683, so the vertical scale has no exact binary value.
  const scale = 2000 / 683
  const roi = { x: 0, y: 34 * scale, w: 900, h: 615 * scale }
  for (let height = 1; height <= 600; height += 1) {
    const boxPx = { x: 10, y: (34 + 615 - height) * scale, w: 20, h: height * scale }
    expect(inside(boxPx, roi)).toBe(true)
  }
  const boxPx = { x: 10, y: (34 + 615 - 5) * scale, w: 20, h: 5 * scale }
  const input = { imageSize: { w: 3000, h: 2000 }, roi, reference: roi, confirmed: [{ id: 'c', boxPx, type: 'hole', status: 'approved' }],
    candidates: [{ id: 'c', boxPx }] }
  expect(validateGeometry(input)).toBe(input)
  expect(inside({ ...boxPx, h: boxPx.h + 0.01 }, roi)).toBe(false)
  expect(inside({ ...boxPx, x: -0.01 }, roi)).toBe(false)
})
