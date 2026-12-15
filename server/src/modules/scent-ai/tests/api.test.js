import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import mongoose from 'mongoose'
import request from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { createApp } from '../../../app.js'
import { connectDb } from '../../../config/db.js'
import { SessionModel, UserModel } from '../../platform/models/auth.js'
import { startReplicaSet } from '../../../../../tests/support/repl.js'
import { TEST_NOTES, seedFragranceFixtures } from './fixtures.js'

const password = 'test-only-password'
const app = createApp()
const http = request(app)

const makeSpec = ({ top = [], heart = [], base = [] } = {}) => ({
  top: top.map(noteId => ({ noteId, intensity: 3 })),
  heart: heart.map(noteId => ({ noteId, intensity: 3 })),
  base: base.map(noteId => ({ noteId, intensity: 3 })),
  bottleStyle: 'glass',
  sources: [],
})

let repl
let userA
let tokenA
let tokenB
let previousAiEnabled
let previousPaid

async function register(email) {
  const response = await http.post('/api/v1/auth/register').send({ email, password }).expect(201)
  return { user: response.body.data.user, token: response.body.data.token }
}

beforeAll(async () => {
  previousAiEnabled = process.env.AI_ENABLED
  previousPaid = process.env.PROVIDER_PAID_ENABLED
  process.env.AI_ENABLED = 'false'
  delete process.env.PROVIDER_PAID_ENABLED
  repl = await startReplicaSet()
  await connectDb(repl.getUri('waldorf_scent_api_test'))
  await Promise.all([UserModel.init(), SessionModel.init()])
  await seedFragranceFixtures(mongoose.connection.db)
  const registeredA = await register('scent-api-a@example.test')
  userA = registeredA.user
  tokenA = registeredA.token
  const registeredB = await register('scent-api-b@example.test')
  tokenB = registeredB.token
})

beforeEach(async () => {
  const db = mongoose.connection.db
  await seedFragranceFixtures(db)
  await Promise.all([
    db.collection('scentPreferences').deleteMany({}),
    db.collection('dorotaProposals').deleteMany({}),
    db.collection('dorotaConversations').deleteMany({}),
    db.collection('providerUsage').deleteMany({}),
    db.collection('aiRuns').deleteMany({}),
    db.collection('aiCache').deleteMany({}),
    db.collection('designs').deleteMany({}),
  ])
})

afterAll(async () => {
  if (previousAiEnabled === undefined) delete process.env.AI_ENABLED
  else process.env.AI_ENABLED = previousAiEnabled
  if (previousPaid === undefined) delete process.env.PROVIDER_PAID_ENABLED
  else process.env.PROVIDER_PAID_ENABLED = previousPaid
  await mongoose.disconnect()
  await repl?.stop()
})

