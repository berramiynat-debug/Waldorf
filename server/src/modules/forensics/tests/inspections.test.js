import mongoose from 'mongoose'
import request from 'supertest'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { CutPlanInput, InspectionInput } from '@waldorf/contracts'
import { createApp } from '../../../app.js'
import { connectDb } from '../../../config/db.js'
import { SessionModel, UserModel } from '../../platform/models/auth.js'
import { forensicsModels, InspectionModel } from '../models/inspection.js'
import { startReplicaSet } from '../../../../../tests/support/repl.js'
import { IGNOU_PROFILE } from './profile.fixture.js'

let repl, owner, other
const http = request(createApp())
const route = (verb, path, key = owner) => http[verb]('/api/v1' + path).auth(key, { type: 'bearer' })
const ppm = 2
// Synthetic, test-only geometry: a 1000 × 2000 mm segment photographed at 2 px/mm.
const inspection = (overrides = {}) => ({
  rollId: 'TEST-ROLL-Ç1', imageSize: { w: 2200, h: 4100 },
  roi: { x: 100, y: 50, w: 1000 * ppm, h: 2000 * ppm }, reference: { x: 120, y: 60, w: 64, h: 64 },
  pixelsPerMm: ppm, segment: { widthMm: 1000, lengthMm: 2000, startMm: 0 },
  candidates: [{ id: 'c1', boxPx: { x: 500, y: 250, w: 40, h: 40 }, areaPx: 900, typeHint: 'stain', deviation: 7.5 }],
  confirmed: [{ id: 'c1', boxPx: { x: 500, y: 250, w: 40, h: 40 }, type: 'hole', status: 'approved' }],
  ...overrides,
})

beforeAll(async () => {
  repl = await startReplicaSet()
  await connectDb(repl.getUri('waldorf_forensics_test'))
  await Promise.all([UserModel, SessionModel, ...forensicsModels].map(model => model.init()))
  // Test-only manifest in the disposable database, shaped like Berra's sourceManifests document.
  await mongoose.connection.db.collection('sourceManifests').insertOne({ _id: 'test-manifest', inspectionProfile: IGNOU_PROFILE })
  owner = (await http.post('/api/v1/auth/register').send({ email: 'qc@example.test', password: 'test-password' })).body.data.token
  other = (await http.post('/api/v1/auth/register').send({ email: 'other@example.test', password: 'test-password' })).body.data.token
})
afterAll(async () => {
  await mongoose.disconnect()
  await repl?.stop()
})

test('inspection CRUD is owner-scoped and stores geometry only', async () => {
  await http.get('/api/v1/inspections').expect(401)
  const created = (await route('post', '/inspections').send(inspection()).expect(201)).body.data
  expect(created).toMatchObject({ rollId: 'TEST-ROLL-Ç1', result: null, profileVersion: null })
  const stored = await InspectionModel.findById(created.id).lean()
  expect(JSON.stringify(stored)).not.toMatch(/base64|data:image|blob:/)
  expect((await route('get', '/inspections').expect(200)).body.meta).toMatchObject({ page: 1, total: 1 })
  expect((await route('get', '/inspections', other).expect(200)).body.meta.total).toBe(0)
  await route('get', '/inspections/' + created.id, other).expect(404)
  await route('patch', '/inspections/' + created.id, other).send({ rollId: 'x' }).expect(404)
  await route('delete', '/inspections/' + created.id, other).expect(404)
  await route('get', '/inspections/not-an-id').expect(400)
  await route('delete', '/inspections/' + created.id).expect(204)
  await route('get', '/inspections/' + created.id).expect(404)
})

