import express from 'express'
import request from 'supertest'
import { expect, test } from 'vitest'
import { FabricSpec, MatchInput } from '@waldorf/contracts'
import { makeMaterialRouter } from '../index.js'
import { ApiError, apiError } from '../../../utils/http.js'

const composition = [{ fiberId: 'cotton', pct: 60 }, { fiberId: 'wool', pct: 40 }]
const spec = { composition, structure: 'plain', pattern: { kind: 'stripe', colors: ['#AABBCC', '#112233'],
  scale: 1, angleDeg: 0, repeat: 2 }, weave: { rows: 2, cols: 2, cells: [0, 1, 1, 0],
  warpColor: '#AABBCC', weftColor: '#112233' }, targetGsm: null, use: null, modelId: 'dress', sources: [] }
const library = { fibers: [
  { id: 'cotton', sources: [{ rights: 'allowed' }] },
  { id: 'wool', sources: [{ rights: 'allowed' }] },
  { id: 'blocked-fiber', sources: [{ rights: 'restricted' }] },
], samples: [] }

function app(readLibrary = async () => library) {
  const server = express()
  server.use((req, _res, next) => { req.context = { requestId: 'test-only' }; next() })
  server.use(express.json({ limit: '256kb' }))
  server.use(makeMaterialRouter({ readLibrary, authorize(req, _res, next) {
    if (req.get('authorization') !== 'Bearer test-only') throw new ApiError(401, 'UNAUTHORIZED', 'Sign in.')
    req.context.userId = '000000000000000000000001'
    next()
  } }))
  server.use(apiError)
  return request(server)
}

test('the same validated fabric flows to Discovery and the evidence profile', async () => {
  const api = app()
  const validated = await api.post('/material/validate').set('Authorization', 'Bearer test-only').send({ spec }).expect(200)
  expect(FabricSpec.parse(validated.body.data.spec)).toEqual(spec)
  expect(MatchInput.parse({ spec: validated.body.data.spec, market: 'TR' }).spec).toEqual(spec)
  const profiled = await api.post('/material/profile').set('Authorization', 'Bearer test-only').send({ spec }).expect(200)
  expect(profiled.body.data.comparedSamples).toEqual([])
  expect(profiled.body.data.propertyMetrics.every(row => row.value === null)).toBe(true)
})

test('the API rejects malformed, oversized and unauthorized input before library lookup', async () => {
  let reads = 0
  const api = app(async () => { reads += 1; return library })
  await api.post('/material/validate').send({ spec }).expect(401)
  for (const payload of [
    { spec, actorId: '000000000000000000000002' },
    { spec: { ...spec, composition: [composition[0]] } },
    { spec: { ...spec, composition: [{ fiberId: 'cotton', pct: 100 }, { fiberId: 'wool', pct: 0 }] } },
    { spec: { ...spec, pattern: { ...spec.pattern, repeat: 17 } } },
  ]) await api.post('/material/validate').set('Authorization', 'Bearer test-only').send(payload).expect(400)
  await api.post('/material/profile').set('Authorization', 'Bearer test-only').send({ text: 'a'.repeat(265000) }).expect(413)
  expect(reads).toBe(0)
})

test('the API rejects catalog IDs without permitted evidence and reports a missing library', async () => {
  for (const fiberId of ['ghost-fiber', 'blocked-fiber']) {
    const response = await app().post('/material/profile').set('Authorization', 'Bearer test-only')
      .send({ spec: { ...spec, composition: [{ fiberId, pct: 100 }] } }).expect(422)
    expect(response.body.error.code).toBe('FIBER_UNAVAILABLE')
  }
  const blocked = app(async () => { throw new ApiError(503, 'FEATURE_UNAVAILABLE', 'Pending library.') })
  await blocked.post('/material/validate').set('Authorization', 'Bearer test-only').send({ spec }).expect(503)
})