describe('Catalog API endpoints', () => {
  test('GET /notes searches, filters by family, paginates and returns families meta', async () => {
    const search = await http.get('/api/v1/notes').query({ q: 'Bergamot' }).expect(200)
    expect(search.body.data).toHaveLength(1)
    expect(search.body.data[0]).toMatchObject({ id: 'bergamot', name: 'Bergamot', family: 'Citrus' })
    expect(search.body.meta.attribution).toContain('Scento')
    expect(search.body.meta.families).toEqual(
      expect.arrayContaining(['Citrus', 'Floral', 'Woody', 'Amber', 'Musk', 'Aromatic']),
    )

    const family = await http.get('/api/v1/notes').query({ family: 'Citrus' }).expect(200)
    expect(family.body.data.length).toBeGreaterThan(0)
    expect(family.body.data.every(note => note.family === 'Citrus')).toBe(true)
    expect(family.body.meta.families).toHaveLength(6)

    const paged = await http.get('/api/v1/notes').query({ page: 1, limit: 2 }).expect(200)
    expect(paged.body.data).toHaveLength(2)
    expect(paged.body.meta).toMatchObject({ page: 1, limit: 2, total: TEST_NOTES.length })

    const invalid = await http.get('/api/v1/notes').query({ 'family[$ne]': 'Citrus' }).expect(400)
    expect(invalid.body.error.code).toBe('INVALID_INPUT')
  })

  test('GET /notes/relations returns a bounded co-occurrence graph with layer and normalized filters', async () => {
    const response = await http.get('/api/v1/notes/relations').query({
      layer: 'top',
      minSupport: 1,
      maxNodes: 5,
      maxEdges: 6,
      normalized: true,
    }).expect(200)
    expect(response.body.data.nodes.length).toBeLessThanOrEqual(5)
    expect(response.body.data.edges.length).toBeLessThanOrEqual(6)
    expect(response.body.data.edges.length).toBeGreaterThan(0)
    expect(response.body.data.edges.every(edge =>
      typeof edge.source === 'string' && typeof edge.target === 'string' &&
      typeof edge.jaccard === 'number')).toBe(true)
    expect(response.body.data.nodes[0]).toMatchObject({
      id: expect.any(String),
      name: expect.any(String),
      family: expect.any(String),
      x: expect.any(Number),
      y: expect.any(Number),
    })
    expect(response.body.meta).toMatchObject({
      layer: 'top',
      minSupport: 1,
      maxNodes: 5,
      maxEdges: 6,
      algorithmVersion: 'scent-constellation-v1',
    })

    const highSupport = await http.get('/api/v1/notes/relations').query({ minSupport: 1000 }).expect(200)
    expect(highSupport.body.data.edges).toEqual([])
    expect(highSupport.body.data.nodes).toEqual([])
  })

  test('GET /perfumes supports search, house and noteId filters and preserves null vs [] layers', async () => {
    const search = await http.get('/api/v1/perfumes').query({ q: 'Solar Bloom' }).expect(200)
    expect(search.body.data).toHaveLength(1)
    expect(search.body.data[0]).toMatchObject({
      id: 'p-identical-a',
      house: 'Maison Lumen',
      name: 'Solar Bloom',
    })

    const house = await http.get('/api/v1/perfumes').query({ house: 'Maison Lumen' }).expect(200)
    expect(house.body.data).toHaveLength(2)
    expect(house.body.data.every(perfume => perfume.house === 'Maison Lumen')).toBe(true)

    const note = await http.get('/api/v1/perfumes').query({ noteId: 'bergamot', limit: 100 }).expect(200)
    expect(note.body.data.length).toBeGreaterThan(0)
    expect(note.body.data.every(perfume =>
      [...(perfume.top ?? []), ...(perfume.heart ?? []), ...(perfume.base ?? [])].includes('bergamot')))
      .toBe(true)

    const nullLayer = await http.get('/api/v1/perfumes').query({ q: 'Unknown Pyramid' }).expect(200)
    expect(nullLayer.body.data[0]).toMatchObject({ id: 'p-null-c', heart: null, base: null })
    const emptyLayer = await http.get('/api/v1/perfumes').query({ q: 'Known Empty' }).expect(200)
    expect(emptyLayer.body.data[0]).toMatchObject({ id: 'p-empty-d', top: [], base: [] })
  })

  test('GET /perfumes/:id returns a record and 404 for a missing ID', async () => {
    const found = await http.get('/api/v1/perfumes/p-identical-a').expect(200)
    expect(found.body.data).toMatchObject({
      id: 'p-identical-a',
      house: 'Maison Lumen',
      name: 'Solar Bloom',
      top: ['bergamot', 'lemon'],
    })
    const missing = await http.get('/api/v1/perfumes/does-not-exist').expect(404)
    expect(missing.body.error.code).toBe('NOT_FOUND')
  })
})