test('the server computes the score, PATCH invalidates it and partial segments get no grade', async () => {
  const { id } = (await route('post', '/inspections').send(inspection({ rollId: 'TEST-ROLL-2' })).expect(201)).body.data
  await route('post', '/inspections/' + id + '/score').send({ profileVersion: 'invented' }).expect(422)
  await route('post', '/inspections/' + id + '/score').send({ profileVersion: 'four-point-ignou-v1', result: { score100: 0 } }).expect(400)
  const scored = (await route('post', '/inspections/' + id + '/score').send({ profileVersion: 'four-point-ignou-v1' }).expect(200)).body.data
  // 20 mm hole <= 25.4 mm -> 2 points over 2.39 yd² = 83.6 per 100 yd², above the review threshold 40.
  expect(scored).toMatchObject({ profileVersion: 'four-point-ignou-v1' })
  expect(scored.result).toMatchObject({ rawPoints: 2, cappedPoints: 2, grade: 'above-review-threshold' })
  expect(scored.result.score100).toBeCloseTo(200 / ((1000 / 914.4) * (2000 / 914.4)), 8)
  const patched = (await route('patch', '/inspections/' + id).send({
    confirmed: [{ id: 'c1', boxPx: { x: 500, y: 250, w: 40, h: 40 }, type: 'stain', status: 'rejected' }],
  }).expect(200)).body.data
  expect(patched).toMatchObject({ result: null, profileVersion: null })
  await route('patch', '/inspections/' + id).send({ segment: { widthMm: 3000, lengthMm: 2000, startMm: 5000 } }).expect(200)
  const partial = await route('post', '/inspections/' + id + '/score').send({ profileVersion: 'four-point-ignou-v1' }).expect(422)
  expect(partial.body.error.code).toBe('PARTIAL_SEGMENT')
  await route('patch', '/inspections/' + id).send({ pixelsPerMm: null }).expect(200)
  expect((await route('post', '/inspections/' + id + '/score').send({ profileVersion: 'four-point-ignou-v1' }).expect(422)).body.error.code).toBe('UNCALIBRATED')
})

test('a score from a stale tab cannot write to a newer inspection revision', async () => {
  const created = (await route('post', '/inspections').send(inspection({ rollId: 'TEST-SCORE-A' })).expect(201)).body.data
  const path = '/inspections/' + created.id
  const score = (version, token) => route('post', path + '/score', token).send({ profileVersion: IGNOU_PROFILE.id, ...version })
  const edited = (await route('patch', path + '?revision=0').send({ rollId: 'TEST-SCORE-B' }).expect(200)).body.data
  const stale = await score({ revision: 0 }).expect(409)
  expect(stale.body.error.code).toBe('CONFLICT')
  await score({ revision: 0 }, other).expect(404)
  await score({ revision: '1' }).expect(400)
  await score({ revision: 1, updatedAt: created.updatedAt }).expect(409)
  expect((await route('get', path).expect(200)).body.data).toMatchObject({ result: null, profileVersion: null })
  const fresh = (await score({ revision: 1, updatedAt: edited.updatedAt }).expect(200)).body.data
  expect(fresh).toMatchObject({ updatedAt: edited.updatedAt, result: { rawPoints: 2 } })
  expect((await InspectionModel.findById(created.id).lean()).revision).toBe(1)
})

test('the update timestamp protects scoring and editing when the DTO has no revision', async () => {
  const created = (await route('post', '/inspections').send(inspection({ rollId: 'TEST-TIME' })).expect(201)).body.data
  const path = '/inspections/' + created.id
  const stale = '2000-01-01T00:00:00.000Z'
  await route('patch', path).query({ updatedAt: stale }).send({ rollId: 'STALE' }).expect(409)
  const score = updatedAt => route('post', path + '/score').send({ profileVersion: IGNOU_PROFILE.id, updatedAt })
  await score(stale).expect(409)
  expect((await route('get', path).expect(200)).body.data.result).toBeNull()
  await score(created.updatedAt).expect(200)
})

test('the stored profile is served read-only and a missing or invalid one blocks scoring', async () => {
  expect((await http.get('/api/v1/inspection-profiles/four-point-ignou-v1').expect(200)).body.data).toMatchObject({
    id: 'four-point-ignou-v1', lengthBreakpointsMm: [76.2, 152.4, 228.6], reviewThreshold: 40 })
  expect((await http.get('/api/v1/inspection-profiles/unknown-v9').expect(422)).body.error.code).toBe('PROFILE_UNAVAILABLE')
  await http.get('/api/v1/inspection-profiles/' + encodeURIComponent('{"$gt":""}')).expect(422)
  const manifests = mongoose.connection.db.collection('sourceManifests')
  await manifests.insertOne({ _id: 'test-broken', inspectionProfile: { ...IGNOU_PROFILE, id: 'broken-v1', lengthPoints: [1] } })
  const { id } = (await route('post', '/inspections').send(inspection({ rollId: 'TEST-ROLL-P' })).expect(201)).body.data
  expect((await route('post', '/inspections/' + id + '/score').send({ profileVersion: 'broken-v1' }).expect(422)).body.error.code).toBe('PROFILE_UNAVAILABLE')
  expect((await route('get', '/inspections/' + id).expect(200)).body.data.result).toBeNull()
})

