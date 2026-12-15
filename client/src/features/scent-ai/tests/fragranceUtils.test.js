import { describe, expect, test } from 'vitest'
import { FragranceSpec } from '@waldorf/contracts'
import {
  EMPTY_PYRAMID, MAX_NOTES_PER_LAYER, addNoteToLayer, formatPct, moveNoteToLayer,
  moveNoteWithinLayer, normalizeWeightsSummary, removeNoteFromLayer, setNoteIntensity,
  toFragranceSpec,
} from '../fragranceUtils.js'

function withNotes(pyramid, layer, count) {
  let next = pyramid
  for (let index = 0; index < count; index += 1) {
    next = addNoteToLayer(next, layer, 'note-' + index).pyramid
  }
  return next
}

describe('Fragnet pyramid helpers', () => {
  test('adds notes with default intensity and never mutates input', () => {
    const result = addNoteToLayer(EMPTY_PYRAMID, 'top', 'bergamot')
    expect(result.status).toBe('added')
    expect(result.pyramid.top).toEqual([{ noteId: 'bergamot', intensity: 3 }])
    expect(result.pyramid.heart).toEqual([])
    expect(EMPTY_PYRAMID.top).toEqual([])
    expect(Object.isFrozen(EMPTY_PYRAMID)).toBe(true)
  })

  test('prevents duplicate noteIds within a layer but allows the same note in another layer', () => {
    const first = addNoteToLayer(EMPTY_PYRAMID, 'top', 'rose', 4)
    const duplicate = addNoteToLayer(first.pyramid, 'top', 'rose', 5)
    expect(duplicate.status).toBe('duplicate')
    expect(duplicate.pyramid.top).toEqual([{ noteId: 'rose', intensity: 4 }])

    const crossLayer = addNoteToLayer(duplicate.pyramid, 'heart', 'rose', 2)
    expect(crossLayer.status).toBe('added')
    expect(crossLayer.pyramid.top).toHaveLength(1)
    expect(crossLayer.pyramid.heart).toEqual([{ noteId: 'rose', intensity: 2 }])
  })

  test('enforces the 20-note limit per layer', () => {
    const full = withNotes(EMPTY_PYRAMID, 'top', MAX_NOTES_PER_LAYER)
    expect(full.top).toHaveLength(20)
    const limited = addNoteToLayer(full, 'top', 'one-too-many')
    expect(limited.status).toBe('limit')
    expect(limited.pyramid.top).toHaveLength(20)
    expect(addNoteToLayer(full, 'base', 'one-too-many').status).toBe('added')
  })

  test('removes a note from only the selected layer', () => {
    let pyramid = addNoteToLayer(EMPTY_PYRAMID, 'top', 'rose').pyramid
    pyramid = addNoteToLayer(pyramid, 'heart', 'rose').pyramid
    const next = removeNoteFromLayer(pyramid, 'top', 'rose')
    expect(next.top).toEqual([])
    expect(next.heart).toEqual([{ noteId: 'rose', intensity: 3 }])
  })

  test('moves notes up and down within a layer with boundary no-ops', () => {
    let pyramid = addNoteToLayer(EMPTY_PYRAMID, 'heart', 'a').pyramid
    pyramid = addNoteToLayer(pyramid, 'heart', 'b').pyramid
    pyramid = addNoteToLayer(pyramid, 'heart', 'c').pyramid
    expect(moveNoteWithinLayer(pyramid, 'heart', 'c', 'up').heart.map(item => item.noteId)).toEqual(['a', 'c', 'b'])
    expect(moveNoteWithinLayer(pyramid, 'heart', 'a', 'up').heart.map(item => item.noteId)).toEqual(['a', 'b', 'c'])
    expect(moveNoteWithinLayer(pyramid, 'heart', 'a', 'down').heart.map(item => item.noteId)).toEqual(['b', 'a', 'c'])
    expect(moveNoteWithinLayer(pyramid, 'heart', 'c', 'down').heart.map(item => item.noteId)).toEqual(['a', 'b', 'c'])
  })

  test('moves a note between layers while preserving intensity and respecting duplicates and limits', () => {
    let pyramid = addNoteToLayer(EMPTY_PYRAMID, 'top', 'bergamot', 5).pyramid
    pyramid = addNoteToLayer(pyramid, 'heart', 'rose').pyramid
    const moved = moveNoteToLayer(pyramid, 'top', 'heart', 'bergamot')
    expect(moved.top).toEqual([])
    expect(moved.heart).toEqual([{ noteId: 'rose', intensity: 3 }, { noteId: 'bergamot', intensity: 5 }])

    let duplicateCase = addNoteToLayer(EMPTY_PYRAMID, 'heart', 'bergamot', 5).pyramid
    duplicateCase = addNoteToLayer(duplicateCase, 'base', 'bergamot', 2).pyramid
    const blocked = moveNoteToLayer(duplicateCase, 'heart', 'base', 'bergamot')
    expect(blocked.heart.some(item => item.noteId === 'bergamot')).toBe(true)
    expect(blocked.base.filter(item => item.noteId === 'bergamot')).toEqual([{ noteId: 'bergamot', intensity: 2 }])

    const fullBase = withNotes(EMPTY_PYRAMID, 'base', MAX_NOTES_PER_LAYER)
    const withTop = addNoteToLayer(fullBase, 'top', 'lemon').pyramid
    const fullBlocked = moveNoteToLayer(withTop, 'top', 'base', 'lemon')
    expect(fullBlocked.top.map(item => item.noteId)).toEqual(['lemon'])
    expect(fullBlocked.base).toHaveLength(MAX_NOTES_PER_LAYER)
  })

  test('clamps and validates note intensity as an integer from 1 to 5', () => {
    let pyramid = addNoteToLayer(EMPTY_PYRAMID, 'base', 'oud', 3).pyramid
    expect(setNoteIntensity(pyramid, 'base', 'oud', 0).base[0].intensity).toBe(1)
    expect(setNoteIntensity(pyramid, 'base', 'oud', 9).base[0].intensity).toBe(5)
    expect(setNoteIntensity(pyramid, 'base', 'oud', 4.4).base[0].intensity).toBe(4)
    pyramid = setNoteIntensity(pyramid, 'base', 'oud', 'not-a-number')
    expect(pyramid.base[0].intensity).toBe(3)
    expect(setNoteIntensity(pyramid, 'base', 'missing', 5)).toEqual(pyramid)
  })

  test('toFragranceSpec validates against the shared FragranceSpec contract', () => {
    const empty = toFragranceSpec(EMPTY_PYRAMID)
    expect(empty.success).toBe(false)
    expect(empty.data).toBeNull()
    expect(empty.error).toBeTruthy()

    let pyramid = addNoteToLayer(EMPTY_PYRAMID, 'top', 'bergamot', 4).pyramid
    pyramid = addNoteToLayer(pyramid, 'base', 'cedar', 5).pyramid
    const valid = toFragranceSpec(pyramid)
    expect(valid.success).toBe(true)
    expect(valid.error).toBeNull()
    expect(FragranceSpec.safeParse(valid.data).success).toBe(true)
    expect(valid.data).toMatchObject({
      top: [{ noteId: 'bergamot', intensity: 4 }],
      heart: [],
      base: [{ noteId: 'cedar', intensity: 5 }],
      bottleStyle: 'Flacon Classique',
    })

    const emptyBottle = toFragranceSpec({ ...pyramid, bottleStyle: '   ' })
    expect(emptyBottle.success).toBe(true)
    expect(emptyBottle.data.bottleStyle).toBe('Flacon Classique')

    const invalid = toFragranceSpec({ ...pyramid, bottleStyle: 'x'.repeat(121) })
    expect(invalid.success).toBe(false)
    expect(invalid.data).toBeNull()
    expect(invalid.error).toBeTruthy()
  })
})

describe('normalized intensity display helpers', () => {
  test('formatPct clamps fractions to whole percentages', () => {
    expect(formatPct(0)).toBe('0%')
    expect(formatPct(0.5)).toBe('50%')
    expect(formatPct(0.426)).toBe('43%')
    expect(formatPct(2)).toBe('100%')
    expect(formatPct(Number.NaN)).toBe('0%')
  })

  test('normalizeWeightsSummary computes proportions within each layer', () => {
    const summary = normalizeWeightsSummary([
      { noteId: 'a', intensity: 2 },
      { noteId: 'b', intensity: 3 },
    ])
    expect(summary).toEqual([
      { noteId: 'a', intensity: 2, weight: 0.4, pct: '40%' },
      { noteId: 'b', intensity: 3, weight: 0.6, pct: '60%' },
    ])
    expect(normalizeWeightsSummary([])).toEqual([])
  })
})
