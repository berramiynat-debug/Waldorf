import { expect, test } from 'vitest'
import { returnPath } from './returnPath.js'

test('sign-in returns to the room that asked for it', () => {
  for (const path of ['/climate', '/climate/travel', '/forensics', '/perfume?tab=signature', '/runway?look=1', '/wardrobe']) {
    expect(returnPath(path)).toBe(path)
  }
})

test('sign-in ignores missing, external and authentication paths', () => {
  for (const path of [undefined, null, {}, '', 'climate', 'https://example.test', '//example.test', '/\\example.test',
    '/login', '/login?next=1', '/register', '/register/']) {
    expect(returnPath(path)).toBe('/wardrobe')
  }
})
