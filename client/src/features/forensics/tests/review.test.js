import { expect, test } from 'vitest'
import { nextPending, pointsIfApproved, reviewKey } from '../lib/review.js'

const boxes = ['approved', 'pending', 'rejected', 'pending'].map((status, i) => ({ id: 'd' + i, status }))
const target = field => ({ closest: () => field })

test('the next candidate is the next undecided one, going round once', () => {
  expect(nextPending(boxes, 'd1')).toBe('d3')
  expect(nextPending(boxes, 'd3')).toBe('d1')
  expect(nextPending(boxes, 'unknown')).toBe('d1')
  expect(nextPending(boxes.slice(0, 2), 'd1')).toBeNull()
  expect(nextPending([], 'd1')).toBeNull()
})

test('points need a scale and a profile and never fall back to a number', () => {
  const profile = { holeBreakpointMm: 25.4, holePoints: [2, 4], lengthBreakpointsMm: [75, 150, 230], lengthPoints: [1, 2, 3, 4] }
  const box = { type: 'hole', boxPx: { x: 0, y: 0, w: 68, h: 60 } }
  expect(pointsIfApproved(box, 2, profile)).toBe(4)
  expect(pointsIfApproved({ ...box, type: 'stain' }, 2, profile)).toBe(1)
  expect(pointsIfApproved(box, null, profile)).toBeNull()
  expect(pointsIfApproved(box, 2, null)).toBeNull()
})

test('review keys stay out of fields, browser shortcuts and key repeat', () => {
  const press = (key, more) => reviewKey({ key, target: target(null), ...more })
  expect(['a', 'A', 'r', 'ArrowRight', 'ArrowLeft', 'x'].map(key => press(key))).toEqual(['approve', 'approve', 'reject', 'next', 'previous', null])
  expect(press('a', { repeat: true })).toBeNull()
  expect(press('a', { ctrlKey: true })).toBeNull()
  for (const type of ['text', 'number', 'checkbox', 'select-one']) {
    expect(press('a', { target: target({ type }) })).toBeNull()
    expect(press('ArrowRight', { target: target({ type }) })).toBeNull()
  }
  // The type choice keeps its arrow keys, and a letter still decides.
  expect(press('ArrowRight', { target: target({ type: 'radio' }) })).toBeNull()
  expect(press('r', { target: target({ type: 'radio' }) })).toBe('reject')
})
