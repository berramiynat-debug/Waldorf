import { describe, expect, it } from 'vitest'
import { rowProgress, WEAVE_ROWS } from '../motion.js'

const rows = progress => Array.from({ length: WEAVE_ROWS }, (_, row) => rowProgress(row, progress))

describe('weaving a changed cloth', () => {
  it('starts with the old cloth and ends with the whole new one', () => {
    expect(rows(0).every(value => value === 0)).toBe(true)
    expect(rows(1).every(value => value === 1)).toBe(true)
  })

  it('weaves from the top down', () => {
    const half = rows(0.5)
    expect(half[0]).toBe(1)
    expect(half.at(-1)).toBe(0)
    expect(half).toEqual([...half].sort((a, b) => b - a))
  })
})
