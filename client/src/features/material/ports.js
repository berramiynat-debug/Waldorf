import { MAX_FIBERS } from './blend.js'
import { RENDERER_VERSION } from './pattern.js'

const hexPattern = /^#[0-9a-f]{6}$/i
const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const paletteFields = new Set(['version', 'colors', 'sourceRef'])
const labelFields = new Set(['version', 'composition', 'sourceRef', 'reviewed'])
const validText = value => typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 160 &&
  !/[\p{Cc}\p{Cf}]/u.test(value)
const permittedKeys = (value, keys) => Object.keys(value).every(key => keys.has(key))

export function parsePaletteHandoff(value) {
  if (!value || value.version !== 1 || !permittedKeys(value, paletteFields) || !validText(value.sourceRef) ||
    !Array.isArray(value.colors) || value.colors.length === 0 || value.colors.length > 32) {
    throw new RangeError('Use a version 1 palette with a source reference and up to 32 colors.')
  }
  const colors = value.colors.map(row => {
    if (!row || typeof row.hex !== 'string' || !hexPattern.test(row.hex) ||
      !Number.isFinite(row.proportion) || row.proportion <= 0 || row.proportion > 1) {
      throw new RangeError('Palette colors need HEX values and proportions between 0 and 1.')
    }
    return { hex: row.hex.toUpperCase(), proportion: row.proportion }
  })
  if (new Set(colors.map(row => row.hex)).size !== colors.length ||
    Math.abs(colors.reduce((sum, row) => sum + row.proportion, 0) - 1) > 0.005) {
    throw new RangeError('Use distinct palette colors with proportions totaling 1.')
  }
  return { version: 1, sourceRef: value.sourceRef.trim(), colors }
}

export function parseLabelHandoff(value) {
  if (!value || value.version !== 1 || !permittedKeys(value, labelFields) || value.reviewed !== true ||
    !validText(value.sourceRef) || !Array.isArray(value.composition) ||
    !value.composition.length || value.composition.length > MAX_FIBERS) {
    throw new RangeError('Use a reviewed version 1 label with a source reference.')
  }
  const composition = value.composition.map(row => {
    if (!row || typeof row.fiberId !== 'string' || row.fiberId.length > 80 || !slug.test(row.fiberId) ||
      !Number.isFinite(row.pct) || row.pct <= 0 || row.pct > 100 || Number(row.pct.toFixed(2)) !== row.pct) {
      throw new RangeError('Use canonical fiber IDs and positive percentages with two decimal places.')
    }
    return { fiberId: row.fiberId, pct: row.pct }
  })
  if (new Set(composition.map(row => row.fiberId)).size !== composition.length) throw new RangeError('Remove duplicate fiber IDs.')
  if (composition.reduce((sum, row) => sum + Math.round(row.pct * 100), 0) > 10000) {
    throw new RangeError('The reviewed label cannot exceed 100%.')
  }
  return { version: 1, reviewed: true, sourceRef: value.sourceRef.trim(), composition }
}

export function ghostCutHandoff(spec, widthMm) {
  if (widthMm !== null && (!Number.isFinite(widthMm) || widthMm <= 0 || widthMm > 100000)) {
    throw new RangeError('Use a fabric width between 0 and 100000 mm.')
  }
  return { version: 1, widthMm, structure: spec.structure, widthStatus: widthMm === null ? 'unavailable' : 'user_entered' }
}

export function renderHandoff(spec) {
  return { spec, modelId: spec.modelId, rendererVersion: RENDERER_VERSION, repeatScale: 'visual-approximation' }
}
