import { describe, expect, test } from 'vitest'
import { cutConstraints, gridStep, intersects, pieceArea, pieceShape, pieceSize, placementAllowed, planCut, shapesOverlap } from '../services/cutting.js'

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

describe('Ghost Cut copies and outlines', () => {
  const rect = { id: 'r', wMm: 400, hMm: 500, rotate90: false, grain: 'any' }
  const triangle = { id: 't', wMm: 400, hMm: 400, rotate90: false, grain: 'any', polygonMm: [[0, 0], [400, 0], [0, 400]] }
  // Independent check: sample points and count how many placed shapes contain each (even-odd rule).
  function maxCover(plan, list, step = 7) {
    const shapes = plan.positions.map(position => pieceShape(list.find(item => item.id === position.pieceId), position))
      .map(s => (s.points ?? [[0, 0], [s.w, 0], [s.w, s.h], [0, s.h]]).map(([x, y]) => [x + s.x, y + s.y]))
    const holds = (points, x, y) => points.reduce((odd, [ax, ay], i) => {
      const [bx, by] = points[(i + 1) % points.length]
      return (ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax ? !odd : odd
    }, false)
    let most = 0
    for (let y = 1.37; y < 2000; y += step) for (let x = 1.73; x < 1000; x += step) {
      most = Math.max(most, shapes.filter(points => holds(points, x, y)).length)
    }
    return most
  }

  test('every copy is placed apart, and copies that do not fit are each reported', () => {
    const plan = planCut(inspection([hole]), { pieces: [{ ...rect, quantity: 9 }], marginMm: 10 })
    expect(plan.positions.length + plan.unplaced.length).toBe(9)
    expect(plan.positions.length).toBeGreaterThan(3)
    expect(plan.unplaced.length).toBeGreaterThan(0)
    expect(plan.unplaced.every(id => id === 'r')).toBe(true)
    expect(maxCover(plan, [rect])).toBe(1)
    expect(plan.utilization).toBeCloseTo(plan.positions.length * 200_000 / 2e6, 10)
  })
  test('quantity gives the same layout as separate identical pieces', () => {
    const many = planCut(inspection([hole]), { pieces: [{ ...rect, rotate90: true, quantity: 4 }], marginMm: 10 })
    const single = planCut(inspection([hole]), { pieces: ['a', 'b', 'c', 'd'].map(id => ({ ...rect, rotate90: true, id })), marginMm: 10 })
    const place = plan => plan.positions.map(({ xMm, yMm, rotationDeg }) => [xMm, yMm, rotationDeg])
    expect(place(many)).toEqual(place(single))
  })
  test('outlines nest inside each other\'s boxes without overlapping', () => {
    const other = { ...triangle, id: 'u', polygonMm: [[400, 0], [400, 400], [0, 400]] }
    const list = [triangle, other]
    const plan = planCut(inspection(), { pieces: list, marginMm: 0 })
    const [a, b] = plan.positions.map(position => pieceShape(list.find(item => item.id === position.pieceId), position))
    expect(intersects(a, b)).toBe(true)
    expect(maxCover(plan, list)).toBe(1)
    expect(plan.utilization).toBeCloseTo(160_000 / 2e6, 10)
  })
  test('a concave outline keeps its notch free and can surround a defect', () => {
    const notch = { id: 'l', wMm: 400, hMm: 400, rotate90: true, grain: 'any', polygonMm: [[0, 0], [400, 0], [400, 100], [100, 100], [100, 400], [0, 400]] }
    const constraints = { ...cutConstraints(inspection([hole]), 10) }
    expect(pieceArea(notch)).toBe(70_000)
    // The defect with clearance spans 190–230 × 90–130 mm and clips the top arm (y 0–100).
    expect(placementAllowed({ xMm: 0, yMm: 0, rotationDeg: 0 }, notch, constraints)).toBe(false)
    expect(placementAllowed({ xMm: 0, yMm: 0, rotationDeg: 0 }, notch, { ...constraints, blocked: [{ x: 150, y: 150, w: 100, h: 100 }] })).toBe(true)
    // After a quarter turn the long sides are the top and right edges, so the same spot stays free but the right arm is not.
    expect(placementAllowed({ xMm: 0, yMm: 0, rotationDeg: 90 }, notch, { ...constraints, blocked: [{ x: 350, y: 300, w: 20, h: 20 }] })).toBe(false)
    expect(placementAllowed({ xMm: 0, yMm: 0, rotationDeg: 0 }, notch, { ...constraints, blocked: [{ x: 350, y: 300, w: 20, h: 20 }] })).toBe(true)
  })
  test('touching outlines are allowed and a hair of overlap is not', () => {
    const at = x => pieceShape(triangle, { xMm: x, yMm: 0, rotationDeg: 0 })
    const square = x => ({ x, y: 0, w: 100, h: 400 })
    expect(shapesOverlap(at(100), square(0))).toBe(false)
    expect(shapesOverlap(at(99.99), square(0))).toBe(true)
  })
  test('bad outlines and quantities are refused', () => {
    const plan = piece => () => planCut(inspection(), { pieces: [piece], marginMm: 0 })
    for (const polygonMm of [
      [[0, 0], [900, 0], [0, 900]], // larger than the box
      [[10, 10], [400, 10], [10, 400]], // does not start at 0, 0
      [[0, 0], [400, 400], [400, 0], [0, 400]], // crosses itself
      [[0, 0], [400, 0], [400, 400], [200, 0], [0, 400]], // touches itself
      [[0, 0], [400, 0], [400, 400], [400, 0]], // folds back
      [[0, 0], [0, 0], [400, 0], [0, 400]], // repeated point
      [[0, 0], [400, 400]],
    ]) expect(plan({ ...triangle, polygonMm })).toThrow(/outline/)
    for (const quantity of [0, 1.5, 51]) expect(plan({ ...rect, quantity })).toThrow(/quantity/)
    expect(() => planCut(inspection(), { pieces: ['a', 'b', 'c'].map(id => ({ ...rect, id, quantity: 50 })), marginMm: 0 })).toThrow(/100 copies/)
    // Points along a straight edge and either winding are fine.
    expect(planCut(inspection(), { pieces: [{ ...triangle, polygonMm: [[0, 400], [200, 200], [400, 0], [200, 0], [0, 0]] }], marginMm: 0 }).positions).toHaveLength(1)
  })
})
