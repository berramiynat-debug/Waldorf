import { expect, test } from 'vitest'
import { CapsuleInput, PlanCreate, PlanListQuery, PlanRestore, PlanUpdate } from '../src/index.js'

const id = 'a1'.repeat(12)
const input = { destination: { city: 'İzmir' }, startDate: '2026-12-28', endDate: '2026-12-30', limit: 4 }

test('a plan input gets safe defaults and keeps the owner out of the payload', () => {
  const plan = PlanCreate.parse({ name: ' Kış gezisi ', input })
  expect(plan).toMatchObject({ name: 'Kış gezisi', input: { includeCatalog: false, market: 'TR', locked: [], excluded: [], manualAssumptions: [] } })
  expect(PlanCreate.safeParse({ name: 'Trip', input, ownerId: id }).success).toBe(false)
})

test('capsule inputs bound the trip, the item limit and the destination', () => {
  for (const change of [
    { endDate: '2026-12-27' }, { endDate: '2027-01-18' }, { limit: 41 }, { limit: -1 }, { locked: [id, id] },
    { destination: {} }, { destination: { city: 'İzmir', coordinates: { latitude: 38, longitude: 27 } } },
    { destination: { coordinates: { latitude: 38, longitude: 27 }, timezone: 'Mars/Base' } },
    { preferences: { comfortLowerC: 24, comfortUpperC: 18 } },
    { manualAssumptions: [{ date: '2026-12-28', conditions: { temperatureMinC: 9, temperatureMaxC: 2 } }] },
  ]) expect(CapsuleInput.safeParse({ ...input, ...change }).success, JSON.stringify(change)).toBe(false)
  expect(CapsuleInput.safeParse({ ...input, endDate: '2027-01-17' }).success).toBe(true)
})

test('updates need the expected version and at least one change; restore names a revision', () => {
  expect(PlanUpdate.safeParse({ expectedVersion: 1 }).success).toBe(false)
  expect(PlanUpdate.safeParse({ name: 'Trip' }).success).toBe(false)
  expect(PlanUpdate.safeParse({ expectedVersion: 1, refresh: true }).success).toBe(true)
  expect(PlanRestore.safeParse({ revisionId: 'latest', expectedVersion: 1 }).success).toBe(false)
  expect(PlanListQuery.parse({})).toEqual({ page: 1, limit: 20 })
})
