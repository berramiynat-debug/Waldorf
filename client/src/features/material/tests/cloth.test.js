import { describe, expect, it } from 'vitest'
import { clothPixels, threadCount } from '../cloth.js'
import { knitRepeat, wovenRepeat } from '../weave.js'

const fabric = (weave, structure = 'twill', pattern = {}) => ({ structure,
  weave: { ...weave, warpColor: '#26364F', weftColor: '#A1AD98' },
  pattern: { kind: 'plaid', colors: ['#354C41', '#A1AD98'], scale: 1, angleDeg: 0, repeat: 2, ...pattern } })

describe('cloth renderer', () => {
  it('draws the same cloth for the same fabric', () => {
    const spec = fabric(wovenRepeat('twill', 4, 4, 1))
    expect(clothPixels(spec, { size: 64 })).toEqual(clothPixels(spec, { size: 64 }))
  })
  it('closes the draft across the tile', () => {
    for (const weave of [wovenRepeat('plain', 2, 2), wovenRepeat('satin', 5, 5, 2), { rows: 3, cols: 4 }]) {
      const count = threadCount(weave, 512, 7)
      expect([count % weave.rows, count % weave.cols]).toEqual([0, 0])
    }
  })
  it('changes when one lift or the construction changes', () => {
    const spec = fabric(wovenRepeat('twill', 4, 4, 1))
    const cells = spec.weave.cells.map((cell, i) => i ? cell : 1 - cell)
    const base = clothPixels(spec, { size: 64 })
    expect(clothPixels({ ...spec, weave: { ...spec.weave, cells } }, { size: 64 })).not.toEqual(base)
    expect(clothPixels(fabric(knitRepeat('rib'), 'knit'), { size: 64 })).not.toEqual(base)
  })
  it('keeps historic patterns outside the current limits drawable', () => {
    const spec = fabric(wovenRepeat('plain', 2, 2), 'plain', { scale: 9, repeat: 40 })
    expect(clothPixels(spec, { size: 32 })).toHaveLength(4096)
  })
})
