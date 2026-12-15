import mongoose from 'mongoose'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { connectDb } from '../../../config/db.js'
import { startReplicaSet } from '../../../../../tests/support/repl.js'
import { getNoteRelations } from '../services/constellation.js'
import { getSignatureDna, SignatureDna } from '../services/signature.js'
import {
  TEST_CATALOGUE_KEY, TEST_PERFUMES, seedFragranceFixtures,
} from './fixtures.js'

const makeSpec = ({ top = [], heart = [], base = [] } = {}) => ({
  top: top.map(noteId => ({ noteId, intensity: 3 })),
  heart: heart.map(noteId => ({ noteId, intensity: 3 })),
  base: base.map(noteId => ({ noteId, intensity: 3 })),
  bottleStyle: 'glass',
  sources: [],
})

const ownerA = 'a'.repeat(24)
const ownerB = 'b'.repeat(24)
const ownerC = 'c'.repeat(24)
const ownerD = 'd'.repeat(24)
const ownerE = 'e'.repeat(24)
const ctx = userId => ({ userId, role: 'user', requestId: 'signature-test' })

let repl

beforeAll(async () => {
  repl = await startReplicaSet()
  await connectDb(repl.getUri('waldorf_scent_signature_test'))
  await seedFragranceFixtures(mongoose.connection.db)
})

beforeEach(async () => {
  const db = mongoose.connection.db
  await Promise.all([
    db.collection('scentPreferences').deleteMany({}),
    db.collection('designs').deleteMany({}),
  ])
})

afterAll(async () => {
  await mongoose.disconnect()
  await repl?.stop()
})

