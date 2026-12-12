import { describe, expect, test } from 'vitest'
import { cutConstraints, gridStep, intersects, pieceSize, placementAllowed, planCut } from '../services/cutting.js'

const ppm = 2
const inspection = (confirmed = []) => ({
  pixelsPerMm: ppm, roi: { x: 100, y: 50, w: 1000 * ppm, h: 2000 * ppm },
  segment: { widthMm: 1000, lengthMm: 2000, startMm: 0 }, confirmed,
})
const hole = { id: 'd1', type: 'hole', status: 'approved', boxPx: { x: 100 + 200 * ppm, y: 50 + 100 * ppm, w: 20 * ppm, h: 20 * ppm } }
const pieces = [
  { id: 'front', wMm: 500, hMm: 800, rotate90: false, grain: 'lengthwise' },
  { id: 'back', wMm: 500, hMm: 800, rotate90: false, grain: 'lengthwise' },
  { id: 'sleeve', wMm: 300, hMm: 600, rotate90: true, grain: 'any' },
  { id: 'cuff', wMm: 400, hMm: 100, rotate90: true, grain: 'crosswise' },
]

function boxes(plan) {
  return plan.positions.map(position => {
    const piece = pieces.find(item => item.id === position.pieceId)
    return { id: piece.id, x: position.xMm, y: position.yMm, ...pieceSize(piece, position.rotationDeg) }
  })
}

describe('Ghost Cut', () => {
  test('defect boxes are mapped relative to the ROI origin and inflated by the margin', () => {
    const [blocked] = cutConstraints(inspection([hole]), 5).blocked
    expect(blocked).toMatchObject({ x: 195, y: 95, w: 30, h: 30 })
  })
  test('all placements stay in bounds, avoid defects and each other, and respect grain', () => {
    const plan = planCut(inspection([hole]), { pieces, marginMm: 10 })
    const { blocked } = cutConstraints(inspection([hole]), 10)
    const placed = boxes(plan)
    expect(plan.unplaced).toEqual([])
    for (const box of placed) {
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.y).toBeGreaterThanOrEqual(0)
      expect(box.x + box.w).toBeLessThanOrEqual(1000)
      expect(box.y + box.h).toBeLessThanOrEqual(2000)
      expect(blocked.some(defect => intersects(box, defect))).toBe(false)
      expect(placed.some(other => other.id !== box.id && intersects(box, other))).toBe(false)
    }
    expect(plan.positions.find(p => p.pieceId === 'front').rotationDeg).toBe(0)
    expect(plan.positions.find(p => p.pieceId === 'cuff').rotationDeg).toBe(90)
    expect(plan.utilization).toBeCloseTo((2 * 500 * 800 + 300 * 600 + 400 * 100) / 2e6, 10)
  })
  test('the layout is deterministic and orders by area then ID', () => {
    const a = planCut(inspection([hole]), { pieces, marginMm: 10 })
    const b = planCut(inspection([hole]), { pieces: [...pieces].reverse(), marginMm: 10 })
    expect(b).toEqual(a)
    expect(a.positions.map(p => p.pieceId)).toEqual(['back', 'front', 'sleeve', 'cuff'])
  })
  test('pieces that cannot fit are tracked as unplaced', () => {
    const plan = planCut(inspection(), { pieces: [...pieces, { id: 'huge', wMm: 1200, hMm: 100, rotate90: false, grain: 'any' }], marginMm: 0 })
    expect(plan.unplaced).toEqual(['huge'])
  })
  test('manual placements use the same validator', () => {
    const constraints = cutConstraints(inspection([hole]), 10)
    expect(placementAllowed({ xMm: 150, yMm: 50, rotationDeg: 0 }, pieces[2], constraints)).toBe(false)
    expect(placementAllowed({ xMm: 600, yMm: 50, rotationDeg: 0 }, pieces[2], constraints)).toBe(true)
    expect(placementAllowed({ xMm: 800, yMm: 0, rotationDeg: 0 }, pieces[2], constraints)).toBe(false)
    expect(placementAllowed({ xMm: 0, yMm: 0, rotationDeg: 90 }, pieces[0], constraints)).toBe(false)
  })
  test('invalid input, missing calibration and unbounded grids are rejected', () => {
    expect(() => planCut({ ...inspection(), pixelsPerMm: null }, { pieces, marginMm: 0 })).toThrow(/calibrated/)
    expect(() => planCut(inspection(), { pieces: [{ ...pieces[0], grain: 'diagonal' }], marginMm: 0 })).toThrow(/grain/)
    expect(() => planCut(inspection(), { pieces: [{ ...pieces[3], rotate90: false }], marginMm: 0 })).toThrow(/crosswise/)
    expect(() => planCut(inspection(), { pieces, marginMm: -1 })).toThrow(/clearance/)
    expect(gridStep(1524, 100_000)).toBeGreaterThan(5)
    expect(1524 / gridStep(1524, 100_000) * 100_000 / gridStep(1524, 100_000)).toBeLessThanOrEqual(60_000)
  })
})