test('invalid geometry, unreviewed candidates and overlapping segments are rejected', async () => {
  await route('post', '/inspections').send(inspection({ roi: { x: 0, y: 0, w: 9000, h: 10 } })).expect(422)
  await route('post', '/inspections').send(inspection({ reference: { x: 0, y: 0, w: 8, h: 8 } })).expect(422)
  await route('post', '/inspections').send(inspection({ confirmed: [{ id: 'c1', boxPx: { x: 0, y: 0, w: 5, h: 5 }, type: 'hole', status: 'approved' }] })).expect(422)
  await route('post', '/inspections').send(inspection({ confirmed: [{ id: 'c1', boxPx: { x: 500, y: 250, w: 40, h: 40 }, type: 'burn', status: 'approved' }] })).expect(422)
  await route('post', '/inspections').send({ ...inspection(), imageBase64: 'abc' }).expect(400)
  const roll = { rollId: 'TEST-ROLL-3' }
  await route('post', '/inspections').send(inspection(roll)).expect(201)
  const clash = await route('post', '/inspections').send(inspection({ ...roll, segment: { widthMm: 1000, lengthMm: 2000, startMm: 1999 } })).expect(409)
  expect(clash.body.error.code).toBe('SEGMENT_OVERLAP')
  await route('post', '/inspections').send(inspection({ ...roll, segment: { widthMm: 1000, lengthMm: 2000, startMm: 2000 } })).expect(201)
  await route('post', '/inspections', other).send(inspection(roll)).expect(201)
  const { id } = (await route('post', '/inspections').send(inspection({ rollId: 'TEST-ROLL-4', confirmed: [] })).expect(201)).body.data
  expect((await route('post', '/inspections/' + id + '/score').send({ profileVersion: 'four-point-ignou-v1' }).expect(422)).body.error.code).toBe('REVIEW_INCOMPLETE')
})

test('cut plans are recomputed by the server and protect their inspection', async () => {
  const { id: inspectionId } = (await route('post', '/inspections').send(inspection({ rollId: 'TEST-ROLL-5' })).expect(201)).body.data
  const pieces = [
    { id: 'front', wMm: 500, hMm: 800, rotate90: false, grain: 'lengthwise' },
    { id: 'too-wide', wMm: 1200, hMm: 100, rotate90: false, grain: 'any' },
  ]
  await route('post', '/cut-plans', other).send({ inspectionId, pieces, marginMm: 10 }).expect(404)
  await route('post', '/cut-plans').send({ inspectionId, pieces, marginMm: 10, positions: [] }).expect(400)
  const plan = (await route('post', '/cut-plans').send({ inspectionId, pieces, marginMm: 10 }).expect(201)).body.data
  expect(plan).toMatchObject({ inspectionId, unplaced: ['too-wide'], algorithmVersion: 'ghost-cut-first-fit-v2' })
  expect(plan.positions[0]).toMatchObject({ pieceId: 'front', rotationDeg: 0 })
  expect((await route('get', '/cut-plans').expect(200)).body.data.map(item => item.id)).toContain(plan.id)
  await route('get', '/cut-plans/' + plan.id, other).expect(404)
  expect((await route('delete', '/inspections/' + inspectionId).expect(409)).body.error.code).toBe('REFERENCED')
  await route('patch', '/inspections/' + inspectionId).send({ rollId: 'TEST-ROLL-6' }).expect(409)
  await route('delete', '/cut-plans/' + plan.id).expect(204)
  await route('delete', '/inspections/' + inspectionId).expect(204)
  const { id: loose } = (await route('post', '/inspections').send(inspection({ rollId: 'TEST-ROLL-7', pixelsPerMm: null })).expect(201)).body.data
  expect((await route('post', '/cut-plans').send({ inspectionId: loose, pieces, marginMm: 0 }).expect(422)).body.error.code).toBe('UNCALIBRATED')
})

