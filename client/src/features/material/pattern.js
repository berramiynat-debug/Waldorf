export const RENDERER_VERSION = 'waldorf-pattern/1'
export const PATTERNS = ['solid', 'stripe', 'plaid', 'floral', 'dot', 'geometric']
export const MAX_TEXTURE_SIZE = 1024
export const MAX_PATTERN_REPEAT = 16
export const MAX_PATTERN_SCALE = 4
const HEX = /^#[0-9a-f]{6}$/i
const fract = value => value - Math.floor(value)

export function validPattern(pattern) {
  return Boolean(pattern && PATTERNS.includes(pattern.kind) && Array.isArray(pattern.colors) &&
    pattern.colors.length >= 1 && pattern.colors.length <= 32 && pattern.colors.every(color => HEX.test(color)) &&
    Number.isFinite(pattern.scale) && pattern.scale >= 0.25 && pattern.scale <= MAX_PATTERN_SCALE &&
    Number.isFinite(pattern.angleDeg) && pattern.angleDeg >= 0 && pattern.angleDeg <= 359 &&
    Number.isInteger(pattern.repeat) && pattern.repeat >= 1 && pattern.repeat <= MAX_PATTERN_REPEAT)
}

export function canonicalPattern(pattern) {
  if (!validPattern(pattern)) throw new RangeError('Use a valid palette, scale, angle and repeat count.')
  return { kind: pattern.kind, colors: pattern.colors.map(color => color.toUpperCase()),
    scale: pattern.scale, angleDeg: pattern.angleDeg, repeat: pattern.repeat }
}

function seedFrom(text) {
  let seed = 2166136261
  for (const char of text) seed = Math.imul(seed ^ char.charCodeAt(0), 16777619)
  return seed >>> 0
}

function seededMotifs(pattern) {
  let state = seedFrom(JSON.stringify([RENDERER_VERSION, pattern.kind, pattern.colors]))
  function random() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
  return Array.from({ length: 4 }, () => ({
    x: random(), y: random(), phase: random() * 2 * Math.PI, radius: 0.095 + random() * 0.065,
  }))
}

export function makeSampler(source, { offsetX = 0, offsetY = 0 } = {}) {
  const pattern = canonicalPattern(source)
  if (![offsetX, offsetY].every(value => Number.isFinite(value) && Math.abs(value) <= 1)) {
    throw new RangeError('Offsets must remain within one repeat.')
  }
  const { colors, kind, scale, repeat, angleDeg } = pattern
  if (kind === 'solid') return () => colors[0]
  const angle = angleDeg * Math.PI / 180
  // Integer projection vectors make opposite edges continuous at every phase.
  const count = Math.max(1, Math.round(repeat / scale))
  const a = Math.round(Math.cos(angle) * count)
  const b = Math.round(Math.sin(angle) * count)
  const motifs = kind === 'floral' ? seededMotifs(pattern) : []
  const color = index => colors[index % colors.length]
  return (u, v) => {
    const x = (u + offsetX) * a + (v + offsetY) * b
    const y = (v + offsetY) * a - (u + offsetX) * b
    const fx = fract(x)
    const fy = fract(y)
    const px = Math.floor(fx * 4)
    const py = Math.floor(fy * 4)
    if (kind === 'stripe') return color(Math.floor(fx * colors.length))
    if (kind === 'plaid') return color((px + py) % 2 ? 1 + Math.floor(fract(fx + fy) * (colors.length - 1)) : 0)
    if (kind === 'dot') return color(Math.hypot(fx - 0.5, fy - 0.5) < 0.23 ? 1 : 0)
    if (kind === 'geometric') return color(Number(Math.abs(fx - 0.5) + Math.abs(fy - 0.5) < 0.38) + Number(px === py))
    const hit = motifs.findIndex(motif => {
      const dx = fract(fx - motif.x + 0.5) - 0.5
      const dy = fract(fy - motif.y + 0.5) - 0.5
      const petal = 0.78 + 0.22 * Math.cos(5 * Math.atan2(dy, dx) + motif.phase)
      return Math.hypot(dx, dy) < motif.radius * petal
    })
    return color(hit + 1)
  }
}

export function textureSize(size) {
  if (!Number.isInteger(size) || size < 16 || size > MAX_TEXTURE_SIZE) {
    throw new RangeError('Texture width must be 16–1024 pixels.')
  }
  return size
}

export async function patternHash(pattern, offsets = {}, cryptoProvider = globalThis.crypto) {
  const { offsetX = 0, offsetY = 0 } = offsets
  makeSampler(pattern, { offsetX, offsetY })
  const bytes = new TextEncoder().encode(JSON.stringify([RENDERER_VERSION, canonicalPattern(pattern), offsetX, offsetY]))
  const hash = await cryptoProvider.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')
}
