import { describe, expect, test } from 'vitest'
import { ATTRIBUTION } from '../services/catalog.js'
import {
  ConstellationQuery, GRAPH_ALGORITHM_VERSION, buildConstellation,
} from '../services/constellation.js'
import { TEST_NOTES, TEST_PERFUMES } from './fixtures.js'

const NOTES = [
  { id: 'bergamot', name: 'Bergamot', family: 'Citrus' },
  { id: 'lemon', name: 'Lemon', family: 'Citrus' },
  { id: 'rose', name: 'Rose', family: 'Floral' },
]

const TINY_PERFUMES = [
  { id: 'p1', top: ['bergamot', 'lemon'], heart: ['rose'], base: null },
  { id: 'p2', top: ['bergamot'], heart: null, base: ['rose'] },
  { id: 'p3', top: ['lemon'], heart: ['rose'], base: ['bergamot'] },
]

test('the query-string flag "false" keeps normalization off, also after the second parse', () => {
  expect(ConstellationQuery.parse({ normalized: 'false' }).normalized).toBe(false)
  expect(ConstellationQuery.parse({ normalized: 'true' }).normalized).toBe(true)
  expect(ConstellationQuery.parse(ConstellationQuery.parse({ normalized: 'false' })).normalized).toBe(false)
  expect(ConstellationQuery.parse({}).normalized).toBe(false)
})

