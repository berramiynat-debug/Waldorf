import { FragranceSpec } from '@waldorf/contracts'

export const MAX_NOTES_PER_LAYER = 20
export const PYRAMID_LAYERS = ['top', 'heart', 'base']
export const BOTTLE_STYLES = [
  'Flacon Classique',
  'Lalique Or',
  'Baccarat Rouge',
  'Archival Apothecary',
  'Gilded Atomizer',
  'Porcelain Flacon',
]
export const EMPTY_PYRAMID = Object.freeze({
  top: Object.freeze([]),
  heart: Object.freeze([]),
  base: Object.freeze([]),
  bottleStyle: 'Flacon Classique',
  sources: Object.freeze([]),
})

function clampIntensity(value, fallback = 3) {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(5, Math.max(1, Math.round(number)))
}

function cloneLayer(items) {
  if (!Array.isArray(items)) return []
  return items
    .filter(item => item && typeof item.noteId === 'string' && item.noteId.length > 0)
    .map(item => ({ noteId: item.noteId, intensity: clampIntensity(item.intensity) }))
}

function clonePyramid(pyramid) {
  const source = pyramid || EMPTY_PYRAMID
  return {
    top: cloneLayer(source.top),
    heart: cloneLayer(source.heart),
    base: cloneLayer(source.base),
    bottleStyle: typeof source.bottleStyle === 'string' && source.bottleStyle.trim()
      ? source.bottleStyle.trim()
      : EMPTY_PYRAMID.bottleStyle,
    sources: Array.isArray(source.sources) ? source.sources.map(item => ({ ...item })) : [],
  }
}

function assertLayer(layer) {
  if (!PYRAMID_LAYERS.includes(layer)) throw new TypeError('Unknown pyramid layer: ' + String(layer))
}

export function addNoteToLayer(pyramid, layer, noteId, intensity = 3) {
  assertLayer(layer)
  const next = clonePyramid(pyramid)
  if (typeof noteId !== 'string' || noteId.length === 0) return { pyramid: next, status: 'duplicate' }
  if (next[layer].some(item => item.noteId === noteId)) return { pyramid: next, status: 'duplicate' }
  if (next[layer].length >= MAX_NOTES_PER_LAYER) return { pyramid: next, status: 'limit' }
  next[layer].push({ noteId, intensity: clampIntensity(intensity) })
  return { pyramid: next, status: 'added' }
}

export function removeNoteFromLayer(pyramid, layer, noteId) {
  assertLayer(layer)
  const next = clonePyramid(pyramid)
  next[layer] = next[layer].filter(item => item.noteId !== noteId)
  return next
}

export function moveNoteWithinLayer(pyramid, layer, noteId, direction) {
  assertLayer(layer)
  if (direction !== 'up' && direction !== 'down') return clonePyramid(pyramid)
  const next = clonePyramid(pyramid)
  const items = next[layer]
  const index = items.findIndex(item => item.noteId === noteId)
  if (index < 0) return next
  const target = direction === 'up' ? index - 1 : index + 1
  if (target < 0 || target >= items.length) return next
  const [item] = items.splice(index, 1)
  items.splice(target, 0, item)
  return next
}

export function moveNoteToLayer(pyramid, fromLayer, toLayer, noteId) {
  assertLayer(fromLayer)
  assertLayer(toLayer)
  const next = clonePyramid(pyramid)
  if (fromLayer === toLayer) return next
  const source = next[fromLayer]
  const index = source.findIndex(item => item.noteId === noteId)
  if (index < 0) return next
  const target = next[toLayer]
  if (target.some(item => item.noteId === noteId)) return next
  if (target.length >= MAX_NOTES_PER_LAYER) return next
  const [item] = source.splice(index, 1)
  target.push(item)
  return next
}

export function setNoteIntensity(pyramid, layer, noteId, intensity) {
  assertLayer(layer)
  const next = clonePyramid(pyramid)
  const item = next[layer].find(entry => entry.noteId === noteId)
  if (!item) return next
  item.intensity = clampIntensity(intensity, item.intensity)
  return next
}

export function toFragranceSpec(pyramid) {
  const source = pyramid || EMPTY_PYRAMID
  const candidate = {
    top: cloneLayer(source.top),
    heart: cloneLayer(source.heart),
    base: cloneLayer(source.base),
    bottleStyle: typeof source.bottleStyle === 'string' && source.bottleStyle.trim()
      ? source.bottleStyle.trim()
      : EMPTY_PYRAMID.bottleStyle,
    sources: Array.isArray(source.sources) ? source.sources : [],
  }
  const total = candidate.top.length + candidate.heart.length + candidate.base.length
  if (total === 0) return { success: false, data: null, error: 'Choose at least one note.' }
  const parsed = FragranceSpec.safeParse(candidate)
  if (!parsed.success) {
    return {
      success: false,
      data: null,
      error: parsed.error.issues[0]?.message || 'Check the fragrance pyramid.',
    }
  }
  return { success: true, data: parsed.data, error: null }
}

/** Reads a catalog note ID as words. Names from the catalog are used where they are loaded. */
export const noteLabel = id => String(id).charAt(0).toUpperCase() + String(id).slice(1).replaceAll('-', ' ')

export function formatPct(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return '0%'
  const clamped = Math.min(1, Math.max(0, number))
  return Math.round(clamped * 100) + '%'
}

export function normalizeWeightsSummary(layerItems) {
  const items = Array.isArray(layerItems) ? layerItems : []
  const total = items.reduce((sum, item) => sum + clampIntensity(item?.intensity), 0)
  return items.map(item => {
    const intensity = clampIntensity(item?.intensity)
    const weight = total > 0 ? intensity / total : 0
    return {
      noteId: item?.noteId,
      intensity,
      weight,
      pct: formatPct(weight),
    }
  })
}
