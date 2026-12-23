import * as THREE from 'three'
import { drawCloth } from './cloth.js'
import { makeSampler, MAX_PATTERN_REPEAT, MAX_PATTERN_SCALE, RENDERER_VERSION, textureSize } from './pattern.js'

/** One repeat as a canvas. With construction on, the threads of the weave are drawn; otherwise only the flat pattern. */
export function drawTile(spec, { size = 256, offsets, construction = true, boundedLegacy = false } = {}) {
  textureSize(size)
  const pattern = boundedLegacy ? {
    ...spec.pattern,
    scale: Math.max(0.25, Math.min(MAX_PATTERN_SCALE, spec.pattern.scale)),
    repeat: Math.min(MAX_PATTERN_REPEAT, spec.pattern.repeat),
  } : spec.pattern
  const pick = makeSampler(pattern, offsets)
  if (construction) return drawCloth({ ...spec, pattern }, { size, offsets })
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas is unavailable.')
  const image = ctx.createImageData(size, size)
  const palette = new Map(spec.pattern.colors.map(hex => [hex.toUpperCase(), rgb(hex)]))
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      image.data.set([...palette.get(pick((x + 0.5) / size, (y + 0.5) / size)), 255], 4 * (y * size + x))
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
