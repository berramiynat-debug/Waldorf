import mongoose from 'mongoose'
import request from 'supertest'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { createApp } from '../../../app.js'
import { connectDb } from '../../../config/db.js'
import { UserModel, SessionModel } from '../models/auth.js'
import { archiveModels, RevisionModel } from '../models/archive.js'
import { ProductModel, saveCatalog } from '../../discovery/models/product.js'
import { getLibrary, seedLibrary } from '../../discovery/services/library.js'
import { startReplicaSet } from '../../../../../tests/support/repl.js'
import { fabric, fragrance, productData, productEvidence } from '../../../../../tests/support/specs.js'

let repl, owner, other
const http = request(createApp())
const route = (verb, path, key = owner) => http[verb]('/api/v1' + path).auth(key, { type: 'bearer' })
beforeAll(async () => {
  repl = await startReplicaSet()
  await connectDb(repl.getUri('waldorf_archive_test'))
  await Promise.all([UserModel, SessionModel, ProductModel, ...archiveModels].map(model => model.init()))
  await seedLibrary()
  owner = (await http.post('/api/v1/auth/register').send({ email: 'owner@example.test', password: 'test-password' })).body.data.token
  other = (await http.post('/api/v1/auth/register').send({ email: 'other@example.test', password: 'test-password' })).body.data.token
})
afterAll(async () => {
  await mongoose.disconnect()
  await repl?.stop()
})

test('updates and restore are versioned, pins survive and foreign requests are opaque', async () => {
  const a = (await route('post', '/designs').send({ name: 'İpek', kind: 'fabric', spec: fabric }).expect(201)).body.data
  const b = (await route('post', '/designs').send({ name: 'Gül', kind: 'fragrance', spec: fragrance }).expect(201)).body.data
  const where = '/designs/' + a.id
  const old = '/revisions/' + a.revisionId
  await route('get', where, other).expect(404)
  await route('patch', where, other).send({ expectedVersion: 1, name: 'other' }).expect(404)
  await route('get', old, other).expect(404)
  await route('post', '/looks', other).send({
    name: 'Foreign', fabricRevisionId: a.revisionId, fragranceRevisionId: null, modelId: 'dress', productRefs: [],
  }).expect(404)
  const look = (await route('post', '/looks').send({
    name: 'Gösteri', fabricRevisionId: a.revisionId, fragranceRevisionId: b.revisionId, modelId: 'dress', productRefs: [],
  }).expect(201)).body.data
  const changes = await Promise.all(['Örnek A', 'Örnek B'].map(name => route('patch', where).send({ expectedVersion: 1, name })))
  expect(changes.map(response => response.status).sort()).toEqual([200, 409])
  expect(await RevisionModel.countDocuments({ designId: a.id })).toBe(2)
  await route('patch', where).send({ expectedVersion: 2, spec: fragrance }).expect(400)
  expect(await RevisionModel.countDocuments({ designId: a.id })).toBe(2)
  const restored = (await route('post', where + '/restore').send({ expectedVersion: 2, revisionId: a.revisionId }).expect(200)).body.data
  expect(restored).toMatchObject({ version: 3, name: 'İpek' })
  expect(restored.revisionId).not.toBe(a.revisionId)
  await route('delete', where + '?expectedVersion=1').expect(409)
  await route('delete', where + '?expectedVersion=3').expect(204)
  await route('get', where).expect(404)
  expect((await route('get', old).expect(200)).body.data.snapshot.name).toBe('İpek')
  expect((await route('get', '/looks/' + look.id).expect(200)).body.data.fabricRevisionId).toBe(a.revisionId)
  await route('get', '/looks/' + look.id, other).expect(404)
})