// These contract fields arrive with the Platform branch; the cases run wherever the shared schema has them.
test.runIf('detector' in InspectionInput.shape)('scan settings and edit revisions are stored', async () => {
  const detector = { algorithmVersion: 'loomtrace-robust-z-v1', threshold: 4, minArea: 20, analysisScale: 0.5 }
  const made = (await route('post', '/inspections').send(inspection({ rollId: 'TEST-ROLL-D1', detector })).expect(201)).body.data
  expect(made).toMatchObject({ detector, revision: 0 })
  const edited = (await route('patch', '/inspections/' + made.id).send({ rollId: 'TEST-ROLL-D2' }).expect(200)).body.data
  expect(edited).toMatchObject({ rollId: 'TEST-ROLL-D2', detector, revision: 1 })
  const scored = (await route('post', '/inspections/' + made.id + '/score').send({ profileVersion: 'four-point-ignou-v1' }).expect(200)).body.data
  expect(scored).toMatchObject({ detector, revision: 1 })
  await route('post', '/inspections').send(inspection({ rollId: 'TEST-ROLL-D3', detector: { ...detector, threshold: 0 } })).expect(400)
  const plain = (await route('post', '/inspections').send(inspection({ rollId: 'TEST-ROLL-D4' })).expect(201)).body.data
  expect(plain).not.toHaveProperty('detector')
})

test.runIf('quantity' in CutPlanInput.shape.pieces.element.shape)('quantities and outlines are planned by the server', async () => {
  const { id: inspectionId } = (await route('post', '/inspections').send(inspection({ rollId: 'TEST-ROLL-Q1' })).expect(201)).body.data
  const piece = { id: 'sleeve', wMm: 300, hMm: 400, rotate90: false, grain: 'any', quantity: 3, polygonMm: [[0, 0], [300, 0], [0, 400]] }
  const send = pieces => route('post', '/cut-plans').send({ inspectionId, marginMm: 5, pieces })
  const plan = (await send([piece]).expect(201)).body.data
  expect(plan.positions.map(item => item.pieceId)).toEqual(['sleeve', 'sleeve', 'sleeve'])
  expect(plan.utilization).toBeCloseTo(3 * 60_000 / 2e6, 10)
  expect((await route('get', '/cut-plans/' + plan.id).expect(200)).body.data.pieces).toEqual([piece])
  const refused = await send([{ ...piece, polygonMm: [[0, 0], [900, 0], [0, 900]] }]).expect(422)
  expect(refused.body.error.code).toBe('INVALID_POLYGON')
})

test('two editors saving revision zero cannot both overwrite the inspection', async () => {
  const { id } = (await route('post', '/inspections').send(inspection({ rollId: 'CAS' })).expect(201)).body.data
  const edit = rollId => route('patch', '/inspections/' + id + '?revision=0').send({ rollId })
  const responses = await Promise.all([edit('CAS-A'), edit('CAS-B')])
  expect(responses.map(response => response.status).sort()).toEqual([200, 409])
  await edit('CAS-C').expect(409)
  expect((await route('get', '/inspections/' + id)).body.data.rollId).toBe(responses.find(r => r.status === 200).body.data.rollId)
})

test('the API gives one point to a calibrated 79 px three-inch defect', async () => {
  const pixelsPerMm = 79 / 76.2
  const data = inspection({ rollId: 'LIMIT', pixelsPerMm, segment: { startMm: 0, widthMm: 914.4, lengthMm: 2286 },
    roi: { x: 100, y: 50, w: 948, h: 2370 },
    confirmed: [{ id: 'c1', boxPx: { x: 500, y: 250, w: 79, h: 40 }, type: 'stain', status: 'approved' }] })
  const { id } = (await route('post', '/inspections').send(data).expect(201)).body.data
  const scored = await route('post', '/inspections/' + id + '/score').send({ profileVersion: IGNOU_PROFILE.id }).expect(200)
  expect(scored.body.data.result).toMatchObject({ score100: 40, grade: 'within-review-threshold', rawPoints: 1 })
})

test('deleting an inspection and planning it concurrently cannot orphan a plan', async () => {
  const pieces = [{ id: 'part', wMm: 100, hMm: 50, grain: 'any', rotate90: false }]
  const { id } = (await route('post', '/inspections').send(inspection({ rollId: 'RACE' })).expect(201)).body.data
  const [plan, deletion] = await Promise.all([
    route('post', '/cut-plans').send({ inspectionId: id, pieces, marginMm: 5 }),
    route('delete', '/inspections/' + id),
  ])
  expect([[201, 409], [404, 204]]).toContainEqual([plan.status, deletion.status])
  if (plan.status === 201) await route('delete', '/cut-plans/' + plan.body.data.id, other).expect(404)
})
