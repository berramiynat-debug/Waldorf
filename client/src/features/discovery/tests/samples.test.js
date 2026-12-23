import { expect, test } from 'vitest'
import { describeGaps } from '../samples.js'

const structures = [{ id: 'plain', name: 'Plain weave' }]
const blank = { composition: null, structure: null, measuredGsm: null }

test('missing museum fields are summarized from the records, never as values', () => {
  expect(describeGaps([], structures)).toBe('')
  expect(describeGaps([blank, blank, { ...blank, structure: 'plain' }], structures))
    .toBe('None of these records reports a composition or a mass. 1 of 3 reports a structure (plain weave).')
  expect(describeGaps([blank], structures)).toBe('This record does not report a composition, a structure, or a mass.')
  expect(describeGaps([{ composition: [{ fiberId: 'silk', pct: 100 }], structure: 'plain', measuredGsm: 90 }], structures))
    .toBe('All of them report a composition. All of them report a structure (plain weave). All of them report a mass.')
})
