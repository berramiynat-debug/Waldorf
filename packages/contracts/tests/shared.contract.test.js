import { expect, test } from 'vitest'
import { CutPlanInput, InspectionInput, UpdateDesign, hasModifiedComposition } from '../src/index.js'
import { Composition, Credentials, CollectionInput, FragranceSpec, Pattern, Source, Weave } from '../src/index.js'

test('basis points, unique fibers and stable IDs are enforced', () => {
  expect(Composition.safeParse([{ fiberId: 'cotton', pct: 51.02 }, { fiberId: 'wool', pct: 48.98 }]).success).toBe(true)
  for (const items of [
    [{ fiberId: 'cotton', pct: 99.99 }],
    [{ fiberId: 'Cotton', pct: 100 }],
    [{ fiberId: 'cotton', pct: 50 }, { fiberId: 'cotton', pct: 50 }],
    [{ fiberId: 'wool', pct: 0.001 }, { fiberId: 'cotton', pct: 99.999 }],
  ]) expect(Composition.safeParse(items).success).toBe(false)
})

test('sources, palette, weave and notes validate', () => {
  expect(Source.safeParse({ provider: 'test', externalId: 'x', url: null, fetchedAt: '2026-12-06T00:00:00Z',
    mode: 'live', license: 'test', rights: 'allowed' }).success).toBe(false)
  expect(Pattern.parse({ kind: 'solid', colors: ['#aabbcc'], scale: 1, angleDeg: 0, repeat: 1 }).colors).toEqual(['#AABBCC'])
  expect(Weave.safeParse({ rows: 2, cols: 2, cells: [1], warpColor: '#AABBCC', weftColor: '#AABBCC' }).success).toBe(false)
  expect(FragranceSpec.safeParse({ top: [], heart: [], base: [], bottleStyle: 'glass', sources: [] }).success).toBe(false)
})

test('source comparison ignores ordering and distinguishes edited percentages', () => {
  const composition = [{ fiberId: 'wool', pct: 30 }, { fiberId: 'cotton', pct: 70 }]
  const catalogOrigin = { composition }
  expect(hasModifiedComposition({ composition: [...composition].reverse(), catalogOrigin })).toBe(false)
  expect(hasModifiedComposition({ composition: [{ fiberId: 'cotton', pct: 100 }], catalogOrigin })).toBe(true)
  expect(hasModifiedComposition({ composition })).toBe(false)
})

test('optional detector and cutting parameters have bounds and remain backward compatible', () => {
  const piece = { id: 'A', wMm: 10, hMm: 20, rotate90: true, grain: 'warp' }
  const parse = input => CutPlanInput.safeParse({ inspectionId: '1'.repeat(24), marginMm: 1, pieces: [input] })
  expect(parse(piece).success).toBe(true)
  expect(parse({ ...piece, quantity: 2, polygonMm: [[0, 0], [10, 20], [0, 20]] }).success).toBe(true)
  expect(parse({ ...piece, quantity: 51 }).success).toBe(false)
  expect(parse({ ...piece, polygonMm: [[0, 0]] }).success).toBe(false)
  const detector = { algorithmVersion: 'v1', threshold: 3, minArea: 10, analysisScale: 1 }
  expect(InspectionInput.shape.detector.safeParse(detector).success).toBe(true)
  expect(InspectionInput.shape.detector.safeParse({ ...detector, analysisScale: 2 }).success).toBe(false)
})

test('slot membership and privilege field rejection', () => {
  const a = '000000000000000000000001'
  const b = '000000000000000000000002'
  expect(CollectionInput.safeParse({ name: 'Podyum', lookIds: [a], slots: [{ slot: 0, lookId: b, light: 'day' }] }).success).toBe(false)
  expect(Credentials.safeParse({ email: 'a@example.test', password: 'password', role: 'admin' }).success).toBe(false)
})

test('passport references accept one record of each kind and pin a travel plan revision', () => {
  const id = '1'.repeat(24)
  const trip = { kind: 'travelPlan', id, revisionId: '2'.repeat(24) }
  const accepts = references => UpdateDesign.safeParse({ expectedVersion: 1, references }).success
  expect(accepts([{ kind: 'inspection', id }, { kind: 'cutPlan', id }, trip])).toBe(true)
  expect(accepts([trip, trip])).toBe(false)
  expect(accepts([{ kind: 'travelPlan', id }])).toBe(false)
  expect(accepts([{ kind: 'inspection', id, revisionId: id }])).toBe(false)
})
