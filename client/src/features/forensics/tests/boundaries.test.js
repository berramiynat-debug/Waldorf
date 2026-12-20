import { expect, test, vi } from 'vitest'
import { matchesSource, readSource, rememberSource, sameInspectionVersion } from '../lib/evidence.js'
import * as preview from '../lib/geometry.js'
import { buildQualityReport } from '../lib/report.js'
import * as server from '../../../../../server/src/modules/forensics/services/scoring.js'
import { planCut } from '../../../../../server/src/modules/forensics/services/cutting.js'
import { IGNOU_PROFILE as profile } from '../../../../../server/src/modules/forensics/tests/profile.fixture.js'

function sample(widthMm = 914.4, lengthMm = 2286) {
  const pixelsPerMm = 79 / 76.2
  return {
    roi: { x: 0, y: 0, w: widthMm * pixelsPerMm, h: lengthMm * pixelsPerMm },
    segment: { widthMm, lengthMm, startMm: 0 }, pixelsPerMm, profileVersion: profile.id, candidates: [],
    confirmed: [{ id: 'test', type: 'stain', status: 'approved', boxPx: { x: 1, y: 1, w: 79, h: 1 } }],
  }
}

for (const [name, engine] of [['client', preview], ['server', server]]) {
  test.each([[25.4, 'hole', 2, 4], [76.2, 'stain', 1, 2], [152.4, 'stain', 2, 3], [228.6, 'stain', 3, 4]])(
    name + ' calibrated limit %f mm', (limit, type, at, over) => {
      for (const [px, mm] of [[79, 76.2], [65, 127], [400, 100]]) {
        const scale = engine.calibratePixelsPerMm(px, mm, true)
        for (const delta of [-1e-10, 0, 1e-10]) {
          const exact = limit * scale
          const box = { w: (Math.abs(exact - Math.round(exact)) < 1e-12 ? Math.round(exact) : exact) + delta * scale, h: 1 }
          const length = engine.defectLengthMm(box, scale)
          expect(engine.defectPoints(type, length, profile)).toBe(delta > 0 ? over : at)
        }
      }
    })
  test(name + ' assigns a yard boundary to the next strip', () => {
    const input = { ...sample(), pixelsPerMm: 5 / 914.4 }
    for (const d of [-1e-10, 0, 1e-10]) expect(engine.stripIndex({ y: 5 + d }, input, profile)).toBe(d < 0 ? 0 : 1)
  })
  test(name + ' handles floating error at the review threshold independently of defect size', () => {
    const length = 914.4 ** 2 * 2.5 / 805
    for (const delta of [0, -1e-8, 1e-8]) {
      const input = sample(805, length + delta)
      input.confirmed[0].boxPx.w = 10
      expect(engine.scoreInspection(input, profile).grade).toBe(delta < 0 ? engine.GRADES.above : engine.GRADES.within)
    }
    expect(engine.defectPoints('stain', 70, { ...profile, lengthBreakpointsMm: [60], lengthPoints: [1, 4] })).toBe(4)
  })
}

test('79 px is one point and exactly 40 per 100 yd² in both engines and report rows', () => {
  const input = sample()
  const result = server.scoreInspection(input, profile)
  expect(result).toMatchObject({ rawPoints: 1, cappedPoints: 1, areaYd2: 2.5, score100: 40, grade: server.GRADES.within })
  expect(preview.scoreInspection(input, profile)).toEqual(result)
  expect(preview.defectRows(input, profile)[0].points).toBe(result.rawPoints)
})

test('a different file of the same dimensions cannot supply evidence for an existing score', async () => {
  const input = sample()
  const inspection = { ...input, id: 'a', ownerId: 'owner', updatedAt: '2026-12-20T12:00:00Z',
    imageSize: { w: 800, h: 600 }, result: server.scoreInspection(input, profile) }
  const photo = { originalWidth: 800, originalHeight: 600, sha256: 'b'.repeat(64) }
  await expect(buildQualityReport({ inspection, profile, photo, photoSha256: 'a'.repeat(64) }))
    .rejects.toThrow(/original photo/i)
})

