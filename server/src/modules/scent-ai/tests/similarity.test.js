import mongoose from 'mongoose'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { connectDb } from '../../../config/db.js'
import { startReplicaSet } from '../../../../../tests/support/repl.js'
import {
  ATTRIBUTION, clearCatalogCache, listFamilies, listHouses, loadPermittedNotes, loadPermittedPerfumes,
  readNotes, readPerfume, readPerfumes,
} from '../services/catalog.js'
import { matchFragrance } from '../services/match.js'
import {
  ALGORITHM_VERSION, DEFAULT_WEIGHTS, WEIGHT_MODE, rankPerfumes, scorePerfume,
} from '../services/similarity.js'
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

const candidate = (id, { top = null, heart = null, base = null } = {}) => ({
  id,
  externalId: id,
  house: 'Test House',
  name: `Candidate ${id}`,
  top,
  heart,
  base,
  source: TEST_PERFUMES[0].source,
})

describe('Fragrance Twin pure similarity', () => {
  test('identical fragrance scores 100 with full coverage and deterministic metadata', () => {
    const spec = makeSpec({
      top: ['bergamot', 'lemon'],
      heart: ['rose', 'jasmine'],
      base: ['cedar', 'amber'],
    })
    const result = scorePerfume(spec, TEST_PERFUMES[0])
    expect(result).toMatchObject({
      rankable: true,
      score: 100,
      coverage: 1,
      rankScore: 100,
      knownLayers: ['top', 'heart', 'base'],
      unknownLayers: [],
      algorithmVersion: ALGORITHM_VERSION,
      weightMode: WEIGHT_MODE,
    })
    expect(result.perfume.id).toBe('p-identical-a')
    expect(result.layers.top).toMatchObject({
      status: 'overlap', jaccard: 1, weight: 0.3,
      commonNotes: ['bergamot', 'lemon'], missingNotes: [], extraNotes: [],
    })
    expect(result.layers.heart.jaccard).toBe(1)
    expect(result.layers.heart.weight).toBe(0.4)
    expect(result.layers.base.weight).toBe(0.3)
    expect(result.explanation).toMatch(/Unweighted set Jaccard/i)
    expect(result.explanation).toMatch(/coverage/i)
    expect(ALGORITHM_VERSION).toBe('fragrance-twin-v1')
    expect(WEIGHT_MODE).toBe('unweighted_set_jaccard')
    expect(DEFAULT_WEIGHTS).toEqual({ top: 0.3, heart: 0.4, base: 0.3 })
  })

  test('disjoint candidate is excluded by default and can be included explicitly', () => {
    const spec = makeSpec({ top: ['bergamot'], heart: ['rose'], base: ['cedar'] })
    const disjoint = candidate('disjoint', {
      top: ['iris'], heart: ['vanilla'], base: ['sandalwood'],
    })
    const scored = scorePerfume(spec, disjoint)
    expect(scored).toMatchObject({ rankable: true, score: 0, coverage: 1, rankScore: 0 })
    expect(scored.layers.top.status).toBe('no_overlap')
    expect(scored.layers.top.missingNotes).toEqual(['bergamot'])
    expect(scored.layers.top.extraNotes).toEqual(['iris'])

    const matching = candidate('matching', {
      top: ['bergamot'], heart: ['rose'], base: ['cedar'],
    })
    expect(rankPerfumes(spec, [disjoint, matching]).map(item => item.perfume.id)).toEqual(['matching'])
    const included = rankPerfumes(spec, [disjoint, matching], { includeZeroOverlap: true })
    expect(included.map(item => item.perfume.id)).toEqual(['matching', 'disjoint'])
  })

  test('partial overlap uses deterministic weights and Jaccard values', () => {
    const spec = makeSpec({ top: ['bergamot', 'lemon'], heart: ['rose'], base: [] })
    const partial = candidate('partial', {
      top: ['bergamot', 'orange'],
      heart: ['rose', 'iris'],
      base: null,
    })
    const result = scorePerfume(spec, partial)
    expect(result.layers.top.jaccard).toBeCloseTo(1 / 3, 10)
    expect(result.layers.heart.jaccard).toBe(0.5)
    expect(result.layers.base).toEqual({
      status: 'skipped_user_empty',
      jaccard: null,
      weight: 0,
      commonNotes: [],
      missingNotes: [],
      extraNotes: [],
    })
    expect(result.score).toBe(42.8571)
    expect(result.coverage).toBe(1)
    expect(result.rankScore).toBe(42.8571)
    expect(result.layers.top).toMatchObject({
      commonNotes: ['bergamot'], missingNotes: ['lemon'], extraNotes: ['orange'],
    })
    expect(result.layers.heart).toMatchObject({
      commonNotes: ['rose'], missingNotes: [], extraNotes: ['iris'],
    })
  })

  test('null candidate layers are excluded from the denominator while empty arrays count as no overlap', () => {
    const spec = makeSpec({ top: ['bergamot'], heart: ['rose'], base: ['cedar'] })
    const unknownBase = candidate('null-base', {
      top: ['bergamot'], heart: ['rose'], base: null,
    })
    const emptyBase = candidate('empty-base', {
      top: ['bergamot'], heart: ['rose'], base: [],
    })
    const unknownResult = scorePerfume(spec, unknownBase)
    expect(unknownResult).toMatchObject({
      score: 100, coverage: 0.7, rankScore: 70,
      knownLayers: ['top', 'heart'], unknownLayers: ['base'],
    })
    expect(unknownResult.layers.base).toEqual({
      status: 'unknown_candidate',
      jaccard: null,
      weight: 0.3,
      commonNotes: [],
      missingNotes: ['cedar'],
      extraNotes: [],
    })
    const emptyResult = scorePerfume(spec, emptyBase)
    expect(emptyResult).toMatchObject({
      score: 70, coverage: 1, rankScore: 70,
      knownLayers: ['top', 'heart', 'base'], unknownLayers: [],
    })
    expect(emptyResult.layers.base).toEqual({
      status: 'no_overlap',
      jaccard: 0,
      weight: 0.3,
      commonNotes: [],
      missingNotes: ['cedar'],
      extraNotes: [],
    })
    const ranked = rankPerfumes(spec, [emptyBase, unknownBase])
    expect(ranked.map(item => item.perfume.id)).toEqual(['null-base', 'empty-base'])
  })

  test('unknown layers reduce coverage without awarding agreement for empty user layers', () => {
    const spec = makeSpec({ top: ['bergamot'], heart: [], base: [] })
    const candidateWithExtras = candidate('only-top-known', {
      top: ['bergamot'], heart: ['rose'], base: ['amber'],
    })
    const result = scorePerfume(spec, candidateWithExtras)
    expect(result.score).toBe(100)
    expect(result.coverage).toBe(1)
    expect(result.layers.heart.status).toBe('skipped_user_empty')
    expect(result.layers.heart.extraNotes).toEqual(['rose'])
    expect(result.layers.base.extraNotes).toEqual(['amber'])

    const unknownTop = candidate('unknown-top', {
      top: null, heart: ['rose'], base: null,
    })
    const unknownResult = scorePerfume(spec, unknownTop)
    expect(unknownResult).toMatchObject({ rankable: false, score: 0, coverage: 0, rankScore: 0 })
  })

  test('all unknown candidate layers are unrankable and counted', () => {
    const spec = makeSpec({ top: ['bergamot'], heart: ['rose'], base: ['cedar'] })
    const allNull = candidate('all-null', { top: null, heart: null, base: null })
    const matching = candidate('matching', {
      top: ['bergamot'], heart: ['rose'], base: ['cedar'],
    })
    const scored = scorePerfume(spec, allNull)
    expect(scored.rankable).toBe(false)
    expect(scored.layers.top.status).toBe('unknown_candidate')
    const ranked = rankPerfumes(spec, [allNull, matching])
    expect(Array.isArray(ranked)).toBe(true)
    expect(ranked.map(item => item.perfume.id)).toEqual(['matching'])
    expect(ranked.unrankableCount).toBe(1)
    expect(ranked.totalEligible).toBe(1)
  })

  test('coverage weighting favors coverage over single-layer exact matches', () => {
    const spec = makeSpec({
      top: ['bergamot'], heart: ['rose'], base: ['cedar'],
    })
    const topOnly = candidate('top-only', { top: ['bergamot'], heart: null, base: null })
    const topHeart = candidate('top-heart', {
      top: ['bergamot'], heart: ['rose'], base: null,
    })
    const full = candidate('full', {
      top: ['bergamot'], heart: ['rose'], base: ['cedar'],
    })
    const results = rankPerfumes(spec, [topOnly, topHeart, full])
    expect(results.map(item => item.perfume.id)).toEqual(['full', 'top-heart', 'top-only'])
    expect(results.map(item => item.score)).toEqual([100, 100, 100])
    expect(results.map(item => item.coverage)).toEqual([1, 0.7, 0.3])
    expect(results.map(item => item.rankScore)).toEqual([100, 70, 30])
  })

  test('tie ordering is deterministic by perfume id ascending', () => {
    const spec = makeSpec({ top: ['bergamot'] })
    const candidates = ['z-perfume', 'a-perfume', 'm-perfume'].map(id =>
      candidate(id, { top: ['bergamot'], heart: [], base: [] }))
    const ranked = rankPerfumes(spec, candidates)
    expect(ranked.map(item => item.perfume.id)).toEqual(['a-perfume', 'm-perfume', 'z-perfume'])
    const reversed = rankPerfumes(spec, [...candidates].reverse())
    expect(reversed.map(item => item.perfume.id)).toEqual(['a-perfume', 'm-perfume', 'z-perfume'])
  })

  test('empty layers never award agreement between two empty layers', () => {
    const spec = makeSpec({ heart: ['rose'] })
    const candidateEmptyTopBase = candidate('empty-top-base', {
      top: [], heart: ['rose'], base: [],
    })
    const result = scorePerfume(spec, candidateEmptyTopBase)
    expect(result.score).toBe(100)
    expect(result.coverage).toBe(1)
    expect(result.layers.top.status).toBe('skipped_user_empty')
    expect(result.layers.base.status).toBe('skipped_user_empty')
    const emptyCandidate = candidate('all-empty', { top: [], heart: [], base: [] })
    expect(scorePerfume(spec, emptyCandidate).score).toBe(0)
    expect(scorePerfume(spec, emptyCandidate).coverage).toBe(1)
  })
})

