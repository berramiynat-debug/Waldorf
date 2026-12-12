import { expect, test } from 'vitest'
import * as client from '../lib/geometry.js'
import * as serverScoring from '../../../../../server/src/modules/forensics/services/scoring.js'
import * as serverCutting from '../../../../../server/src/modules/forensics/services/cutting.js'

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
  profileVersion: 'waldorf-demo-v1',
}
const pieces = [
  { id: 'p1', wMm: 400, hMm: 700, rotate90: true, grain: 'any' },
  { id: 'p2', wMm: 300, hMm: 900, rotate90: false, grain: 'lengthwise' },
  { id: 'p3', wMm: 200, hMm: 150, rotate90: true, grain: 'crosswise' },
]

test('scoring, coverage and calibration match the server', () => {
  expect(client.scoreInspection(inspection)).toEqual(serverScoring.scoreInspection(inspection))
  expect(client.segmentCoverage(inspection)).toEqual(serverScoring.segmentCoverage(inspection))
  expect(client.DEMO_PROFILE).toEqual(serverScoring.DEMO_PROFILE)
  for (const mm of [10, 76.2, 76.3, 152.5, 228.6, 230, 25.4, 26]) {
    for (const type of serverScoring.DEFECT_TYPES) expect(client.defectPoints(type, mm)).toBe(serverScoring.defectPoints(type, mm))
  }
  expect(client.checkPerspective(4, 4.1)).toBe(serverScoring.checkPerspective(4, 4.1))
  const rows = client.defectRows(inspection)
  expect(rows.reduce((sum, row) => sum + row.points, 0)).toBe(client.scoreInspection(inspection).rawPoints)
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
