import { expect, test } from 'vitest'
import { buildNoteGraph } from './reference.js'

test('counts each note and unordered pair once per perfume across observed layers', () => {
  const rows = [
    { id: 'one', top: ['rose', 'wood'], heart: ['rose'], base: null },
    { id: 'two', top: ['wood'], heart: null, base: [] },
    { id: 'unknown', top: null, heart: null, base: null },
  ]
  const notes = new Set(['wood', 'rose', 'citrus'])
  const graph = buildNoteGraph(rows, notes)
  expect(graph).toEqual({
    perfumeCount: 3,
    nodes: [{ id: 'citrus', occurrences: 0 }, { id: 'rose', occurrences: 1 }, { id: 'wood', occurrences: 2 }],
    edges: [{ from: 'rose', to: 'wood', occurrences: 1, weight: 0.5 }],
  })
  expect(buildNoteGraph([...rows].reverse(), notes)).toEqual(graph)
  expect(() => buildNoteGraph(rows, new Set(['rose']))).toThrow('Unresolved note')
  expect(() => buildNoteGraph([rows[0], rows[0]], notes)).toThrow('Duplicate perfume')
})
