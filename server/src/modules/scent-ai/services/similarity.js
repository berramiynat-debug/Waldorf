import { FragranceSpec } from '@waldorf/contracts'

export const ALGORITHM_VERSION = 'fragrance-twin-v1'
export const WEIGHT_MODE = 'unweighted_set_jaccard'
export const LAYERS = Object.freeze(['top', 'heart', 'base'])
export const DEFAULT_WEIGHTS = Object.freeze({ top: 0.3, heart: 0.4, base: 0.3 })
export const DEFAULT_LAYER_WEIGHTS = DEFAULT_WEIGHTS

function round4(value) {
  const rounded = Math.round((value + Number.EPSILON) * 10000) / 10000
  return Object.is(rounded, -0) ? 0 : rounded
}

function compareStrings(left, right) {
  const a = String(left ?? '')
  const b = String(right ?? '')
  return a < b ? -1 : a > b ? 1 : 0
}

function uniqueSorted(values) {
  if (!Array.isArray(values)) return []
  return [...new Set(values.filter(value => typeof value === 'string'))].sort(compareStrings)
}

function resolveWeights(weights) {
  const source = weights ?? {}
  const resolved = {}
  for (const layer of LAYERS) {
    const weight = source[layer] === undefined ? DEFAULT_WEIGHTS[layer] : source[layer]
    if (typeof weight !== 'number' || !Number.isFinite(weight) || weight < 0) {
      throw new RangeError(`Invalid ${layer} weight.`)
    }
    resolved[layer] = weight
  }
  if (LAYERS.every(layer => resolved[layer] === 0)) {
    throw new RangeError('At least one layer weight must be positive.')
  }
  return resolved
}

function parseSpec(spec) {
  const parsed = FragranceSpec.parse(spec)
  const notes = {
    top: uniqueSorted(parsed.top.map(item => item.noteId)),
    heart: uniqueSorted(parsed.heart.map(item => item.noteId)),
    base: uniqueSorted(parsed.base.map(item => item.noteId)),
  }
  return { parsed, notes }
}

function isUnknownLayer(value) {
  return value === null || value === undefined
}

function evaluateLayer(layer, userNotes, candidateLayer, weight) {
  if (userNotes.length === 0) {
    return {
      result: {
        status: 'skipped_user_empty',
        jaccard: null,
        weight: 0,
        commonNotes: [],
        missingNotes: [],
        extraNotes: isUnknownLayer(candidateLayer) ? [] : uniqueSorted(candidateLayer),
      },
      available: false,
      score: 0,
    }
  }
  if (isUnknownLayer(candidateLayer)) {
    return {
      result: {
        status: 'unknown_candidate',
        jaccard: null,
        weight,
        commonNotes: [],
        missingNotes: [...userNotes],
        extraNotes: [],
      },
      available: false,
      score: 0,
    }
  }
  const candidateNotes = uniqueSorted(candidateLayer)
  const userSet = new Set(userNotes)
  const candidateSet = new Set(candidateNotes)
  const commonNotes = userNotes.filter(noteId => candidateSet.has(noteId))
  const missingNotes = userNotes.filter(noteId => !candidateSet.has(noteId))
  const extraNotes = candidateNotes.filter(noteId => !userSet.has(noteId))
  const union = new Set([...userNotes, ...candidateNotes])
  const jaccard = union.size === 0 ? 0 : commonNotes.length / union.size
  return {
    result: {
      status: jaccard > 0 ? 'overlap' : 'no_overlap',
      jaccard,
      weight,
      commonNotes,
      missingNotes,
      extraNotes,
    },
    available: true,
    score: weight * jaccard,
  }
}

function evaluateCandidate(perfume, userNotes, userWeight, weights) {
  const layers = {}
  let availableWeight = 0
  let weightedSum = 0
  let informativeLayers = 0
  let overlappingLayers = 0
  let unknownLayersCompared = 0

  for (const layer of LAYERS) {
    const weight = weights[layer]
    const { result, available, score } = evaluateLayer(layer, userNotes[layer], perfume?.[layer], weight)
    layers[layer] = result
    if (userNotes[layer].length > 0) {
      informativeLayers += 1
      if (result.status === 'overlap') overlappingLayers += 1
      if (result.status === 'unknown_candidate') unknownLayersCompared += 1
    }
    if (available) {
      availableWeight += weight
      weightedSum += score
    }
  }

  const knownLayers = LAYERS.filter(layer => !isUnknownLayer(perfume?.[layer]))
  const unknownLayers = LAYERS.filter(layer => isUnknownLayer(perfume?.[layer]))
  const rankable = availableWeight > 0 && userWeight > 0
  const score = rankable ? round4((100 * weightedSum) / availableWeight) : 0
  const coverage = rankable ? round4(availableWeight / userWeight) : 0
  const rankScore = rankable ? round4(score * coverage) : 0
  const explanation = rankable
    ? `Unweighted set Jaccard comparison across ${informativeLayers} user layer(s): ` +
      `${overlappingLayers} overlapped, ${unknownLayersCompared} candidate layer(s) unknown and excluded; ` +
      `coverage ${coverage.toFixed(4)} from ${knownLayers.length} known and ${unknownLayers.length} unknown candidate layer(s). ` +
      'Catalog notes are compared as unweighted sets because the archival catalogue has no comparable note intensities.'
    : 'Unweighted set Jaccard comparison: no comparable catalog layers were available, so coverage is 0. ' +
      'Every user-specified layer is unknown in this candidate; catalog notes are compared as unweighted sets.'

  return {
    perfume,
    rankable,
    score,
    coverage,
    rankScore,
    layers,
    knownLayers,
    unknownLayers,
    explanation,
    algorithmVersion: ALGORITHM_VERSION,
    weightMode: WEIGHT_MODE,
  }
}

export function scorePerfume(spec, perfume, options = {}) {
  const { notes: userNotes } = parseSpec(spec)
  const weights = resolveWeights(options.weights)
  const userWeight = LAYERS.reduce((total, layer) => (
    userNotes[layer].length > 0 ? total + weights[layer] : total
  ), 0)
  return evaluateCandidate(perfume, userNotes, userWeight, weights)
}

export function rankPerfumes(spec, perfumes, options = {}) {
  const { notes: userNotes } = parseSpec(spec)
  const weights = resolveWeights(options.weights)
  const userWeight = LAYERS.reduce((total, layer) => (
    userNotes[layer].length > 0 ? total + weights[layer] : total
  ), 0)
  const list = Array.isArray(perfumes) ? perfumes : []
  const scored = list.map(perfume => evaluateCandidate(perfume, userNotes, userWeight, weights))
  const rankable = scored.filter(result => result.rankable)
  const unrankableCount = scored.length - rankable.length
  const included = rankable.filter(result => options.includeZeroOverlap === true || result.score > 0)
  included.sort((left, right) => (
    right.rankScore - left.rankScore ||
    right.score - left.score ||
    right.coverage - left.coverage ||
    compareStrings(left.perfume?.id, right.perfume?.id)
  ))

  // Keep array ergonomics for callers while exposing aggregate counts without
  // changing the serialized matches payload.
  Object.defineProperties(included, {
    items: { value: included, enumerable: false },
    matches: { value: included, enumerable: false },
    unrankableCount: { value: unrankableCount, enumerable: false },
    totalEligible: { value: rankable.length, enumerable: false },
    totalCandidates: { value: scored.length, enumerable: false },
    algorithmVersion: { value: ALGORITHM_VERSION, enumerable: false },
    weightMode: { value: WEIGHT_MODE, enumerable: false },
  })
  return included
}

export const rankFragranceMatches = rankPerfumes
