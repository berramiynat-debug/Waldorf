import { describe, expect, test } from 'vitest'
import {
  calibratePixelsPerMm, checkPerspective, DEMO_PROFILE, defectPoints, scoreInspection, segmentCoverage,
} from '../services/scoring.js'

// K-T03 vectors. 4 px/mm keeps the arithmetic readable.
const ppm = 4
const inch = 25.4 * ppm
const base = (confirmed, overrides = {}) => ({
  roi: { x: 10, y: 20, w: 1524 * ppm, h: 10972.8 * ppm }, pixelsPerMm: ppm,
  segment: { widthMm: 1524, lengthMm: 10972.8, startMm: 0 }, candidates: [], confirmed,
  profileVersion: DEMO_PROFILE.version, ...overrides,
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
    expect(defectPoints('stain', lengthIn * 25.4)).toBe(points)
  })
  test('hole profile: <=1 in is 2 points, >1 in is 4 points', () => {
    expect(defectPoints('hole', 25.4)).toBe(2)
    expect(defectPoints('hole', 25.5)).toBe(4)
  })
})

describe('scoreInspection', () => {
  test('60 in × 12 yd = 20 yd² with 5 points in different strips gives 25 and grade B', () => {
    // 4 points in strip 0 and 1 point in strip 2.
    const result = scoreInspection(base([defect('a', 1, 10), defect('b', 80, 2)]))
    expect(result.areaYd2).toBeCloseTo(20, 10)
    expect(result).toMatchObject({ rawPoints: 5, cappedPoints: 5, grade: 'B' })
    expect(result.score100).toBeCloseTo(25, 10)
  })
  test('each linear yard strip is capped at 4 points and raw points stay visible', () => {
    const result = scoreInspection(base([defect('a', 1, 10), defect('b', 2, 10), defect('c', 3, 2)]))
    expect(result).toMatchObject({ rawPoints: 9, cappedPoints: 4 })
    expect(result.score100).toBeCloseTo(20, 10)
    expect(result.grade).toBe('A')
  })
  test('rejected decisions do not score and the strip uses the roll offset', () => {
    const rejected = { ...defect('r', 1, 10), status: 'rejected' }
    expect(scoreInspection(base([rejected])).rawPoints).toBe(0)
    // Starting 30 in into a segment that begins at 10 in along the roll is still strip 1 (36 in boundary).
    const offset = base([defect('a', 30, 1)], { segment: { widthMm: 1524, lengthMm: 10972.8, startMm: 254 } })
    expect(scoreInspection(offset).cappedPoints).toBe(1)
  })
  test('invalid scale or a partial segment gives no roll grade', () => {
    expect(scoreInspection(base([], { pixelsPerMm: null }))).toBeNull()
    const partial = base([], { roi: { x: 10, y: 20, w: 700 * ppm, h: 10972.8 * ppm } })
    expect(scoreInspection(partial)).toBeNull()
    expect(segmentCoverage(partial)).toMatchObject({ calibrated: true, full: false, roiWidthMm: 700 })
  })
  test('unknown profile, incomplete review and boxes outside the ROI are rejected', () => {
    expect(() => scoreInspection(base([], { profileVersion: 'x' }))).toThrow(/profile/)
    expect(() => scoreInspection(base([], { candidates: [{ id: 'c1' }] }))).toThrow(/every candidate/)
    expect(() => scoreInspection(base([{ ...defect('a', 1, 1), boxPx: { x: 0, y: 0, w: 5, h: 5 } }]))).toThrow(/outside/)
  })
})