describe('Signature DNA service', () => {
  test('empty state never invents preferences or recommendations', async () => {
    const dna = await getSignatureDna({}, ctx(ownerA))
    expect(dna).toMatchObject({
      hasData: false,
      preferences: {
        favoriteNotes: [], avoidedNotes: [], favoriteHouses: [],
        styleContext: null, version: 0, updatedAt: null,
      },
      totalOccurrences: 0,
      layers: { top: 0, heart: 0, base: 0 },
      notes: [], families: [], topFamilies: [], designs: [], recommendations: [],
    })
    expect(dna.recommendationMeta).toMatchObject({
      datasetVersion: null, totalEligible: 0, unrankableCount: 0, total: 0,
    })
    expect(SignatureDna.parse(dna)).toEqual(dna)
    await expect(getSignatureDna({}, {})).rejects.toMatchObject({ status: 401, code: 'UNAUTHORIZED' })
  })

  test('computes layer-aware distributions, families and design metadata from saved designs', async () => {
    const db = mongoose.connection.db
    const revisionOne = new mongoose.Types.ObjectId()
    const revisionTwo = new mongoose.Types.ObjectId()
    await db.collection('designs').insertMany([
      {
        ownerId: new mongoose.Types.ObjectId(ownerA),
        kind: 'fragrance',
        name: 'Rose Study',
        spec: makeSpec({
          top: ['bergamot'], heart: ['rose', 'jasmine'], base: ['cedar'],
        }),
        revisionId: revisionOne,
        version: 2,
        archivedAt: null,
        deletedAt: null,
      },
      {
        ownerId: ownerA,
        kind: 'fragrance',
        name: 'Amber Draft',
        spec: makeSpec({
          top: ['lemon'], heart: ['rose'], base: ['amber', 'vanilla'],
        }),
        revisionId: revisionTwo,
        version: 1,
      },
      {
        ownerId: ownerA,
        kind: 'fragrance',
        name: 'Archived',
        spec: makeSpec({ top: ['bergamot'] }),
        revisionId: new mongoose.Types.ObjectId(),
        version: 1,
        archivedAt: new Date(),
      },
      {
        ownerId: ownerA,
        kind: 'fragrance',
        name: 'Deleted',
        spec: makeSpec({ top: ['bergamot'] }),
        revisionId: new mongoose.Types.ObjectId(),
        version: 1,
        deletedAt: new Date(),
      },
      {
        ownerId: ownerA,
        kind: 'fabric',
        name: 'Not Fragrance',
        spec: makeSpec({ top: ['bergamot'] }),
        revisionId: new mongoose.Types.ObjectId(),
        version: 1,
      },
      {
        ownerId: new mongoose.Types.ObjectId(ownerB),
        kind: 'fragrance',
        name: 'Foreign',
        spec: makeSpec({ top: ['bergamot'] }),
        revisionId: new mongoose.Types.ObjectId(),
        version: 1,
      },
    ])

    const dna = await getSignatureDna({}, ctx(ownerA))
    expect(dna.hasData).toBe(true)
    expect(dna.totalOccurrences).toBe(8)
    expect(dna.layers).toEqual({ top: 2, heart: 3, base: 3 })
    expect(dna.notes).toHaveLength(7)
    expect(dna.notes[0]).toMatchObject({
      noteId: 'rose', name: 'Rose', family: 'Floral',
      top: 0, heart: 2, base: 0, total: 2, frequency: 0.25,
    })
    const topBergamot = dna.notes.find(note => note.noteId === 'bergamot')
    expect(topBergamot).toMatchObject({ top: 1, heart: 0, base: 0, total: 1, frequency: 0.125 })
    expect(dna.families.map(family => [family.family, family.count])).toEqual([
      ['Floral', 3], ['Amber', 2], ['Citrus', 2], ['Woody', 1],
    ])
    expect(dna.families[0].frequency).toBeCloseTo(3 / 8, 10)
    expect(dna.topFamilies).toEqual(dna.families)
    expect(dna.distributions).toEqual({
      totalOccurrences: dna.totalOccurrences,
      layers: dna.layers,
      notes: dna.notes,
      families: dna.families,
    })
    expect(dna.designs).toEqual([
      {
        id: expect.any(String),
        name: 'Rose Study',
        version: 2,
        revisionId: String(revisionOne),
      },
      {
        id: expect.any(String),
        name: 'Amber Draft',
        version: 1,
        revisionId: String(revisionTwo),
      },
    ])
    expect(dna.designs).toHaveLength(2)
    expect(dna.recommendations.length).toBeGreaterThan(0)
    expect(dna.recommendations.length).toBeLessThanOrEqual(5)
    const catalogIds = new Set(TEST_PERFUMES.map(perfume => perfume.id))
    expect(dna.recommendations.every(item => catalogIds.has(item.perfume.id))).toBe(true)
    expect(dna.recommendationMeta).toMatchObject({
      datasetVersion: TEST_CATALOGUE_KEY,
      algorithmVersion: 'fragrance-twin-v1',
      weightMode: 'unweighted_set_jaccard',
    })
    expect(SignatureDna.parse(dna)).toEqual(dna)
  })

  test('preference save, override, optimistic conflict and clear are versioned', async () => {
    const saved = await getSignatureDna({
      action: 'savePreferences',
      expectedVersion: 0,
      preferences: {
        favoriteNotes: ['bergamot', 'rose'],
        avoidedNotes: ['amber'],
        favoriteHouses: ['Maison Lumen'],
        styleContext: 'Daytime',
      },
    }, ctx(ownerC))
    expect(saved.hasData).toBe(true)
    expect(saved.preferences).toMatchObject({
      favoriteNotes: ['bergamot', 'rose'],
      avoidedNotes: ['amber'],
      favoriteHouses: ['Maison Lumen'],
      styleContext: 'Daytime',
      version: 1,
    })
    expect(Number.isNaN(Date.parse(saved.preferences.updatedAt))).toBe(false)
    expect(saved.recommendations.length).toBeGreaterThan(0)
    const stored = await mongoose.connection.db.collection('scentPreferences').findOne({ _id: ownerC })
    expect(stored).toMatchObject({
      _id: ownerC, ownerId: ownerC, favoriteNotes: ['bergamot', 'rose'],
      avoidedNotes: ['amber'], favoriteHouses: ['Maison Lumen'], styleContext: 'Daytime', version: 1,
    })
    expect(stored.updatedAt).toBeInstanceOf(Date)

    const overridden = await getSignatureDna({
      action: 'savePreferences',
      expectedVersion: 1,
      preferences: {
        favoriteNotes: ['lemon'], avoidedNotes: [], favoriteHouses: [], styleContext: null,
      },
    }, ctx(ownerC))
    expect(overridden.preferences).toMatchObject({
      favoriteNotes: ['lemon'], avoidedNotes: [], favoriteHouses: [], styleContext: null, version: 2,
    })

    await expect(getSignatureDna({
      action: 'savePreferences',
      expectedVersion: 1,
      preferences: { favoriteNotes: ['rose'] },
    }, ctx(ownerC))).rejects.toMatchObject({
      status: 409,
      code: 'REVISION_CONFLICT',
      message: 'Preferences were updated elsewhere.',
    })
    const unchanged = await mongoose.connection.db.collection('scentPreferences').findOne({ _id: ownerC })
    expect(unchanged).toMatchObject({ favoriteNotes: ['lemon'], version: 2 })

    await expect(getSignatureDna({
      action: 'clearPreferences',
      expectedVersion: 1,
    }, ctx(ownerC))).rejects.toMatchObject({ status: 409, code: 'REVISION_CONFLICT' })

    const cleared = await getSignatureDna({ action: 'clearPreferences', expectedVersion: 2 }, ctx(ownerC))
    expect(cleared).toMatchObject({
      hasData: false,
      recommendations: [],
      preferences: {
        favoriteNotes: [], avoidedNotes: [], favoriteHouses: [],
        styleContext: null, version: 0, updatedAt: null,
      },
    })
    expect(await mongoose.connection.db.collection('scentPreferences').findOne({ _id: ownerC })).toBeNull()

    const savedAgain = await getSignatureDna({
      action: 'savePreferences',
      preferences: { favoriteNotes: ['rose'] },
    }, ctx(ownerC))
    expect(savedAgain.preferences.version).toBe(1)
    expect(savedAgain.preferences.favoriteNotes).toEqual(['rose'])
  })

  test('cross-user isolation keeps preferences and designs owner-scoped', async () => {
    const db = mongoose.connection.db
    const savedA = await getSignatureDna({
      action: 'savePreferences',
      preferences: { favoriteNotes: ['rose'] },
    }, ctx(ownerA))
    expect(savedA.preferences.version).toBe(1)
    await db.collection('designs').insertOne({
      ownerId: new mongoose.Types.ObjectId(ownerA),
      kind: 'fragrance',
      name: 'Private Study',
      spec: makeSpec({ top: ['bergamot'], heart: ['jasmine'] }),
      revisionId: new mongoose.Types.ObjectId(),
      version: 1,
    })

    const dnaB = await getSignatureDna({}, ctx(ownerB))
    expect(dnaB.hasData).toBe(false)
    expect(dnaB.preferences.favoriteNotes).toEqual([])
    expect(dnaB.designs).toEqual([])
    expect(dnaB.notes).toEqual([])
    expect(dnaB.recommendations).toEqual([])

    const savedB = await getSignatureDna({
      action: 'savePreferences',
      preferences: { favoriteNotes: ['lemon'] },
    }, ctx(ownerB))
    expect(savedB.preferences.favoriteNotes).toEqual(['lemon'])
    const storedA = await db.collection('scentPreferences').findOne({ _id: ownerA })
    const storedB = await db.collection('scentPreferences').findOne({ _id: ownerB })
    expect(storedA).toMatchObject({ favoriteNotes: ['rose'], version: 1 })
    expect(storedB).toMatchObject({ favoriteNotes: ['lemon'], version: 1 })

    const dnaA = await getSignatureDna({}, ctx(ownerA))
    expect(dnaA.hasData).toBe(true)
    expect(dnaA.preferences.favoriteNotes).toEqual(['rose'])
    expect(dnaA.designs.map(design => design.name)).toEqual(['Private Study'])
    expect(dnaA.notes.some(note => note.noteId === 'jasmine')).toBe(true)

    await getSignatureDna({ action: 'clearPreferences', expectedVersion: 1 }, ctx(ownerB))
    expect(await db.collection('scentPreferences').findOne({ _id: ownerA })).not.toBeNull()
    expect(await db.collection('scentPreferences').findOne({ _id: ownerB })).toBeNull()
    expect((await getSignatureDna({}, ctx(ownerA))).hasData).toBe(true)
  })

  test('drafts and preferences ground Twin recommendations and avoided notes suppress the query', async () => {
    const draft = makeSpec({ top: ['bergamot'], heart: ['rose'], base: ['cedar'] })
    const withDraft = await getSignatureDna({ specs: [draft], limit: 1 }, ctx(ownerD))
    expect(withDraft.hasData).toBe(true)
    expect(withDraft.designs).toEqual([
      { id: 'draft-1', name: 'Draft 1', version: null, revisionId: null },
    ])
    expect(withDraft.recommendations).toHaveLength(1)
    expect(TEST_PERFUMES.some(perfume => perfume.id === withDraft.recommendations[0].perfume.id)).toBe(true)
    expect(withDraft.totalOccurrences).toBe(3)

    const suppressed = await getSignatureDna({
      action: 'savePreferences',
      preferences: {
        favoriteNotes: ['bergamot', 'rose'],
        avoidedNotes: ['bergamot', 'rose'],
      },
    }, ctx(ownerE))
    expect(suppressed.hasData).toBe(true)
    expect(suppressed.recommendations).toEqual([])
    expect(suppressed.recommendationMeta.totalEligible).toBe(0)

    const unknownFavorite = await getSignatureDna({
      action: 'savePreferences',
      preferences: { favoriteNotes: ['not-in-catalog'] },
    }, ctx(ownerD))
    expect(unknownFavorite.recommendations).toEqual([])
  })

  test('getNoteRelations uses the active fixture dataset', async () => {
    const graph = await getNoteRelations({ layer: 'top', minSupport: 1, maxNodes: 4, maxEdges: 6 }, ctx(ownerA))
    expect(graph.meta).toMatchObject({
      datasetVersion: TEST_CATALOGUE_KEY,
      layer: 'top',
      minSupport: 1,
      maxNodes: 4,
      maxEdges: 6,
    })
    expect(graph.nodes.length).toBeLessThanOrEqual(4)
    expect(graph.edges.length).toBeLessThanOrEqual(6)
    expect(graph.meta.sampleSize).toBe(TEST_PERFUMES.length)
  })
})