describe('Scent Constellation graph builder', () => {
  test('computes exact co-occurrence counts and deterministic node order', () => {
    const graph = buildConstellation(TINY_PERFUMES, NOTES, { minSupport: 2 })
    expect(graph.edges).toEqual([
      { source: 'bergamot', target: 'rose', count: 3 },
      { source: 'bergamot', target: 'lemon', count: 2 },
      { source: 'lemon', target: 'rose', count: 2 },
    ])
    expect(graph.nodes.map(node => ({
      id: node.id, name: node.name, family: node.family, perfumeCount: node.perfumeCount, degree: node.degree,
    }))).toEqual([
      { id: 'bergamot', name: 'Bergamot', family: 'Citrus', perfumeCount: 3, degree: 2 },
      { id: 'rose', name: 'Rose', family: 'Floral', perfumeCount: 3, degree: 2 },
      { id: 'lemon', name: 'Lemon', family: 'Citrus', perfumeCount: 2, degree: 2 },
    ])
    expect(graph.meta).toEqual({
      algorithmVersion: GRAPH_ALGORITHM_VERSION,
      datasetVersion: null,
      sampleSize: 3,
      unknownLayerCount: 0,
      layer: 'all',
      minSupport: 2,
      maxNodes: 80,
      maxEdges: 250,
      truncated: false,
      attribution: ATTRIBUTION,
      disclaimer: 'Co-occurrence reflects catalog frequency only, not chemical compatibility or causality.',
    })
    for (const node of graph.nodes) {
      expect(node.x).toBeGreaterThanOrEqual(40)
      expect(node.x).toBeLessThanOrEqual(760)
      expect(node.y).toBeGreaterThanOrEqual(40)
      expect(node.y).toBeLessThanOrEqual(460)
      expect(node.x).toBe(Math.round(node.x * 100) / 100)
      expect(node.y).toBe(Math.round(node.y * 100) / 100)
    }
  })

  test('deduplicates notes within a perfume across all layers and counts each pair once', () => {
    const perfumes = [
      { id: 'p1', top: ['rose', 'rose'], heart: ['rose', 'cedar'], base: ['rose'] },
      { id: 'p2', top: ['rose'], heart: ['cedar'], base: null },
    ]
    const notes = [
      { id: 'rose', name: 'Rose', family: 'Floral' },
      { id: 'cedar', name: 'Cedar', family: 'Woody' },
    ]
    const graph = buildConstellation(perfumes, notes, { minSupport: 1 })
    expect(graph.edges).toEqual([{ source: 'cedar', target: 'rose', count: 2 }])
    expect(graph.nodes.map(node => [node.id, node.perfumeCount, node.degree])).toEqual([
      ['cedar', 2, 1],
      ['rose', 2, 1],
    ])
  })

  test('layer-specific mode uses only that layer and counts unknown null layers', () => {
    const perfumes = [
      { id: 'p1', top: ['bergamot', 'lemon'], heart: ['rose'], base: null },
      { id: 'p2', top: ['bergamot'], heart: null, base: null },
      { id: 'p3', top: ['lemon'], heart: ['rose'], base: ['rose'] },
      { id: 'p4', top: null, heart: ['rose'], base: null },
    ]
    const graph = buildConstellation(perfumes, NOTES, {
      layer: 'top', minSupport: 1, maxNodes: 10, maxEdges: 10,
    })
    expect(graph.edges).toEqual([{ source: 'bergamot', target: 'lemon', count: 1 }])
    expect(graph.nodes.map(node => [node.id, node.perfumeCount])).toEqual([
      ['bergamot', 2],
      ['lemon', 2],
    ])
    expect(graph.meta).toMatchObject({ layer: 'top', sampleSize: 3, unknownLayerCount: 1 })
  })

  test('all-layer mode skips all-null perfumes and excludes null layers without counting empty layers', () => {
    const perfumes = [
      { id: 'p1', top: ['bergamot'], heart: ['rose'], base: null },
      { id: 'p2', top: ['bergamot'], heart: ['rose'], base: [] },
      { id: 'p3', top: null, heart: null, base: null },
      { id: 'p4', top: ['orange'], heart: ['rose'], base: ['amber'] },
    ]
    const notes = [...NOTES, { id: 'orange', name: 'Orange', family: 'Citrus' },
      { id: 'amber', name: 'Amber', family: 'Amber' }]
    const graph = buildConstellation(perfumes, notes, { minSupport: 2 })
    expect(graph.edges).toEqual([{ source: 'bergamot', target: 'rose', count: 2 }])
    expect(graph.meta).toMatchObject({ sampleSize: 3, unknownLayerCount: 0, layer: 'all' })
  })

  test('minSupport filters edges while keeping counts exact', () => {
    const two = buildConstellation(TINY_PERFUMES, NOTES, { minSupport: 2 })
    expect(two.edges.map(edge => edge.count)).toEqual([3, 2, 2])
    const three = buildConstellation(TINY_PERFUMES, NOTES, { minSupport: 3 })
    expect(three.edges).toEqual([{ source: 'bergamot', target: 'rose', count: 3 }])
    expect(three.nodes.map(node => node.id).sort()).toEqual(['bergamot', 'rose'])
    const high = buildConstellation(TINY_PERFUMES, NOTES, { minSupport: 100 })
    expect(high.edges).toEqual([])
    expect(high.nodes).toEqual([])
  })

  test('maxNodes and maxEdges are enforced with intact edge references and reproducibility', () => {
    const options = { minSupport: 1, maxNodes: 5, maxEdges: 4 }
    const first = buildConstellation(TEST_PERFUMES, TEST_NOTES, options)
    expect(first.nodes.length).toBeLessThanOrEqual(5)
    expect(first.edges.length).toBeLessThanOrEqual(4)
    expect(first.meta.truncated).toBe(true)
    const nodeIds = new Set(first.nodes.map(node => node.id))
    expect(first.edges.every(edge => nodeIds.has(edge.source) && nodeIds.has(edge.target))).toBe(true)
    const second = buildConstellation([...TEST_PERFUMES].reverse(), [...TEST_NOTES].reverse(), options)
    expect(second).toEqual(first)
  })

  test('focus retains the focus note and its minSupport neighbors', () => {
    const focused = buildConstellation(TINY_PERFUMES, NOTES, { focus: 'bergamot', minSupport: 3 })
    expect(focused.edges).toEqual([{ source: 'bergamot', target: 'rose', count: 3 }])
    expect(focused.nodes.map(node => node.id).sort()).toEqual(['bergamot', 'rose'])
    const isolated = buildConstellation(TINY_PERFUMES, NOTES, { focus: 'lemon', minSupport: 3 })
    expect(isolated.edges).toEqual([])
    expect(isolated.nodes.map(node => node.id)).toEqual(['lemon'])
    expect(isolated.nodes[0].degree).toBe(0)
  })

  test('normalized mode adds Jaccard weights and orders by them', () => {
    const graph = buildConstellation(TINY_PERFUMES, NOTES, { normalized: true, minSupport: 2 })
    expect(graph.edges.map(edge => [edge.source, edge.target, edge.count])).toEqual([
      ['bergamot', 'rose', 3],
      ['bergamot', 'lemon', 2],
      ['lemon', 'rose', 2],
    ])
    expect(graph.edges[0].jaccard).toBeCloseTo(1, 10)
    expect(graph.edges[1].jaccard).toBeCloseTo(2 / 3, 10)
    expect(graph.edges[2].jaccard).toBeCloseTo(2 / 3, 10)
    const plain = buildConstellation(TINY_PERFUMES, NOTES, { minSupport: 2 })
    expect(plain.edges.every(edge => edge.jaccard === undefined)).toBe(true)
  })

  test('family and q filters restrict the note universe', () => {
    const citrus = buildConstellation(TINY_PERFUMES, NOTES, { family: 'Citrus', minSupport: 1 })
    expect(citrus.edges).toEqual([{ source: 'bergamot', target: 'lemon', count: 2 }])
    expect(citrus.nodes.map(node => node.id).sort()).toEqual(['bergamot', 'lemon'])
    const queried = buildConstellation(TINY_PERFUMES, NOTES, { q: 'rose', minSupport: 2 })
    expect(queried.edges).toEqual([])
    expect(queried.nodes).toHaveLength(1)
    expect(queried.nodes[0].id).toBe('rose')
    expect(queried.nodes[0].perfumeCount).toBe(3)
  })

  test('empty catalog and strict query validation behave explicitly', () => {
    const graph = buildConstellation([], [], {})
    expect(graph.nodes).toEqual([])
    expect(graph.edges).toEqual([])
    expect(graph.meta).toMatchObject({
      algorithmVersion: GRAPH_ALGORITHM_VERSION,
      datasetVersion: null,
      sampleSize: 0,
      unknownLayerCount: 0,
      layer: 'all',
      minSupport: 2,
      maxNodes: 80,
      maxEdges: 250,
      truncated: false,
    })
    expect(ConstellationQuery.parse({ minSupport: '3', maxNodes: '10' })).toMatchObject({
      minSupport: 3, maxNodes: 10, maxEdges: 250, normalized: false,
    })
    expect(() => buildConstellation([], [], { unknown: true })).toThrow()
    expect(() => buildConstellation([], [], { layer: 'middle' })).toThrow()
  })
})