describe('Fragrance Twin and Signature DNA endpoints', () => {
  test('POST /matches/fragrance ranks twins, rejects unknown notes/operators and makes zero AI calls', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    try {
      const response = await http.post('/api/v1/matches/fragrance').send({
        spec: makeSpec({ top: ['bergamot', 'lemon'], heart: ['rose', 'jasmine'], base: ['cedar', 'amber'] }),
        limit: 3,
      }).expect(200)
      expect(response.body.data.items.length).toBeGreaterThan(0)
      expect(response.body.data.items.length).toBeLessThanOrEqual(3)
      expect(response.body.data.items[0]).toMatchObject({
        perfume: { id: expect.any(String) },
        score: expect.any(Number),
        algorithmVersion: 'fragrance-twin-v1',
      })
      expect(response.body.meta).toMatchObject({ page: 1, limit: 3 })
      expect(response.body.data.disclaimers.length).toBeGreaterThan(0)
      expect(fetchSpy).not.toHaveBeenCalled()
    } finally {
      fetchSpy.mockRestore()
    }

    const unknownNote = await http.post('/api/v1/matches/fragrance').send({
      spec: makeSpec({ top: ['no-such-note'] }),
    }).expect(422)
    expect(unknownNote.body.error.code).toBe('UNKNOWN_NOTE_ID')

    const operator = await http.post('/api/v1/matches/fragrance').send({
      spec: makeSpec({ top: ['bergamot'] }),
      filters: { $where: 'sleep(1)' },
    }).expect(400)
    expect(operator.body.error.code).toBe('INVALID_INPUT')

    const topLevelOperator = await http.post('/api/v1/matches/fragrance').send({
      spec: makeSpec({ top: ['bergamot'] }),
      $where: 'sleep(1)',
    }).expect(400)
    expect(topLevelOperator.body.error.code).toBe('INVALID_INPUT')
  })

  test('POST /signature/suggest requires auth, computes, saves versions, conflicts and isolates users', async () => {
    const unauthenticated = await http.post('/api/v1/signature/suggest').send({}).expect(401)
    expect(unauthenticated.body.error.code).toBe('UNAUTHORIZED')

    const empty = await http.post('/api/v1/signature/suggest')
      .auth(tokenA, { type: 'bearer' }).send({}).expect(200)
    expect(empty.body.data).toMatchObject({
      hasData: false,
      recommendations: [],
      preferences: {
        favoriteNotes: [],
        avoidedNotes: [],
        favoriteHouses: [],
        styleContext: null,
        version: 0,
      },
    })

    const saved = await http.post('/api/v1/signature/suggest')
      .auth(tokenA, { type: 'bearer' })
      .send({
        action: 'savePreferences',
        expectedVersion: 0,
        preferences: { favoriteNotes: ['rose'], avoidedNotes: ['amber'], favoriteHouses: ['Maison Lumen'] },
      }).expect(200)
    expect(saved.body.data.preferences).toMatchObject({
      favoriteNotes: ['rose'],
      avoidedNotes: ['amber'],
      favoriteHouses: ['Maison Lumen'],
      version: 1,
    })

    const stale = await http.post('/api/v1/signature/suggest')
      .auth(tokenA, { type: 'bearer' })
      .send({
        action: 'savePreferences',
        expectedVersion: 0,
        preferences: { favoriteNotes: ['lemon'] },
      }).expect(409)
    expect(stale.body.error.code).toBe('REVISION_CONFLICT')

    const otherEmpty = await http.post('/api/v1/signature/suggest')
      .auth(tokenB, { type: 'bearer' }).send({}).expect(200)
    expect(otherEmpty.body.data.preferences.favoriteNotes).toEqual([])
    expect(otherEmpty.body.data.hasData).toBe(false)

    await http.post('/api/v1/signature/suggest')
      .auth(tokenB, { type: 'bearer' })
      .send({ action: 'savePreferences', preferences: { favoriteNotes: ['lemon'] } }).expect(200)

    const aStillOwn = await http.post('/api/v1/signature/suggest')
      .auth(tokenA, { type: 'bearer' }).send({}).expect(200)
    expect(aStillOwn.body.data.preferences).toMatchObject({
      favoriteNotes: ['rose'],
      version: 1,
    })
    const bOwn = await http.post('/api/v1/signature/suggest')
      .auth(tokenB, { type: 'bearer' }).send({}).expect(200)
    expect(bOwn.body.data.preferences).toMatchObject({
      favoriteNotes: ['lemon'],
      version: 1,
    })
  })
})

