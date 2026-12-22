import { Perfume, FragranceSpec } from '@waldorf/contracts'
import { describe, expect, test } from 'vitest'
import { ATTRIBUTION } from '../services/catalog.js'
import { GRAPH_ALGORITHM_VERSION, buildConstellation } from '../services/constellation.js'
import {
  FragranceMatchInput, FragranceMatchItem, FragranceMatchResult, matchFragrance, normalizeMatchInput,
} from '../services/match.js'
import {
  ALGORITHM_VERSION, WEIGHT_MODE, rankPerfumes,
} from '../services/similarity.js'
import {
  Preferences, SIGNATURE_VERSION, SignatureDna, SignatureInput,
} from '../services/signature.js'
import { TEST_NOTES, TEST_PERFUMES } from './fixtures.js'

const makeSpec = ({ top = [], heart = [], base = [] } = {}) => ({
  top: top.map(noteId => ({ noteId, intensity: 3 })),
  heart: heart.map(noteId => ({ noteId, intensity: 3 })),
  base: base.map(noteId => ({ noteId, intensity: 3 })),
  bottleStyle: 'glass',
  sources: [],
})

describe('scent-ai shared contract conformance', () => {
  test('fixtures satisfy shared Perfume/FragranceSpec and preserve null vs empty layers', () => {
    expect(TEST_PERFUMES).toHaveLength(8)
    const parsed = TEST_PERFUMES.map(perfume => Perfume.parse(perfume))
    expect(parsed).toHaveLength(8)
    expect(parsed.find(perfume => perfume.id === 'p-null-c')).toMatchObject({ heart: null, base: null })
    expect(parsed.find(perfume => perfume.id === 'p-empty-d')).toMatchObject({ top: [], base: [] })
    const spec = FragranceSpec.parse(makeSpec({ top: ['bergamot'], heart: ['rose'], base: ['cedar'] }))
    expect(spec.top[0].noteId).toBe('bergamot')
    expect(() => FragranceSpec.parse(makeSpec())).toThrow()
    expect(() => FragranceSpec.parse({ ...makeSpec({ top: ['bergamot'] }), extra: true })).toThrow()
    expect(() => FragranceSpec.parse({
      ...makeSpec({ top: ['bergamot', 'bergamot'] }),
    })).toThrow()
    expect(TEST_NOTES).toHaveLength(14)
    expect(new Set(TEST_NOTES.map(note => note.family))).toEqual(
      new Set(['Citrus', 'Floral', 'Woody', 'Amber', 'Musk', 'Aromatic']),
    )
  })

  test('matchFragrance has the registered service signature and strict input contract', () => {
    expect(typeof matchFragrance).toBe('function')
    expect(matchFragrance.length).toBe(2)
    expect(ATTRIBUTION).toBe('Scento — https://www.scento.com/perfume-database')
    const spec = makeSpec({ top: ['bergamot'] })
    const bare = normalizeMatchInput(spec)
    expect(bare).toEqual({ spec })
    expect(FragranceMatchInput.parse(bare)).toMatchObject({
      filters: {}, page: 1, limit: 20,
    })
    expect(FragranceMatchInput.parse({ spec, filters: { house: 'Maison Lumen' }, page: 2, limit: 100 }))
      .toMatchObject({ page: 2, limit: 100 })
    expect(() => FragranceMatchInput.parse({ spec, extra: true })).toThrow()
    expect(() => FragranceMatchInput.parse({ spec, filters: { $where: 'x' } })).toThrow()
    expect(() => FragranceMatchInput.parse({ spec, limit: 101 })).toThrow()
    expect(() => FragranceMatchInput.parse({ spec, page: 0 })).toThrow()
  })

  test('Fragrance Twin result DTO validates against shared Perfume and local match schema', () => {
    const spec = makeSpec({
      top: ['bergamot', 'lemon'], heart: ['rose', 'jasmine'], base: ['cedar', 'amber'],
    })
    const ranked = rankPerfumes(spec, TEST_PERFUMES)
    expect(ranked.length).toBeGreaterThan(0)
    expect(ALGORITHM_VERSION).toBe('fragrance-twin-v1')
    expect(WEIGHT_MODE).toBe('unweighted_set_jaccard')
    const item = FragranceMatchItem.parse(ranked[0])
    expect(() => Perfume.parse(item.perfume)).not.toThrow()
    const result = FragranceMatchResult.parse({
      items: ranked.slice(0, 2),
      unrankableCount: ranked.unrankableCount,
      totalEligible: ranked.totalEligible,
      datasetVersion: 'test-catalogue-key-v1',
      algorithmVersion: ALGORITHM_VERSION,
      weightMode: WEIGHT_MODE,
      attribution: ATTRIBUTION,
      disclaimers: ['Archival catalog comparison only; not a formula equivalence or allergen guarantee.'],
      meta: { page: 1, limit: 2, total: ranked.length },
    })
    expect(result.items).toHaveLength(2)
    expect(() => FragranceMatchResult.parse({ ...result, weightMode: 'weighted' })).toThrow()
    expect(() => FragranceMatchResult.parse({ ...result, items: [{ ...result.items[0], perfume: {} }] }))
      .toThrow()
  })

  test('constellation contract exposes deterministic graph shape', () => {
    expect(GRAPH_ALGORITHM_VERSION).toBe('scent-constellation-v1')
    const graph = buildConstellation(TEST_PERFUMES, TEST_NOTES, { maxNodes: 3, maxEdges: 2 })
    expect(graph.meta.algorithmVersion).toBe(GRAPH_ALGORITHM_VERSION)
    expect(graph.nodes.length).toBeLessThanOrEqual(3)
    expect(graph.edges.length).toBeLessThanOrEqual(2)
    for (const node of graph.nodes) {
      expect(typeof node.id).toBe('string')
      expect(Number.isFinite(node.x)).toBe(true)
      expect(Number.isFinite(node.y)).toBe(true)
    }
  })

  test('Signature DNA input and output DTOs are strict and share match item contracts', () => {
    expect(SignatureInput.parse({})).toEqual({
      action: 'compute', limit: 5,
    })
    expect(SignatureInput.parse({ action: 'savePreferences', expectedVersion: 0, preferences: {} }))
      .toMatchObject({
        action: 'savePreferences',
        expectedVersion: 0,
        preferences: { favoriteNotes: [], avoidedNotes: [], favoriteHouses: [], styleContext: null },
      })
    expect(Preferences.parse({ favoriteNotes: ['rose'] })).toEqual({
      favoriteNotes: ['rose'], avoidedNotes: [], favoriteHouses: [], styleContext: null,
    })
    expect(() => SignatureInput.parse({ action: 'compute', extra: true })).toThrow()
    expect(() => SignatureInput.parse({ action: 'unknown' })).toThrow()
    expect(() => SignatureInput.parse({ limit: 21 })).toThrow()
    expect(() => Preferences.parse({ favoriteNotes: ['Not A Slug'] })).toThrow()

    const spec = makeSpec({ top: ['bergamot'], heart: ['rose'], base: ['cedar'] })
    const item = FragranceMatchItem.parse(rankPerfumes(spec, TEST_PERFUMES)[0])
    const disclaimers = ['Archival catalog comparison only; not a formula equivalence or allergen guarantee.']
    const emptyDna = SignatureDna.parse({
      hasData: false,
      algorithmVersion: SIGNATURE_VERSION,
      preferences: {
        favoriteNotes: [], avoidedNotes: [], favoriteHouses: [],
        styleContext: null, version: 0, updatedAt: null,
      },
      totalOccurrences: 0,
      layers: { top: 0, heart: 0, base: 0 },
      notes: [],
      families: [],
      topFamilies: [],
      designs: [],
      distributions: {
        totalOccurrences: 0,
        layers: { top: 0, heart: 0, base: 0 },
        notes: [],
        families: [],
      },
      recommendations: [],
      recommendationMeta: {
        datasetVersion: null,
        algorithmVersion: ALGORITHM_VERSION,
        weightMode: WEIGHT_MODE,
        attribution: ATTRIBUTION,
        disclaimers,
        totalEligible: 0,
        unrankableCount: 0,
        total: 0,
      },
      disclaimers,
    })
    expect(emptyDna.hasData).toBe(false)
    const populated = SignatureDna.parse({
      ...emptyDna,
      hasData: true,
      preferences: {
        favoriteNotes: ['rose'], avoidedNotes: [], favoriteHouses: [],
        styleContext: 'Evening', version: 1, updatedAt: '2026-01-01T00:00:00.000Z',
      },
      totalOccurrences: 1,
      layers: { top: 0, heart: 1, base: 0 },
      notes: [{
        noteId: 'rose', name: 'Rose', family: 'Floral',
        top: 0, heart: 1, base: 0, total: 1, frequency: 1,
      }],
      families: [{ family: 'Floral', count: 1, frequency: 1 }],
      topFamilies: [{ family: 'Floral', count: 1, frequency: 1 }],
      designs: [{ id: 'draft-1', name: 'Draft 1', version: null, revisionId: null }],
      distributions: {
        totalOccurrences: 1,
        layers: { top: 0, heart: 1, base: 0 },
        notes: [{
          noteId: 'rose', name: 'Rose', family: 'Floral',
          top: 0, heart: 1, base: 0, total: 1, frequency: 1,
        }],
        families: [{ family: 'Floral', count: 1, frequency: 1 }],
      },
      recommendations: [item],
    })
    expect(populated.recommendations[0].perfume.id).toBe(item.perfume.id)
    expect(() => SignatureDna.parse({ ...emptyDna, extra: true })).toThrow()
  })
})
