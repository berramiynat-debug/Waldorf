// Transparent, versioned climate-comfort heuristic (K2).
// Educational comfort guidance only: not medical, safety or performance advice.

export const POLICY_VERSION = 'climate-comfort-v1'

export const DEFAULT_POLICY = Object.freeze({
  version: POLICY_VERSION,
  // Design assumption, not a universal physiological threshold. The user can change it.
  comfortBand: Object.freeze({ lowerC: 18, upperC: 24 }),
  coldSpanC: 15, // lowerC - coldSpanC => full cold stress
  heatSpanC: 12, // upperC + heatSpanC => full heat stress
  sensitivityShiftC: Object.freeze({ neutral: 0, 'runs-cold': 2, 'runs-warm': -2 }),
  activityOffsetC: Object.freeze({ rest: 0, walking: 2, active: 4 }),
  humidHeatPct: 70,
  dampColdPct: 80,
  wetDayMm: 0.5,
  // Only used when a probability is supplied; the shared gateway currently does not request one.
  wetProbabilityPct: 60,
  heavyRainMm: 5,
  breezyKmh: 20,
  windyKmh: 40,
  weights: Object.freeze({ thermal: 0.5, moisture: 0.3, rain: 0.2, wind: 0.1 }),
  gsmReference: Object.freeze({ lightGsm: 80, heavyGsm: 400 }),
  minKnownShare: 0.5,
  compatibleThreshold: 0.5,
  // Single source for layering: both the advice text and the Travel Capsule needs use these cold-stress levels.
  layerThresholds: Object.freeze({ mid: 0.25, outer: 0.4, base: 0.6 }),
})

/**
 * Qualitative fiber traits (heuristic `fiber-trait-heuristic-v1`), keyed by the 14 verified Textile Library
 * fiber IDs (feat/berra-platform server/src/modules/discovery/data/library.json). Other IDs stay unknown.
 * warmth: relative thermal tendency of the fiber in typical apparel fabrics, 0 cool .. 1 insulating.
 * hygroscopic: whether the fiber absorbs moisture vapour readily (high moisture regain).
 * These are general textile-science tendencies, labeled `estimated`, and never replace a garment label
 * or measured property. Water and wind resistance are never derived from fibers.
 */
export const FIBER_TRAITS = Object.freeze({
  cotton: { warmth: 0.35, hygroscopic: true },
  linen: { warmth: 0.15, hygroscopic: true },
  hemp: { warmth: 0.2, hygroscopic: true },
  ramie: { warmth: 0.2, hygroscopic: true },
  jute: { warmth: 0.3, hygroscopic: true },
  viscose: { warmth: 0.25, hygroscopic: true },
  modal: { warmth: 0.25, hygroscopic: true },
  lyocell: { warmth: 0.25, hygroscopic: true },
  silk: { warmth: 0.45, hygroscopic: true },
  wool: { warmth: 0.9, hygroscopic: true },
  polyester: { warmth: 0.5, hygroscopic: false },
  nylon: { warmth: 0.45, hygroscopic: false },
  acrylic: { warmth: 0.75, hygroscopic: false },
  elastane: { warmth: 0.4, hygroscopic: false },
})
export const FIBER_TRAIT_BASIS = 'fiber-trait-heuristic-v1'

const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value))
const round = (value, digits = 3) => Math.round(value * 10 ** digits) / 10 ** digits

export function resolvePreferences(input = {}, policy = DEFAULT_POLICY) {
  const lowerC = Number.isFinite(input.comfortLowerC) ? input.comfortLowerC : policy.comfortBand.lowerC
  const upperC = Number.isFinite(input.comfortUpperC) ? input.comfortUpperC : policy.comfortBand.upperC
  if (upperC <= lowerC) throw new RangeError('The comfort band upper limit must exceed the lower limit.')
  const sensitivity = Object.hasOwn(policy.sensitivityShiftC, input.sensitivity) ? input.sensitivity : 'neutral'
  const activity = Object.hasOwn(policy.activityOffsetC, input.activity) ? input.activity : 'rest'
  const exposure = input.exposure === 'indoor' ? 'indoor' : 'outdoor'
  const shift = policy.sensitivityShiftC[sensitivity]
  return { lowerC: lowerC + shift, upperC: upperC + shift, baseLowerC: lowerC, baseUpperC: upperC,
    sensitivity, activity, exposure, activityOffsetC: policy.activityOffsetC[activity] }
}

/**
 * Converts weather conditions into stress indicators.
 * conditions: { temperatureMinC, temperatureMaxC, humidityMeanPct?, windMaxKmh?, precipitationTotalMm?,
 *   precipitationProbabilityMaxPct?, source: 'forecast'|'manual' }
 */