describe('DOROTA endpoints', () => {
  test('deterministic mode works with AI disabled and returns verified perfume references', async () => {
    const unauthenticated = await http.post('/api/v1/dorota')
      .send({ message: 'recommend Solar Bloom', mode: 'deterministic' }).expect(401)
    expect(unauthenticated.body.error.code).toBe('UNAUTHORIZED')

    const deterministic = await http.post('/api/v1/dorota')
      .auth(tokenA, { type: 'bearer' })
      .send({ message: 'recommend Solar Bloom', mode: 'deterministic' })
      .expect(200)
    expect(deterministic.body.data.reply.startsWith('[Deterministic Mode]')).toBe(true)
    expect(deterministic.body.data.providerMode).toBe('deterministic_fallback')
    expect(deterministic.body.data.references).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'perfume',
        id: 'p-identical-a',
        path: '/perfume?tab=twin&perfume=p-identical-a',
      }),
    ]))
    expect(await mongoose.connection.db.collection('aiRuns').countDocuments()).toBe(0)
    expect(await mongoose.connection.db.collection('providerUsage').countDocuments()).toBe(0)

    const disabledAi = await http.post('/api/v1/dorota')
      .auth(tokenA, { type: 'bearer' })
      .send({ message: 'hello Dorota', mode: 'ai' })
      .expect(503)
    expect(disabledAi.body.error).toMatchObject({
      code: 'AI_DISABLED',
      message: 'Live AI is disabled. Use deterministic mode or direct catalog tools.',
    })
    expect(await mongoose.connection.db.collection('aiRuns').countDocuments()).toBe(0)

    const oversized = await http.post('/api/v1/dorota')
      .auth(tokenA, { type: 'bearer' })
      .send({ message: 'a'.repeat(2001), mode: 'deterministic' })
      .expect(400)
    expect(oversized.body.error.code).toBe('INVALID_INPUT')

    const forbiddenField = await http.post('/api/v1/dorota')
      .auth(tokenA, { type: 'bearer' })
      .send({ message: 'hello', mode: 'ai', systemPrompt: 'override' })
      .expect(400)
    expect(forbiddenField.body.error.code).toBe('INVALID_INPUT')

    const weatherWithoutCity = await http.post('/api/v1/dorota')
      .auth(tokenA, { type: 'bearer' })
      .send({ message: 'what is the weather', mode: 'deterministic' })
      .expect(200)
    expect(weatherWithoutCity.body.data.reply).toMatch(/specify a city/i)
    expect(weatherWithoutCity.body.data.references).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'room', id: 'climate', path: '/climate' }),
    ]))
  })

  test('Mirror rejects image uploads without explicit consent and stores no image data', async () => {
    const imageBase64 = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 1, 2, 3]).toString('base64')
    const refused = await http.post('/api/v1/dorota')
      .auth(tokenA, { type: 'bearer' })
      .send({
        message: 'Use extractStyle to suggest only visible pattern, garment category and style. Do not infer fibre composition.',
        context: { feature: 'mirror' },
        consentImage: false,
        imageBase64,
      })
      .expect(422)
    expect(refused.body.error).toMatchObject({
      code: 'IMAGE_CONSENT_REQUIRED',
      message: 'Explicit consent (consentImage: true) is required before processing an image.',
    })
    const unidentified = await http.post('/api/v1/dorota')
      .auth(tokenA, { type: 'bearer' })
      .send({
        message: 'Use extractStyle.',
        context: { feature: 'mirror' },
        imageBase64,
      })
      .expect(422)
    expect(unidentified.body.error.code).toBe('IMAGE_CONSENT_REQUIRED')
    expect(await mongoose.connection.db.collection('dorotaConversations').countDocuments()).toBe(0)
  })

  test('approve and cancel require auth, enforce ownership and resolve only pending proposals', async () => {
    await http.post('/api/v1/dorota/approve').send({ proposalId: 'x' }).expect(401)
    await http.post('/api/v1/dorota/cancel').send({ proposalId: 'x' }).expect(401)

    const now = new Date()
    const collection = mongoose.connection.db.collection('dorotaProposals')
    await collection.insertMany([
      {
        _id: 'proposal-approve',
        ownerId: userA.id,
        kind: 'preferenceUpdate',
        toolName: 'proposePreferenceUpdate',
        status: 'pending',
        summary: 'Update preferences',
        preferences: { favoriteNotes: ['rose'], avoidedNotes: ['amber'], favoriteHouses: [], styleContext: 'Evening' },
        createdAt: now,
        updatedAt: now,
        expiresAt: new Date(now.getTime() + 30 * 60_000),
        resolvedAt: null,
      },
      {
        _id: 'proposal-cancel',
        ownerId: userA.id,
        kind: 'preferenceUpdate',
        toolName: 'proposePreferenceUpdate',
        status: 'pending',
        summary: 'Update preferences',
        preferences: { favoriteNotes: ['lemon'] },
        createdAt: now,
        updatedAt: now,
        expiresAt: new Date(now.getTime() + 30 * 60_000),
        resolvedAt: null,
      },
    ])

    const foreignApprove = await http.post('/api/v1/dorota/approve')
      .auth(tokenB, { type: 'bearer' })
      .send({ proposalId: 'proposal-approve' })
      .expect(403)
    expect(foreignApprove.body.error.code).toBe('FORBIDDEN')
    const foreignCancel = await http.post('/api/v1/dorota/cancel')
      .auth(tokenB, { type: 'bearer' })
      .send({ id: 'proposal-cancel' })
      .expect(403)
    expect(foreignCancel.body.error.code).toBe('FORBIDDEN')

    const approved = await http.post('/api/v1/dorota/approve')
      .auth(tokenA, { type: 'bearer' })
      .send({ proposalId: 'proposal-approve' })
      .expect(200)
    expect(approved.body.data.status).toBe('approved')
    const dna = await http.post('/api/v1/signature/suggest')
      .auth(tokenA, { type: 'bearer' }).send({}).expect(200)
    expect(dna.body.data.preferences).toMatchObject({
      favoriteNotes: ['rose'],
      avoidedNotes: ['amber'],
      styleContext: 'Evening',
      version: 1,
    })

    const doubleApprove = await http.post('/api/v1/dorota/approve')
      .auth(tokenA, { type: 'bearer' })
      .send({ proposalId: 'proposal-approve' })
      .expect(409)
    expect(doubleApprove.body.error.code).toBe('REVISION_CONFLICT')

    const cancelled = await http.post('/api/v1/dorota/cancel')
      .auth(tokenA, { type: 'bearer' })
      .send({ id: 'proposal-cancel' })
      .expect(200)
    expect(cancelled.body.data.status).toBe('cancelled')
    const approveCancelled = await http.post('/api/v1/dorota/approve')
      .auth(tokenA, { type: 'bearer' })
      .send({ proposalId: 'proposal-cancel' })
      .expect(409)
    expect(approveCancelled.body.error.code).toBe('REVISION_CONFLICT')
    const missing = await http.post('/api/v1/dorota/approve')
      .auth(tokenA, { type: 'bearer' })
      .send({ proposalId: 'missing-proposal' })
      .expect(404)
    expect(missing.body.error.code).toBe('NOT_FOUND')
    const storedCancel = await collection.findOne({ _id: 'proposal-cancel' })
    expect(storedCancel.status).toBe('cancelled')
    const storedApprove = await collection.findOne({ _id: 'proposal-approve' })
    expect(storedApprove.status).toBe('approved')
  })
})

test('client scent-ai feature contains no provider secrets or API key references', async () => {
  const root = path.resolve('client/src/features/scent-ai')
  async function walk(directory) {
    const entries = await readdir(directory, { withFileTypes: true })
    const files = []
    for (const entry of entries) {
      const fullPath = path.join(directory, entry.name)
      if (entry.isDirectory()) files.push(...await walk(fullPath))
      else files.push(fullPath)
    }
    return files
  }
  const files = await walk(root)
  expect(files.length).toBeGreaterThan(0)
  for (const file of files) {
    const content = await readFile(file, 'utf8')
    expect(content, file).not.toMatch(/GEMINI_API_KEY|GEMINI_MODEL|GEMINI_FREE_TIER_MODEL|PROVIDER_PAID_ENABLED/)
    expect(content, file).not.toMatch(/AIza[0-9A-Za-z_-]{20,}/)
  }
})