test('collections retain position and serialize look deletion against membership', async () => {
  const design = (await route('post', '/designs').send({ name: 'Textile', kind: 'fabric', spec: fabric }).expect(201)).body.data
  const ids = []
  for (const name of ['First', 'Second']) {
    const reply = await route('post', '/looks').send({
      name, fabricRevisionId: design.revisionId, fragranceRevisionId: null, modelId: 'blazer', productRefs: [],
    }).expect(201)
    ids.push(reply.body.data.id)
  }
  await route('post', '/collections', other).send({ name: 'Private', lookIds: ids, slots: [] }).expect(404)
  const collection = (await route('post', '/collections').send({ name: 'Show', lookIds: ids,
    slots: [{ slot: 2, lookId: ids[1], light: 'evening' }] }).expect(201)).body.data
  const url = '/collections/' + collection.id
  await route('get', url, other).expect(404)
  await route('delete', '/looks/' + ids[1]).expect(409)
  await route('patch', url).send({ lookIds: [ids[0]] }).expect(400)
  await route('patch', url).send({ lookIds: ids.toReversed() }).expect(200)
  expect((await route('get', url).expect(200)).body.data.lookIds).toEqual(ids.toReversed())
  await route('delete', url).expect(204)
  await route('delete', '/looks/' + ids[1]).expect(204)
  await route('delete', '/looks/' + ids[1]).expect(404)
})

test('only licensed, unexpired catalog data is listed and import rejects missing rights', async () => {
  const product = productData()
  expect(await saveCatalog([product, product], 2)).toBe(1)
  expect(await saveCatalog([product], 2)).toBe(1)
  expect(await saveCatalog([{ ...product, externalId: 'hidden', source: { ...product.source, rights: 'unknown' } }], 2)).toBe(0)
  const list = (await http.get('/api/v1/products?market=TR').expect(200)).body
  expect(list.meta.total).toBe(1)
  expect(list.data[0].id).toMatch(/^[a-f0-9]{24}$/)
  const endpoint = '/api/v1/matches/material'
  const input = { spec: fabric, market: 'TR' }
  const unverified = (await http.post(endpoint).send(input).expect(200)).body.data
  expect(unverified.matches).toEqual([])
  expect(unverified.lowCoverage[0].score).toBeNull()
  await ProductModel.updateOne({ externalId: product.externalId }, productEvidence(product.externalId))
  const { data } = (await http.post(endpoint).send(input).expect(200)).body
  expect(data.matches[0].score.toFixed(2)).toBe('93.53')
  const { meta: { catalogOrigin } } = (await http.get('/api/v1/products/' + list.data[0].id).expect(200)).body
  const created = (await route('post', '/designs').send({ name: 'Verified source', kind: 'fabric',
    spec: { ...fabric, catalogOrigin } }).expect(201)).body.data
  await route('patch', '/designs/' + created.id).send({ expectedVersion: 1,
    spec: { ...fabric, catalogOrigin: { ...catalogOrigin, dataVersion: 'forged' } } }).expect(409)
  const revised = (await route('patch', '/designs/' + created.id).send({ expectedVersion: 1, spec: {
    ...fabric, composition: [{ fiberId: 'cotton', pct: 100 }],
  } }).expect(200)).body.data
  expect(revised.spec.catalogOrigin).toEqual(catalogOrigin)
  const restored = (await route('post', '/designs/' + created.id + '/restore').send({
    expectedVersion: 2, revisionId: created.revisionId,
  }).expect(200)).body.data
  expect(restored.spec).toEqual(created.spec)
  await ProductModel.updateOne({ externalId: product.externalId }, { expiresAt: new Date(Date.now() - 1) })
  await http.get('/api/v1/products/' + list.data[0].id).expect(404)
  await route('post', '/catalog/import').send({}).expect(403)
  await UserModel.updateOne({ email: 'other@example.test' }, { role: 'admin' })
  await route('post', '/catalog/import', other).send({}).expect(503)
})

test('import authenticates and authorizes before parsing a large or malformed document', async () => {
  const invalid = '{' + ' '.repeat(300000)
  await http.post('/api/v1/catalog/import').type('json').send(invalid).expect(401)
  await route('post', '/catalog/import').type('json').send(invalid).expect(403)
  await UserModel.updateOne({ email: 'other@example.test' }, { role: 'admin' })
  await route('post', '/catalog/import', other).type('json').send(invalid).expect(400)
  await http.post('/api/v1/designs').type('json').send(invalid).expect(413)
})

