import { expect, test } from 'vitest'
import { FabricSpec } from '@waldorf/contracts'
import { draftSpec, historyReducer, isWorkspaceReplay, newDraft, parseLocalDraft, startDraftHistory } from '../draft.js'
import { massBars } from '../massBars.js'
import { cases } from './material-unit.mjs'
import { checkBlend, remainingShare } from '../blend.js'

for (const [name, run] of cases) test(name, run)

const initialSpec = draftSpec({ ...newDraft(), composition: [{ fiberId: 'cotton', pct: '100', locked: false }] }).spec
const withPattern = (spec, kind) => ({ ...spec, pattern: { ...spec.pattern, kind } })
const source = { provider: 'Fixture', externalId: 'fixture-1', url: 'https://example.test/product/1',
  fetchedAt: '2026-12-12T12:00:00Z', mode: 'snapshot', license: 'Fixture', rights: 'allowed' }
const origin = { productId: '000000000000000000000001', dataVersion: 'fixture-1', composition: initialSpec.composition, source }

test('the mass chart scales known values and keeps unknown mass out of the bars', () => {
  const profile = target => ({ propertyMetrics: [{ key: 'target-gsm', value: target }], comparedSamples: [
    { id: 'a', name: 'Sample A', measuredGsm: 400 }, { id: 'b', name: 'Sample B', measuredGsm: null }] })
  expect(massBars(profile(100), profile(null)).map(row => [row.key, row.value, row.share])).toEqual([
    ['target', 100, 0.25], ['pinned', null, null], ['a', 400, 1], ['b', null, null]])
  const empty = { propertyMetrics: [{ key: 'target-gsm', value: null }], comparedSamples: [] }
  expect(massBars(empty)).toEqual([{ key: 'target', label: 'Your target', kind: 'target', value: null, share: null }])
})

test('a fresh workspace transfer wins over an older local draft without discarding undo', () => {
  for (const catalogOrigin of [undefined, origin]) {
    const previous = { ...initialSpec, catalogOrigin }
    const saved = { draft: newDraft(previous, 'Prior draft'), workspaceReceipt: previous }
    const incoming = withPattern(previous, 'plaid')
    const replayed = isWorkspaceReplay(incoming, previous, saved.workspaceReceipt)
    const state = startDraftHistory({ workspace: incoming, saved, replayed })
    expect(state.draft.pattern.kind).toBe('plaid')
    // Before Platform merges, Foundation has no CatalogOrigin field. A
    // synthetic payload with that field is not a valid motif-only publication.
    expect(state.draft.name).toBe(!catalogOrigin || 'catalogOrigin' in FabricSpec.shape ? 'Prior draft' : '')
    expect(state.draft.catalogOrigin).toEqual(catalogOrigin ?? null)
    expect(historyReducer(state, { type: 'undo' }).draft.name).toBe('Prior draft')
  }
})

test('reopening Studio keeps edits after a transfer; the same spec can be sent again in this session', () => {
  const incoming = withPattern(initialSpec, 'stripe')
  const edited = newDraft(withPattern(incoming, 'dot'))
  const cached = { draft: edited, workspaceReceipt: incoming }
  const restored = structuredClone(incoming)
  const replayed = isWorkspaceReplay(restored, null, cached.workspaceReceipt)
  expect(startDraftHistory({ workspace: restored, saved: cached, replayed }).draft).toBe(edited)
  const sentAgain = structuredClone(incoming)
  expect(isWorkspaceReplay(sentAgain, restored, cached.workspaceReceipt)).toBe(false)
  expect(startDraftHistory({ workspace: sentAgain, saved: cached, replayed: false }).draft.pattern.kind).toBe('stripe')
})

test('an active Studio imports an updated workspace snapshot and saves the receipt across undo', () => {
  const state = startDraftHistory({ workspace: initialSpec })
  const next = withPattern(initialSpec, 'floral')
  const received = historyReducer(state, { type: 'receive', spec: next })
  expect(received.draft.pattern.kind).toBe('floral')
  const undone = historyReducer(received, { type: 'undo' })
  expect(undone.draft.pattern.kind).toBe('solid')
  expect(undone.workspaceReceipt).toBe(next)
})

