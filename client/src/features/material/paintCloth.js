import { drawCloth, pinkedPath } from './cloth.js'

const cache = new Map()
const LIMIT = 40

// The same fabric is drawn once and reused at every place that shows it.
function clothTile(spec, options) {
  const key = JSON.stringify([spec.structure, spec.pattern, spec.weave, options])
  const tile = cache.get(key) ?? drawCloth(spec, options)
  cache.delete(key)
  cache.set(key, tile)
  if (cache.size > LIMIT) cache.delete(cache.keys().next().value)
  return tile
}

// Vertical fold shadows for hanging cloth, deeper toward the hem.
function shadeFolds(context, width, height, count) {
  const across = context.createLinearGradient(0, 0, width, 0)
  const steps = Math.round(40 * count)
  for (let i = 0; i <= steps; i += 1) {
    const x = i / steps
    const wave = Math.sin(x * count * 15.7 + 0.6) + 0.5 * Math.sin(x * count * 27 + 1.3)
    const gray = Math.round(255 * (0.8 + 0.133 * wave))
    across.addColorStop(x, `rgb(${gray} ${gray} ${gray})`)
  }
  const down = context.createLinearGradient(0, 0, 0, height)
  down.addColorStop(0, '#c9c9c9')
  down.addColorStop(0.1, '#ffffff')
  down.addColorStop(1, '#dedede')
  context.globalCompositeOperation = 'multiply'
  for (const shade of [across, down]) {
    context.fillStyle = shade
    context.fillRect(0, 0, width, height)
  }
}

/** Fills a canvas with cloth. All lengths are CSS pixels. */
export function paintCloth(canvas, spec, { width, height, repeat = 120, thread = 4, offsets, pinked = false, folds = false }) {
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas is unavailable.')
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  canvas.width = Math.max(1, Math.round(width * dpr))
  canvas.height = Math.max(1, Math.round(height * dpr))
  const size = Math.min(1024, Math.round(repeat * dpr))
  const tile = clothTile(spec, { size, threadPx: thread * size / repeat, offsets })
  if (pinked) context.clip(pinkedPath(canvas.width, canvas.height, 12 * dpr))
  const pattern = context.createPattern(tile, 'repeat')
  pattern.setTransform(new DOMMatrix().scale(repeat * dpr / size))
  context.fillStyle = pattern
  context.fillRect(0, 0, canvas.width, canvas.height)
  // A fold keeps its width, so wider cloth gets more of them.
  if (folds) shadeFolds(context, canvas.width, canvas.height, Math.max(1, width / 260))
}