describe('catalog and matchFragrance with isolated MongoDB fixtures', () => {
  let repl

  beforeAll(async () => {
    repl = await startReplicaSet()
    await connectDb(repl.getUri('waldorf_scent_similarity_test'))
    await seedFragranceFixtures(mongoose.connection.db)
  })

  afterAll(async () => {
    await mongoose.disconnect()
    await repl?.stop()
  })

  test('catalog preserves null vs empty layers and supports bounded filters', async () => {
    const { data, meta } = await readPerfumes({ page: 1, limit: 5 })
    expect(data).toHaveLength(5)
    expect(meta).toMatchObject({ page: 1, limit: 5, total: 8, dataVersion: 'test-v1', attribution: ATTRIBUTION })
    const all = await readPerfumes({ limit: 100 })
    expect(all.data).toHaveLength(8)
    expect(all.data.find(row => row.id === 'p-null-c')).toMatchObject({ top: ['bergamot', 'cedar'], heart: null, base: null })
    expect(all.data.find(row => row.id === 'p-empty-d')).toMatchObject({ top: [], heart: ['rose'], base: [] })

    const byHouse = await readPerfumes({ house: 'House Cluster' })
    expect(byHouse.data.map(row => row.id).sort()).toEqual(['p-cluster-f1', 'p-cluster-f2'])
    const byNote = await readPerfumes({ noteId: 'white-musk' })
    expect(byNote.data.map(row => row.id)).toEqual(['p-cluster-f2'])
    const byQ = await readPerfumes({ q: 'solar' })
    expect(byQ.data.map(row => row.id)).toEqual(['p-identical-a'])
    expect(byQ.meta.total).toBe(1)

    const notes = await readNotes({ q: 'jas', page: 1, limit: 1 })
    expect(notes.data).toHaveLength(1)
    expect(notes.data[0].id).toBe('jasmine')
    expect(notes.meta.families).toEqual(['Amber', 'Aromatic', 'Citrus', 'Floral', 'Musk', 'Woody'])
    const floral = await readNotes({ family: 'Floral', limit: 100 })
    expect(floral.data.map(row => row.id).sort()).toEqual(['iris', 'jasmine', 'rose'])
    await expect(readNotes({ $where: 'this.x' })).rejects.toThrow()
    expect(await listHouses()).toEqual(['Atelier Nord', 'House Cluster', 'House Tie', 'Maison Lumen'])
    expect(await listFamilies()).toContain('Woody')

    const perfume = await readPerfume('p-empty-d')
    expect(perfume).toMatchObject({ top: [], heart: ['rose'], base: [] })
    await expect(readPerfume('missing-perfume')).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' })

    const permitted = await loadPermittedPerfumes()
    expect(permitted).toHaveLength(8)
    expect(permitted.map(row => row.id)).toEqual(expect.arrayContaining(['p-identical-a', 'p-null-c']))
    expect(await loadPermittedNotes()).toHaveLength(14)
    expect(permitted.find(row => row.id === 'p-null-c').heart).toBeNull()
    expect(permitted.find(row => row.id === 'p-empty-d').base).toEqual([])
  })

  test('matchFragrance accepts bare and wrapped specs and exposes the complete envelope', async () => {
    const spec = makeSpec({
      top: ['bergamot', 'lemon'],
      heart: ['rose', 'jasmine'],
      base: ['cedar', 'amber'],
    })
    const bare = await matchFragrance(spec, { requestId: 'test' })
    expect(bare.items[0].perfume.id).toBe('p-identical-a')
    expect(bare.items[0].score).toBe(100)
    expect(bare).toMatchObject({
      unrankableCount: 0,
      totalEligible: 8,
      datasetVersion: TEST_CATALOGUE_KEY,
      algorithmVersion: ALGORITHM_VERSION,
      weightMode: WEIGHT_MODE,
      attribution: ATTRIBUTION,
      disclaimers: ['Archival catalog comparison only; not a formula equivalence or allergen guarantee.'],
      meta: { page: 1, limit: 20, total: 8 },
    })
    const wrapped = await matchFragrance({ spec, page: 1, limit: 2 })
    expect(wrapped.items).toHaveLength(2)
    expect(wrapped.meta).toEqual({ page: 1, limit: 2, total: 8 })
    const secondPage = await matchFragrance({ spec, page: 2, limit: 2 })
    expect(secondPage.items).toHaveLength(2)
    expect(secondPage.items[0].perfume.id).not.toBe(wrapped.items[0].perfume.id)
  })

  test('matchFragrance filters by exact house and catalog note family', async () => {
    const spec = makeSpec({
      top: ['bergamot', 'lemon'], heart: ['rose', 'jasmine'], base: ['cedar', 'amber'],
    })
    const byHouse = await matchFragrance({ spec, filters: { house: 'Maison Lumen' } })
    expect(byHouse.items.map(item => item.perfume.id)).toEqual(['p-identical-a', 'p-partial-b'])
    expect(byHouse.totalEligible).toBe(2)
    expect(byHouse.meta.total).toBe(2)
    const byFamily = await matchFragrance({ spec, filters: { family: 'Musk' } })
    expect(byFamily.items.map(item => item.perfume.id)).toEqual(['p-cluster-f2'])
    expect(byFamily.totalEligible).toBe(1)
    const none = await matchFragrance({ spec, filters: { house: 'No Such House' } })
    expect(none.items).toEqual([])
    expect(none.totalEligible).toBe(0)
    expect(none.meta.total).toBe(0)
  })

  test('matchFragrance validates strict input, pagination bounds and unknown note IDs', async () => {
    const spec = makeSpec({ top: ['bergamot'] })
    await expect(matchFragrance({
      spec, filters: { house: 'Maison Lumen' }, extra: true,
    })).rejects.toThrow()
    await expect(matchFragrance({
      spec, filters: { $where: 'return true' },
    })).rejects.toThrow()
    await expect(matchFragrance({ spec, limit: 101 })).rejects.toThrow()
    await expect(matchFragrance(makeSpec({ top: ['not-in-catalog'] }))).rejects.toMatchObject({
      status: 422,
      code: 'UNKNOWN_NOTE_ID',
      details: { noteIds: ['not-in-catalog'] },
    })
  })

  test('empty catalog returns an explicit empty match without throwing', async () => {
    const db = mongoose.connection.db
    await Promise.all([
      db.collection('catalogueMetadata').deleteMany({}),
      db.collection('fragranceNotes').deleteMany({}),
      db.collection('perfumes').deleteMany({}),
    ])
    clearCatalogCache()
    const result = await matchFragrance({ spec: makeSpec({ top: ['bergamot'] }) })
    expect(result.items).toEqual([])
    expect(result.unrankableCount).toBe(0)
    expect(result.totalEligible).toBe(0)
    expect(result.meta.total).toBe(0)
    expect(result.datasetVersion).toBeNull()
    await seedFragranceFixtures(mongoose.connection.db)
  })
})