test('anonymous matching limits the combined result and preserves the full count', async () => {
  const product = productData()
  await ProductModel.insertMany(Array.from({ length: 53 }, (_, index) => ({
    ...product, market: 'DE', externalId: 'bounded-' + index,
    source: { ...product.source, externalId: 'bounded-' + index },
    ...(index < 45 && productEvidence('bounded-' + index)),
  })))
  const input = { spec: fabric, market: 'DE' }
  const first = (await http.post('/api/v1/matches/material').send(input).expect(200)).body
  expect(first.meta).toBeUndefined()
  expect(first.data.totalCandidates).toBe(53)
  expect(first.data.matches).toHaveLength(45)
  expect(first.data.lowCoverage).toHaveLength(5)
  const rest = (await http.post('/api/v1/matches/material').send({ ...input, page: 2, limit: 50 }).expect(200)).body
  expect(rest.meta).toEqual({ total: 53, limit: 50, page: 2 })
  expect(rest.data.lowCoverage).toHaveLength(3)
  await http.get('/api/v1/products').query({ q: 'a'.repeat(121) }).expect(400)
  await http.get('/api/v1/products').query({ q: 'https://example.test/' + 'a'.repeat(200) }).expect(200)
})

test('fabric designs reject unknown inspection references', async () => {
  await route('post', '/designs').send({ name: 'Invalid link', kind: 'fabric', spec: fabric,
    references: [{ kind: 'inspection', id: '0'.repeat(24) }] }).expect(404)
})

test.each([
  ['zero fiber percentage', { composition: [{ fiberId: 'cotton', pct: 100 }, { fiberId: 'wool', pct: 0 }] }, 400, 'INVALID_INPUT'],
  ['scale below minimum', { pattern: { ...fabric.pattern, scale: 0.2 } }, 400, 'INVALID_INPUT'],
  ['scale above maximum', { pattern: { ...fabric.pattern, scale: 4.1 } }, 400, 'INVALID_INPUT'],
  ['repeat above maximum', { pattern: { ...fabric.pattern, repeat: 17 } }, 400, 'INVALID_INPUT'],
  ['mass above maximum', { targetGsm: 6001 }, 400, 'INVALID_INPUT'],
  ['fiber absent from library', { composition: [{ fiberId: 'unknown-fiber', pct: 100 }] }, 422, 'FIBER_UNAVAILABLE'],
])('fabric writes reject %s without changing the design or its history', async (label, overrides, status, code) => {
  const spec = { ...fabric, ...overrides }
  const name = `Fabric write fixture: ${label}`
  const created = await route('post', '/designs').send({ name, kind: 'fabric', spec }).expect(status)
  expect(created.body.error.code).toBe(code)
  expect((await route('get', '/designs').query({ q: name }).expect(200)).body.meta.total).toBe(0)

  const original = (await route('post', '/designs').send({ name, kind: 'fabric', spec: fabric }).expect(201)).body.data
  const path = '/designs/' + original.id
  const patched = await route('patch', path).send({ expectedVersion: 1, spec }).expect(status)
  expect(patched.body.error.code).toBe(code)

  // Emulate an imported snapshot written before these rules covered direct design writes.
  await RevisionModel.collection.updateOne({ _id: new mongoose.Types.ObjectId(original.revisionId) },
    { $set: { 'snapshot.spec': spec } })
  const before = (await route('get', '/revisions/' + original.revisionId).expect(200)).body.data
  const restored = await route('post', path + '/restore').send({
    expectedVersion: 1, revisionId: original.revisionId,
  }).expect(status)
  expect(restored.body.error.code).toBe(code)
  expect((await route('get', path).expect(200)).body.data).toEqual(original)
  expect((await route('get', path + '/revisions').expect(200)).body.data).toEqual([before])
})

test('the real library seed is idempotent and does not fill unreported measurements', async () => {
  expect(await seedLibrary()).toEqual(await seedLibrary())
  expect((await getLibrary()).samples.every(sample => sample.measuredGsm === null)).toBe(true)
  await http.get('/api/v1/library').expect(200)
})

test('catalogue and health fail with a typed response when disconnected and recover', async () => {
  const uri = repl.getUri('waldorf_archive_test')
  await mongoose.disconnect()
  try {
    for (const path of ['/health', '/products/markets', '/products?market=TR', '/library/technical-samples']) {
      const reply = await http.get('/api/v1' + path).timeout(3000).expect(503)
      expect(reply.body.error.code).toBe('DB_UNAVAILABLE')
    }
  } finally {
    await connectDb(uri)
  }
  await http.get('/api/v1/health').expect(200)
  await http.get('/api/v1/products/markets').expect(200)
})