test('scoring and export accept only the inspection version the operator opened', () => {
  const opened = { id: 'a', ownerId: 'owner', updatedAt: 'v1', revision: 0 }
  expect(sameInspectionVersion(opened, { ...opened, result: { rawPoints: 1 } })).toBe(true)
  for (const change of [{ id: 'b' }, { ownerId: 'other' }, { revision: 1 }, { revision: undefined }, { updatedAt: 'v2' }]) {
    expect(sameInspectionVersion(opened, { ...opened, ...change })).toBe(false)
  }
})

test('photo verification needs the exact file and the same saved inspection version', () => {
  const store = new Map()
  const item = { id: 'inspection', ownerId: 'owner', revision: 0, updatedAt: 'v1', imageSize: { w: 800, h: 600 } }
  const photo = { originalWidth: 800, originalHeight: 600, sha256: 'a'.repeat(64) }
  vi.stubGlobal('sessionStorage', { getItem: k => store.get(k) ?? null, setItem: (k, value) => store.set(k, value) })
  try {
    expect(matchesSource(item, photo, readSource(item))).toBe(false)
    rememberSource(item, photo.sha256)
    expect(matchesSource(item, photo, readSource(item))).toBe(true)
    expect(matchesSource(item, { ...photo, sha256: 'b'.repeat(64) }, readSource(item))).toBe(false)
    expect(matchesSource(item, { ...photo, originalHeight: 599 }, readSource(item))).toBe(false)
    for (const change of [{ id: 'other' }, { ownerId: 'other' }, { revision: 1 }, { updatedAt: 'v2' }]) {
      expect(readSource({ ...item, ...change })).toBeNull()
    }
    expect(matchesSource(item, { ...photo, sha256: null }, null)).toBe(false)
    store.set(store.keys().next().value, '{')
    expect(readSource(item)).toBeNull()
  } finally { vi.unstubAllGlobals() }
})

test('an unavailable tab store never authorizes a photo on reopen', () => {
  const denied = () => { throw new Error('Storage unavailable') }
  vi.stubGlobal('sessionStorage', { getItem: denied, setItem: denied })
  try {
    const item = { id: 'inspection', ownerId: 'owner', updatedAt: 'v1' }
    rememberSource(item, 'a'.repeat(64))
    expect(readSource(item)).toBeNull()
  } finally { vi.unstubAllGlobals() }
})

test('a stale saved score cannot enter the PDF', async () => {
  const input = sample()
  const result = { ...server.scoreInspection(input, profile), score100: 999 }
  await expect(buildQualityReport({ inspection: { ...input, result }, profile })).rejects.toThrow(/score.*out of date/i)
})

test('an oversized piece does not starve smaller Ghost Cut pieces', () => {
  const input = { ...sample(1500, 5000), confirmed: [] }
  const pieces = [['big', 1600, 1700], ['small', 100, 150]].map(([id, wMm, hMm]) =>
    ({ id, wMm, hMm, rotate90: false, grain: 'any' }))
  const options = { pieces, marginMm: 5 }
  const result = planCut(input, options)
  expect(result.unplaced).toEqual(['big'])
  expect(result.positions.map(p => p.pieceId)).toEqual(['small'])
  expect(preview.planCut(input, options)).toEqual(result)
})

test('complex blocked outlines hit the explicit budget in both planners', () => {
  const polygonMm = Array.from({ length: 64 }, (_, i) =>
    [50 + 50 * Math.cos(i * Math.PI / 32), 50 + 50 * Math.sin(i * Math.PI / 32)])
  const pieces = Array.from({ length: 100 }, (_, i) =>
    ({ id: String(i), polygonMm, wMm: 100, hMm: 100, rotate90: true, grain: 'any' }))
  const roi = { x: 0, y: 0, w: 1500, h: 5000 }
  const input = { ...sample(1500, 5000), pixelsPerMm: 1, roi, confirmed: [{ boxPx: roi, status: 'approved' }] }
  for (const planner of [planCut, preview.planCut]) {
    expect(() => planner(input, { pieces, marginMm: 5 })).toThrow(expect.objectContaining({ code: 'PLAN_TOO_COMPLEX' }))
  }
})