test('motif-only handoffs preserve the working name and local-only details, but a different blend starts a new draft', () => {
  const draft = { ...newDraft(initialSpec, 'Working cloth'), widthMm: '1200', density: '20', finish: 'Matte',
    offsets: { offsetX: 0.2, offsetY: -0.3 }, composition: [{ ...newDraft(initialSpec).composition[0], locked: true }] }
  const incoming = withPattern(initialSpec, 'floral')
  const state = startDraftHistory({ workspace: incoming, saved: { draft }, replayed: false })
  expect(state.draft).toEqual({ ...draft, pattern: incoming.pattern })
  const published = historyReducer(state, { type: 'published', spec: incoming })
  expect(published).toBe(state)
  const next = withPattern(incoming, 'stripe')
  const received = historyReducer(state, { type: 'receive', spec: next })
  expect(received.draft).toEqual({ ...draft, pattern: next.pattern })
  const different = { ...next, composition: [{ fiberId: 'wool', pct: 100 }] }
  expect(historyReducer(received, { type: 'receive', spec: different }).draft).toEqual(newDraft(different))
  const withdrawn = historyReducer(received, { type: 'published', spec: null })
  expect(withdrawn.past).toBe(received.past)
  expect(withdrawn.draft).toBe(received.draft)
  expect(withdrawn.workspaceReceipt).toBeNull()
})

test('local draft validation preserves partial edits and rejects obsolete shapes and invalid source data', () => {
  const draft = newDraft({ ...initialSpec, catalogOrigin: origin }, 'Working draft')
  draft.composition[0].pct = ''
  const valid = { version: 0, draft, workspaceReceipt: initialSpec }
  expect(parseLocalDraft(valid, 0)).toEqual({ draft, workspaceReceipt: initialSpec })
  expect(parseLocalDraft(valid, 1)).toBeNull()
  expect(parseLocalDraft({ ...valid, draft: { name: 'Old shape' } }, 0)).toBeNull()
  expect(parseLocalDraft({ ...valid, draft: { ...draft, composition: [null] } }, 0)).toBeNull()
  expect(parseLocalDraft({ ...valid, draft: { ...draft, weave: { ...draft.weave, cells: [] } } }, 0)).toBeNull()
  expect(parseLocalDraft({ ...valid, draft: { ...draft, catalogOrigin: { ...origin,
    source: { ...source, url: 'ftp://example.test/product/1' } } } }, 0)).toBeNull()
})

test('an owned design keeps its server provenance even when a new workspace offer is waiting', () => {
  const loaded = { spec: { ...initialSpec, catalogOrigin: origin }, name: 'Saved design' }
  const saved = { draft: newDraft(withPattern(initialSpec, 'geometric'), 'Local edit'), workspaceReceipt: null }
  const state = startDraftHistory({ loaded, saved, workspace: withPattern(initialSpec, 'plaid') })
  expect(state.draft).toMatchObject({ name: 'Local edit', pattern: { kind: 'geometric' }, catalogOrigin: origin })
})

test('the share offered to an added fiber keeps two decimals and restores with the local draft', () => {
  const rows = pct => [{ fiberId: 'cotton', pct, locked: false }]
  expect(remainingShare(rows('8.04'))).toBe('91.96')
  expect(remainingShare([])).toBe('100')
  expect(remainingShare(rows('100'))).toBe('0')
  for (let points = 1; points < 10000; points += 1) {
    const first = rows(String(points / 100))
    expect(checkBlend([...first, { fiberId: 'wool', pct: remainingShare(first), locked: false }])).toBe('')
  }
  const composition = [...rows('8.04'), { fiberId: 'wool', pct: remainingShare(rows('8.04')), locked: false }]
  const draft = { ...newDraft(initialSpec), composition }
  expect(parseLocalDraft({ version: 0, draft, workspaceReceipt: null }, 0)?.draft.composition).toEqual(composition)
})
