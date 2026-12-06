import { expect, test } from 'vitest'
import { Composition, Credentials, CollectionInput, FragranceSpec, Pattern, Source, Weave } from '../src/index.js'

test('basis points, unique fibers and stable IDs are enforced', () => {
  expect(Composition.safeParse([{ fiberId: 'cotton', pct: 51.02 }, { fiberId: 'wool', pct: 48.98 }]).success).toBe(true)
  for (const items of [
    [{ fiberId: 'cotton', pct: 99.99 }],
    [{ fiberId: 'Cotton', pct: 100 }],
    [{ fiberId: 'cotton', pct: 50 }, { fiberId: 'cotton', pct: 50 }],
    [{ fiberId: 'wool', pct: 0.001 }, { fiberId: 'cotton', pct: 99.999 }],
  ]) expect(Composition.safeParse(items).success).toBe(false)
})

test('sources, palette, weave and notes validate', () => {
  expect(Source.safeParse({ provider: 'test', externalId: 'x', url: null, fetchedAt: '2026-12-06T00:00:00Z',
    mode: 'live', license: 'test', rights: 'allowed' }).success).toBe(false)
  expect(Pattern.parse({ kind: 'solid', colors: ['#aabbcc'], scale: 1, angleDeg: 0, repeat: 1 }).colors).toEqual(['#AABBCC'])
  expect(Weave.safeParse({ rows: 2, cols: 2, cells: [1], warpColor: '#AABBCC', weftColor: '#AABBCC' }).success).toBe(false)
  expect(FragranceSpec.safeParse({ top: [], heart: [], base: [], bottleStyle: 'glass', sources: [] }).success).toBe(false)
})

test('slot membership and privilege field rejection', () => {
  const a = '000000000000000000000001'
  const b = '000000000000000000000002'
  expect(CollectionInput.safeParse({ name: 'Podyum', lookIds: [a], slots: [{ slot: 0, lookId: b, light: 'day' }] }).success).toBe(false)
  expect(Credentials.safeParse({ email: 'a@example.test', password: 'password', role: 'admin' }).success).toBe(false)
})
