/** Where a successful sign-in leads: the internal page that asked for it, otherwise the Wardrobe. */
export function returnPath(from) {
  const internal = typeof from === 'string' && /^\/(?![/\\])/.test(from) && !from.includes('\\')
  return internal && !/^\/(login|register)\/?([?#]|$)/.test(from) ? from : '/wardrobe'
}
