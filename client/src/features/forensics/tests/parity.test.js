import { expect, test } from 'vitest'
import * as client from '../lib/geometry.js'
import * as serverScoring from '../../../../../server/src/modules/forensics/services/scoring.js'
import * as serverCutting from '../../../../../server/src/modules/forensics/services/cutting.js'
import { IGNOU_PROFILE } from '../../../../../server/src/modules/forensics/tests/profile.fixture.js'

const profile = serverScoring.normalizeProfile(IGNOU_PROFILE)

// The browser copy must behave exactly like the server services it mirrors.
const ppm = 3
const inspection = {
  roi: { x: 30, y: 40, w: 900 * ppm, h: 2743.2 * ppm }, pixelsPerMm: ppm, segment: { widthMm: 900, lengthMm: 2743.2, startMm: 500 },
  candidates: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
  confirmed: [
    { id: 'a', type: 'hole', status: 'approved', boxPx: { x: 300, y: 300, w: 90, h: 60 } },
    { id: 'b', type: 'stain', status: 'approved', boxPx: { x: 900, y: 4000, w: 700, h: 20 } },
    { id: 'c', type: 'yarn-anomaly', status: 'rejected', boxPx: { x: 50, y: 50, w: 10, h: 10 } },
  ],
  profileVersion: 'four-point-ignou-v1',
}
const pieces = [
  { id: 'p1', wMm: 400, hMm: 700, rotate90: true, grain: 'any' },
  { id: 'p2', wMm: 300, hMm: 900, rotate90: false, grain: 'lengthwise' },
  { id: 'p3', wMm: 200, hMm: 150, rotate90: true, grain: 'crosswise' },
]

test('scoring, coverage and calibration match the server', () => {
  expect(client.scoreInspection(inspection, profile)).toEqual(serverScoring.scoreInspection(inspection, profile))
  expect(client.normalizeProfile(IGNOU_PROFILE)).toEqual(profile)
  expect(client.segmentCoverage(inspection)).toEqual(serverScoring.segmentCoverage(inspection))
  expect(client.STRIP_POLICY).toBe(serverScoring.STRIP_POLICY)
  for (const mm of [10, 25.4, 26, 76.2, 76.3, 152.4, 152.5, 228.6, 230]) {
    for (const type of serverScoring.DEFECT_TYPES) expect(client.defectPoints(type, mm, profile)).toBe(serverScoring.defectPoints(type, mm, profile))
  }
  expect(client.checkPerspective(4, 4.1)).toBe(serverScoring.checkPerspective(4, 4.1))
  const rows = client.defectRows(inspection, profile)
  expect(rows.reduce((sum, row) => sum + row.points, 0)).toBe(client.scoreInspection(inspection, profile).rawPoints)
})

test('Ghost Cut planning and validation match the server', () => {
  for (const margin of [0, 15, 120]) {
    expect(client.planCut(inspection, { pieces, marginMm: margin })).toEqual(serverCutting.planCut(inspection, { pieces, marginMm: margin }))
  }
  const constraints = serverCutting.cutConstraints(inspection, 10)
  for (const position of [{ xMm: 0, yMm: 0, rotationDeg: 0 }, { xMm: 80, yMm: 80, rotationDeg: 90 }, { xMm: 600, yMm: 2000, rotationDeg: 0 }]) {
    for (const piece of pieces) {
      expect(client.placementAllowed(position, piece, constraints)).toBe(serverCutting.placementAllowed(position, piece, constraints))
    }
  }
})

test('Ghost Cut metrics separate full-sheet and used-length utilization', () => {
  const segment = { widthMm: 1000, lengthMm: 2000 }
  const plan = { positions: [{ pieceId: 'a', xMm: 0, yMm: 0, rotationDeg: 0 }, { pieceId: 'b', xMm: 0, yMm: 500, rotationDeg: 90 }] }
  const metrics = client.cutMetrics(plan, [{ id: 'a', wMm: 500, hMm: 500, rotate90: true, grain: 'any' }, { id: 'b', wMm: 200, hMm: 1000, rotate90: true, grain: 'any' }], segment)
  // a: 500 × 500, b rotated: 200 × 1000 → 1000 × 200, ends at 700 mm.
  expect(metrics).toEqual({ placedAreaMm2: 450_000, usedLengthMm: 700,
    fullSheet: { utilizationPct: 22.5, wastePct: 77.5 },
    usedLength: { utilizationPct: 450_000 / 700_000 * 100, wastePct: 100 - 450_000 / 700_000 * 100 } })
  expect(client.cutMetrics({ positions: [] }, [], segment).usedLength).toEqual({ utilizationPct: 0, wastePct: 0 })
})

test('copies and outlines match the server', () => {
  const list = [
    { id: 'l', wMm: 400, hMm: 600, rotate90: true, grain: 'any', quantity: 3, polygonMm: [[0, 0], [400, 0], [400, 150], [150, 150], [150, 600], [0, 600]] },
    { id: 't', wMm: 300, hMm: 300, rotate90: true, grain: 'crosswise', quantity: 2, polygonMm: [[0, 0], [300, 0], [0, 300]] },
    ...pieces,
  ]
  const plan = client.planCut(inspection, { pieces: list, marginMm: 15 })
  expect(plan).toEqual(serverCutting.planCut(inspection, { pieces: list, marginMm: 15 }))
  expect(plan.positions.length + plan.unplaced.length).toBe(8)
  const metrics = client.cutMetrics(plan, list, inspection.segment)
  expect(metrics.fullSheet.utilizationPct).toBeCloseTo(100 * plan.utilization, 8)
})
