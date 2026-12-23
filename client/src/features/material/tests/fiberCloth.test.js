import { expect, test } from 'vitest'
import { clothPixels } from '../cloth.js'
import { fiberCloth, fiberLook } from '../fiberCloth.js'

test('every fiber has a steady, drawable cloth, including fibers added later', () => {
  for (const id of ['cotton', 'wool', 'jute', 'new-fiber', 'constructor']) {
    expect(fiberLook(id)).toEqual(fiberLook(id))
    expect(clothPixels(fiberCloth(id), { size: 32 })).toHaveLength(4096)
  }
  expect(fiberLook('cotton').color).not.toBe(fiberLook('wool').color)
})
