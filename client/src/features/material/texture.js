import * as THREE from 'three'
import { makeSampler, MAX_PATTERN_REPEAT, MAX_PATTERN_SCALE, RENDERER_VERSION, textureSize } from './pattern.js'

export function drawTile(spec, { size = 256, offsets, construction = true, boundedLegacy = false } = {}) {
  textureSize(size)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas is unavailable.')
  const pattern = boundedLegacy ? {
    ...spec.pattern,
    scale: Math.max(0.25, Math.min(MAX_PATTERN_SCALE, spec.pattern.scale)),
    repeat: Math.min(MAX_PATTERN_REPEAT, spec.pattern.repeat),
  } : spec.pattern
  const pick = makeSampler(pattern, offsets)
  const image = ctx.createImageData(size, size)
  const palette = new Map(spec.pattern.colors.map(hex => [hex.toUpperCase(), rgb(hex)]))
  const weave = construction ? spec.weave : null
  const warp = weave && rgb(weave.warpColor)
  const weft = weave && rgb(weave.weftColor)
  const repeats = weave ? Math.max(1, Math.floor(size / (Math.max(weave.cols, weave.rows) * 6))) : 1
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = (x + 0.5) / size
      const v = (y + 0.5) / size
      const base = palette.get(pick(u, v))
      const index = 4 * (y * size + x)
      let yarn = base
      let blend = 0
      if (weave) {
        const row = Math.floor(v * repeats * weave.rows)
        const col = Math.floor(u * repeats * weave.cols)
        const lift = weave.cells[(row % weave.rows) * weave.cols + (col % weave.cols)] === 1
        yarn = lift ? warp : weft
        const coordinate = spec.structure === 'knit'
          ? u * repeats * weave.cols + Math.sin(v * repeats * 2 * Math.PI) * 0.25
          : lift ? u * repeats * weave.cols : v * repeats * weave.rows
        blend = 0.15 + 0.17 * Math.sin((coordinate - Math.floor(coordinate)) * Math.PI)
      }
      for (let channel = 0; channel < 3; channel += 1) {
        image.data[index + channel] = base[channel] * (1 - blend) + yarn[channel] * blend
      }
      image.data[index + 3] = 255
    }
  }
  ctx.putImageData(image, 0, 0)
  return canvas
}

function rgb(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new RangeError('Use six-digit HEX thread colors.')
  return [1, 3, 5].map(index => Number.parseInt(hex.slice(index, index + 2), 16))
}

export function drawRepeat(canvas, tile, { zoom = 1, size = 512 } = {}) {
  if (!Number.isFinite(zoom) || zoom < 0.5 || zoom > 4) throw new RangeError('Zoom must be 0.5–4.')
  textureSize(size)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas is unavailable.')
  canvas.width = size
  canvas.height = size
  const side = Math.round(size * zoom / 3)
  for (let y = 0; y < size; y += side) {
    for (let x = 0; x < size; x += side) ctx.drawImage(tile, x, y, side, side)
  }
}

export function renderTexture(spec, { size = 512, offsets } = {}) {
  const canvas = drawTile(spec, { size, offsets, boundedLegacy: true })
  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.colorSpace = THREE.SRGBColorSpace
  texture.userData.rendererVersion = RENDERER_VERSION
  return texture
}