export function assessConditions(conditions, preferencesInput = {}, policy = DEFAULT_POLICY) {
  const prefs = resolvePreferences(preferencesInput, policy)
  const min = conditions?.temperatureMinC
  const max = conditions?.temperatureMaxC
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    return { known: false, reason: 'Temperature is unavailable for this period.', preferences: prefs }
  }
  if (max < min) throw new RangeError('The maximum temperature is below the minimum.')
  const effMin = min + prefs.activityOffsetC
  const effMax = max + prefs.activityOffsetC
  const cold = clamp((prefs.lowerC - effMin) / policy.coldSpanC)
  const heat = clamp((effMax - prefs.upperC) / policy.heatSpanC)
  const outdoor = prefs.exposure === 'outdoor'
  const humidity = Number.isFinite(conditions.humidityMeanPct) ? conditions.humidityMeanPct : null
  const wind = Number.isFinite(conditions.windMaxKmh) ? conditions.windMaxKmh : null
  const rain = Number.isFinite(conditions.precipitationTotalMm) ? conditions.precipitationTotalMm : null
  const rainProbability = Number.isFinite(conditions.precipitationProbabilityMaxPct)
    ? conditions.precipitationProbabilityMaxPct : null
  const wet = outdoor && ((rain !== null && rain >= policy.wetDayMm) || (rainProbability !== null && rainProbability >= policy.wetProbabilityPct))
  const flags = []
  if (cold > 0) flags.push(cold >= 0.6 ? 'cold' : 'cool')
  if (heat > 0) flags.push(heat >= 0.5 ? 'hot' : 'warm')
  if (heat > 0 && humidity !== null && humidity >= policy.humidHeatPct) flags.push('humid-heat')
  if (cold > 0 && humidity !== null && humidity >= policy.dampColdPct) flags.push('damp-cold')
  if (wet) flags.push(rain !== null && rain >= policy.heavyRainMm ? 'heavy-rain' : 'wet')
  if (outdoor && wind !== null && wind >= policy.breezyKmh) flags.push(wind >= policy.windyKmh ? 'windy' : 'breezy')
  return {
    known: true, cold: round(cold), heat: round(heat), wet, windy: outdoor && wind !== null && wind >= policy.breezyKmh,
    humid: humidity !== null && humidity >= policy.humidHeatPct,
    effectiveMinC: round(effMin, 1), effectiveMaxC: round(effMax, 1), flags,
    missing: [humidity === null && 'humidity', wind === null && 'wind', rain === null && rainProbability === null && 'precipitation']
      .filter(Boolean),
    preferences: prefs, source: conditions.source ?? 'forecast',
  }
}

/** Composition-weighted fiber traits. Unknown fibers reduce the known share; they are never imputed. */
export function fiberProfile(composition = []) {
  let known = 0
  let warmth = 0
  let hygroscopic = 0
  const unknownFibers = []
  for (const { fiberId, pct } of composition) {
    if (!Number.isFinite(pct) || pct <= 0) continue
    const traits = FIBER_TRAITS[fiberId]
    if (!traits) {
      unknownFibers.push(fiberId)
      continue
    }
    known += pct
    warmth += traits.warmth * pct
    hygroscopic += (traits.hygroscopic ? 1 : 0) * pct
  }
  const total = composition.reduce((sum, row) => sum + (Number.isFinite(row.pct) && row.pct > 0 ? row.pct : 0), 0)
  return {
    knownShare: total ? round(known / total) : 0,
    warmth: known ? round(warmth / known) : null,
    hygroscopicShare: known ? round(hygroscopic / known) : null,
    unknownFibers,
  }
}

/** Optional GSM criterion. `gsmStatus` must be measured, observed or user_entered to count. */
function massWarmth(fabric, policy) {
  const gsm = fabric.gsm
  if (!Number.isFinite(gsm) || !['measured', 'observed', 'user_entered'].includes(fabric.gsmStatus)) return null
  const { lightGsm, heavyGsm } = policy.gsmReference
  return { value: round(clamp((gsm - lightGsm) / (heavyGsm - lightGsm))), gsm, status: fabric.gsmStatus }
}

/**
 * Scores one fabric for assessed conditions.
 * fabric: { composition: [{fiberId,pct}]|null, structure?: string|null, gsm?: number|null, gsmStatus?,
 *   waterResistance?: {value:boolean,status:'measured'|'observed'}|null, windResistance?: same }
 */
