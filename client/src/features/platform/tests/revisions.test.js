import { expect, test } from 'vitest'
import { describeRevision, revisionLines } from '../revisions.js'

const spec = {
  composition: [{ fiberId: 'cotton', pct: 70 }, { fiberId: 'wool', pct: 30 }], structure: 'twill',
  pattern: { kind: 'plaid', colors: ['#354C41', '#A1AD98'], scale: 1, angleDeg: 0, repeat: 2 },
  weave: { rows: 2, cols: 2, cells: [0, 1, 1, 0], warpColor: '#354C41', weftColor: '#A1AD98' },
  targetGsm: null, use: null, modelId: 'dress', sources: [],
}
const snapshot = { name: 'Moss check', favorite: false, kind: 'fabric', spec }

test('fabric revision text comes only from fields that differ', () => {
  expect(describeRevision(snapshot, structuredClone(snapshot))).toEqual([])
  const next = { ...snapshot, name: 'İpek Şal', favorite: true, spec: { ...spec,
    composition: [{ fiberId: 'cotton', pct: 60 }, { fiberId: 'wool', pct: 35 }, { fiberId: 'elastane', pct: 5 }],
    pattern: { ...spec.pattern, repeat: 4 }, targetGsm: 210 } }
  expect(describeRevision(snapshot, next)).toEqual(['Renamed to İpek Şal', 'Cotton lowered to 60%', 'Wool raised to 35%',
    'Elastane added at 5%', 'Pattern repeat set to 4', 'Mass target set to 210 g/m²', 'Added to favorites'])
  expect(describeRevision(next, snapshot)).toContain('Mass target removed')
  expect(describeRevision(next, snapshot)).toContain('Elastane removed')
})

test('fragrance revision text names the note and its layer', () => {
  const scent = { top: [{ noteId: 'bergamot', intensity: 3 }, { noteId: 'pink-pepper', intensity: 2 }], heart: [], base: [], bottleStyle: 'classic', sources: [] }
  const before = { name: 'Gül', favorite: false, kind: 'fragrance', spec: scent }
  const change = patch => describeRevision(before, { ...before, spec: { ...scent, ...patch } })
  expect(change({ heart: [{ noteId: 'rose', intensity: 4 }] })).toEqual(['Rose added to heart'])
  expect(change({ top: [{ noteId: 'bergamot', intensity: 5 }] })).toEqual(['Bergamot set to 5 of 5 in top', 'Pink pepper removed from top'])
  expect(change({ top: scent.top.toReversed() })).toEqual(['Top notes reordered'])
})

test('lines are newest first and stay empty when nothing recorded a change', () => {
  const revision = (version, patch = {}) => ({ id: String(version), version, snapshot: { ...snapshot, ...patch } })
  expect(revisionLines([revision(1), revision(3, { name: 'B', favorite: true }), revision(2)]).map(item => [item.revision.version, item.line]))
    .toEqual([[3, 'Renamed to B and 1 more'], [2, ''], [1, 'First save']])
  // Without the first snapshot there is nothing to compare the oldest one with.
  expect(revisionLines([revision(5)])[0].line).toBe('')
})
