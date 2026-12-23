import { makeSampler, MAX_PATTERN_REPEAT, MAX_PATTERN_SCALE, textureSize } from './pattern.js'

const fract = value => value - Math.floor(value)
const modulo = (value, divisor) => ((value % divisor) + divisor) % divisor
const gcd = (a, b) => (b ? gcd(b, a % b) : a)

function rgb(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new RangeError('Use six-digit HEX thread colors.')
  return [1, 3, 5].map(index => Number.parseInt(hex.slice(index, index + 2), 16))
}

// A small seeded generator keeps the same cloth identical on every render.
function noise(seed) {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
}

// The thread count must close both the draft and the tile, or the repeat shows a seam.
export function threadCount(weave, size, threadPx) {
  const step = weave.rows * weave.cols / gcd(weave.rows, weave.cols)
  return Math.max(1, Math.round(size / threadPx / step)) * step
}

// Height of one knit stitch: two legs for a face loop, two bars for a reverse loop.
function stitch(face, fx, fy) {
  const distance = face
    ? Math.abs(Math.abs(fx - 0.5) - (0.36 - 0.26 * fy)) / 0.19
    : Math.abs(fract(fy * 2 + 0.18 * Math.sin(fx * 2 * Math.PI)) - 0.5) / 0.46
  return Math.sqrt(Math.max(0, 1 - Math.min(1, distance) ** 2))
}

/**
 * Pixels for one seamless tile. Every thread takes one pattern color, so motif edges follow the weave.
 * yarnMix is the share of the warp or weft color. It is a visual setting and not a measurement.
 */
export function clothPixels(spec, { size = 512, threadPx = 7, offsets, yarnMix = 0.2, slub = 0.1, relief = false } = {}) {
  textureSize(size)
  const { weave } = spec
  const knit = spec.structure === 'knit'
  const pick = makeSampler({ ...spec.pattern,
    scale: Math.max(0.25, Math.min(MAX_PATTERN_SCALE, spec.pattern.scale)),
    repeat: Math.min(MAX_PATTERN_REPEAT, spec.pattern.repeat) }, offsets)
  const n = threadCount(weave, size, threadPx)
  const warp = rgb(weave.warpColor)
  const weft = rgb(weave.weftColor)
  const random = noise(7)
  const vary = () => Array.from({ length: n }, () => 1 + (random() - 0.5) * 2 * slub)
  const warpTone = vary()
  const weftTone = vary()
  const palette = new Map(spec.pattern.colors.map(hex => [hex.toUpperCase(), rgb(hex)]))
  const colors = Array.from({ length: n * n }, (_, i) =>
    palette.get(pick((i % n + 0.5) / n, (Math.floor(i / n) + 0.5) / n)))
  const lifted = (row, col) => weave.cells[modulo(row, weave.rows) * weave.cols + modulo(col, weave.cols)] === 1
  const data = new Uint8ClampedArray(size * size * 4)
  for (let y = 0; y < size; y += 1) {
    const v = (y + 0.5) / size * n
    const row = Math.floor(v)
    for (let x = 0; x < size; x += 1) {
      const u = (x + 0.5) / size * n
      const col = Math.floor(u)
      const up = lifted(row, col)
      const across = up ? u - col : v - row
      const along = up ? v - row : u - col
      let height
      let light
      if (knit) {
        height = stitch(up, u - col, v - row)
        light = 0.46 + 0.6 * height
      } else {
        const before = up ? lifted(row - 1, col) : !lifted(row, col - 1)
        const after = up ? lifted(row + 1, col) : !lifted(row, col + 1)
        const round = Math.sqrt(Math.max(0, 1 - ((across - 0.5) * 1.86) ** 2))
        const dip = (before ? 1 : Math.min(1, 0.45 + along * 1.6)) * (after ? 1 : Math.min(1, 0.45 + (1 - along) * 1.6))
        const twist = 0.94 + 0.06 * Math.sin((along * 2.2 + across * 1.6 + (up ? row : col)) * 2 * Math.PI)
        height = round * dip
        light = (0.5 + 0.56 * round) * (0.55 + 0.45 * dip) * twist * (up ? 1.03 : 0.95)
      }
      light *= (up ? warpTone[col] : weftTone[row]) * (1 + (random() - 0.5) * 0.07) * 1.06
      const base = colors[row * n + col]
      const yarn = up ? warp : weft
      const index = 4 * (y * size + x)
      for (let channel = 0; channel < 3; channel += 1) {
        data[index + channel] = relief ? 230 * height : (base[channel] * (1 - yarnMix) + yarn[channel] * yarnMix) * light
      }
      data[index + 3] = 255
    }
  }
  return data
}

export function drawCloth(spec, options = {}) {
  const size = options.size ?? 512
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas is unavailable.')
  context.putImageData(new ImageData(clothPixels(spec, { ...options, size }), size, size), 0, 0)
  return canvas
}

/** Outline of a swatch cut with pinking shears, in canvas pixels. */
export function pinkedPath(width, height, tooth = 14) {
  const path = new Path2D()
  const across = Math.max(2, Math.round(width / tooth))
  const down = Math.max(2, Math.round(height / tooth))
  const dx = width / across
  const dy = height / down
  const depth = tooth / 2
  path.moveTo(0, 0)
  for (let i = 0; i < across; i += 1) { path.lineTo((i + 0.5) * dx, depth); path.lineTo((i + 1) * dx, 0) }
  for (let i = 0; i < down; i += 1) { path.lineTo(width - depth, (i + 0.5) * dy); path.lineTo(width, (i + 1) * dy) }
  for (let i = across; i > 0; i -= 1) { path.lineTo((i - 0.5) * dx, height - depth); path.lineTo((i - 1) * dx, height) }
  for (let i = down; i > 0; i -= 1) { path.lineTo(depth, (i - 0.5) * dy); path.lineTo(0, (i - 1) * dy) }
  path.closePath()
  return path
}