export function scoreFabric(fabric, assessment, policy = DEFAULT_POLICY) {
  const criteria = []
  const notes = []
  if (!assessment?.known) {
    return { score: null, coverage: 0, rankValue: null, confidence: 'unrankable', criteria,
      notes: [assessment?.reason ?? 'Weather conditions are unknown.'], policyVersion: policy.version }
  }
  const profile = fabric?.composition?.length ? fiberProfile(fabric.composition) : null
  const fibersKnown = profile && profile.knownShare >= policy.minKnownShare
  if (!profile) notes.push('Fiber composition is unknown. Check the garment label.')
  else if (!fibersKnown) notes.push(`Only ${Math.round(profile.knownShare * 100)}% of the composition has documented fiber traits.`)

  // Thermal: ideal warmth rises with cold stress and falls with heat stress.
  const idealWarmth = clamp(0.5 + 0.5 * (assessment.cold - assessment.heat))
  const mass = massWarmth(fabric ?? {}, policy)
  let warmth = null
  const basis = []
  if (fibersKnown) {
    warmth = profile.warmth
    basis.push(FIBER_TRAIT_BASIS)
  }
  if (fabric?.structure === 'pile' && warmth !== null) {
    warmth = round(clamp(warmth + 0.1))
    basis.push('pile-structure +0.1 (heuristic)')
  }
  if (mass && warmth !== null) {
    warmth = round((warmth + mass.value) / 2)
    basis.push(`fabric mass ${mass.gsm} g/m² (${mass.status})`)
  }
  criteria.push({
    key: 'thermal', weight: policy.weights.thermal, required: true,
    score: warmth === null ? null : round(1 - Math.abs(warmth - idealWarmth)),
    status: warmth === null ? 'unknown' : 'estimated',
    detail: { fabricWarmth: warmth, idealWarmth: round(idealWarmth), cold: assessment.cold, heat: assessment.heat },
    basis,
  })

  // Moisture: relevant in heat or humid heat; prefers hygroscopic share (heuristic).
  const moistureRelevant = assessment.heat > 0 || assessment.flags.includes('damp-cold')
  if (moistureRelevant) {
    const share = fibersKnown ? profile.hygroscopicShare : null
    criteria.push({
      key: 'moisture', weight: policy.weights.moisture, required: true,
      score: share === null ? null : round(share), status: share === null ? 'unknown' : 'estimated',
      detail: { hygroscopicShare: share }, basis: share === null ? [] : [FIBER_TRAIT_BASIS],
    })
  }

  // Rain and wind resistance require garment evidence. Fibers alone never establish them.
  for (const [key, relevant, evidence, weight] of [
    ['rain', assessment.wet, fabric?.waterResistance, policy.weights.rain],
    ['wind', assessment.windy, fabric?.windResistance, policy.weights.wind],
  ]) {
    if (!relevant) continue
    const known = evidence && ['measured', 'observed'].includes(evidence.status) && typeof evidence.value === 'boolean'
    criteria.push({
      key, weight, required: true, score: known ? (evidence.value ? 1 : 0) : null,
      status: known ? evidence.status : 'unknown', detail: {},
      basis: known ? ['garment evidence'] : [],
    })
    if (!known) notes.push(key === 'rain'
      ? 'Water resistance is not documented. Choose an outer layer whose label states water resistance.'
      : 'Wind resistance is not documented. Choose an outer layer whose label states wind resistance.')
  }

  const required = criteria.filter(row => row.required)
  const known = required.filter(row => row.score !== null)
  const requiredWeight = required.reduce((sum, row) => sum + row.weight, 0)
  const knownWeight = known.reduce((sum, row) => sum + row.weight, 0)
  const score = knownWeight ? round(100 * known.reduce((sum, row) => sum + row.weight * row.score, 0) / knownWeight, 1) : null
  const coverage = requiredWeight ? round(knownWeight / requiredWeight) : 0
  const thermalKnown = criteria[0].score !== null
  const confidence = !thermalKnown ? 'unrankable' : coverage >= 0.8 ? 'high' : coverage >= 0.5 ? 'medium' : 'low'
  return {
    score, coverage,
    rankValue: thermalKnown && score !== null ? round(score * coverage, 2) : null,
    confidence, criteria, notes, policyVersion: policy.version,
    profile: profile ? { warmth: profile.warmth, hygroscopicShare: profile.hygroscopicShare,
      knownShare: profile.knownShare, unknownFibers: profile.unknownFibers } : null,
  }
}

/** Categorical layering rules (rule table v1). Suggestions are generic, never product claims. */
export function layerSuggestions(assessment, policy = DEFAULT_POLICY) {
  if (!assessment?.known) return [{ rule: 'unknown-weather', text: 'Weather is unknown. Plan layers you can add or remove.', basis: policy.version }]
  const rows = []
  const add = (rule, text) => rows.push({ rule, text, basis: policy.version })
  const levels = policy.layerThresholds
  if (assessment.cold >= levels.base) add('cold', 'Layer a base layer, an insulating mid layer and an outer layer.')
  else if (assessment.cold >= levels.outer) add('cool-outer', 'Add a mid layer and an outer layer.')
  else if (assessment.cold >= levels.mid) add('cool', 'Add a mid layer such as a knit or cardigan.')
  else if (assessment.cold > 0) add('mild-cool', 'Carry a light layer for cooler hours.')
  if (assessment.heat >= 0.5) add('hot', 'Prefer a single light layer and loose fits.')
  else if (assessment.heat > 0) add('warm', 'Prefer lighter fabrics for the warmest hours.')
  if (assessment.cold > 0 && assessment.heat > 0) add('swing', 'Temperatures swing during the day. Choose removable layers.')
  if (assessment.flags.includes('humid-heat')) add('humid', 'Humid heat: moisture-absorbent fibers tend to feel more comfortable (heuristic).')
  if (assessment.wet) add('rain', 'Rain is expected. Use an outer layer whose label states water resistance.')
  if (assessment.windy) add('wind', 'Wind is expected. A closely woven or labeled wind-resistant outer layer helps.')
  if (!rows.length) add('comfortable', 'Conditions are within your comfort band.')
  return rows
}
