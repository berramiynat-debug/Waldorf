import { MAX_CAPSULE_ITEMS } from '@waldorf/contracts'
import { assessConditions, DEFAULT_POLICY, scoreFabric } from './comfort.js'
import { EXPOSED_CATEGORIES, productFabric, productSummary } from './garments.js'

export const CAPSULE_VERSION = 'capsule-greedy-v1'

// Need weights (documented in docs/api/climate.md). Rain protection can only be met by documented evidence.
export const NEED_WEIGHTS = Object.freeze({ top: 3, bottom: 3, mid: 2, outer: 2, base: 1, 'rain-protection': 2 })
export const DEFAULT_SLOT_CAPS = Object.freeze({ top: 4, mid: 2, bottom: 3, onepiece: 2, outer: 2, base: 2 })
export const MAX_LIMIT = MAX_CAPSULE_ITEMS
export const MAX_CANDIDATES = 400
const COVERS = Object.freeze({ top: ['top', 'onepiece'], bottom: ['bottom', 'onepiece'], mid: ['mid'],
  outer: ['outer'], base: ['base'], 'rain-protection': [] })
// Layering rule: inner layers are judged against heat only, because warmth comes from mid and outer layers.
export const INNER_LAYER_SLOTS = Object.freeze(['base', 'top'])
export function slotAssessment(assessment, slot) {
  return assessment.known && INNER_LAYER_SLOTS.includes(slot) ? { ...assessment, cold: 0 } : assessment
}

export class CapsuleInputError extends Error {
  constructor(code, message, details) {
    super(message)
    Object.assign(this, { code, details })
  }
}

/** Needs for one day from the K2 assessment (documented thresholds). */
export function dayNeeds(assessment, policy = DEFAULT_POLICY) {
  const needs = ['top', 'bottom']
  if (!assessment.known) return needs
  const levels = policy.layerThresholds
  if (assessment.cold >= levels.mid) needs.push('mid')
  if (assessment.cold >= levels.outer || assessment.wet || assessment.windy) needs.push('outer')
  if (assessment.cold >= levels.base) needs.push('base')
  if (assessment.wet) needs.push('rain-protection')
  return needs
}

function unmetReason(need, assessment) {
  if (need === 'rain-protection') return 'No packed item has documented water resistance. Check outer-layer labels.'
  const condition = assessment.known ? assessment.flags.join(', ') || 'mild' : 'unknown weather'
  return `No selected ${need} item is compatible with ${condition} conditions.`
}

/**
 * days: [{ date, conditions: {temperatureMinC,...}|null, source: 'forecast'|'manual'|'unknown' }]
 * candidates: Product DTOs with `origin` 'wardrobe' | 'catalog'
 */
export function buildCapsule({ days, candidates, limit, locked = [], excluded = [], preferences = {},
  slotCaps = DEFAULT_SLOT_CAPS, policy = DEFAULT_POLICY }) {
  if (!Number.isInteger(limit) || limit < 0 || limit > MAX_LIMIT) {
    throw new CapsuleInputError('INVALID_LIMIT', `Choose an item limit from 0 to ${MAX_LIMIT}.`)
  }
  if (!days?.length) throw new CapsuleInputError('NO_DAYS', 'The trip has no days.')
  const conflicts = locked.filter(id => excluded.includes(id))
  if (conflicts.length) {
    throw new CapsuleInputError('LOCK_EXCLUDE_CONFLICT', 'An item cannot be locked and excluded at once.', { ids: conflicts })
  }
  if (candidates.length > MAX_CANDIDATES) {
    throw new CapsuleInputError('TOO_MANY_CANDIDATES', `Use at most ${MAX_CANDIDATES} candidate items.`)
  }

  const assessments = days.map(day => ({ ...day,
    assessment: day.conditions ? assessConditions({ ...day.conditions, source: day.source }, preferences, policy)
      : { known: false, reason: 'No forecast or manual assumption for this date.' } }))

  // Candidate items with per-day compatibility.
  const warnings = []
  const skipped = []
  const items = new Map()
  for (const product of candidates) {
    if (!product?.id || items.has(product.id)) continue
    const summary = productSummary(product, product.origin ?? 'catalog')
    if (excluded.includes(product.id)) {
      skipped.push({ id: product.id, reason: 'Excluded by you.' })
      continue
    }
    if (!summary.slot) {
      skipped.push({ id: product.id, reason: summary.slotReason })
      continue
    }
    const fabric = productFabric(product)
    const exposed = EXPOSED_CATEGORIES.includes(String(product.category).toLowerCase())
    const perDay = assessments.map(({ assessment }) => {
      if (!assessment.known) return { compatible: true, weatherUnknown: true, score: null }
      const result = scoreFabric(fabric, slotAssessment(assessment, summary.slot), policy)
      const thermal = result.criteria.find(row => row.key === 'thermal')?.score ?? null
      const compatible = thermal !== null && thermal >= policy.compatibleThreshold && !(exposed && assessment.cold >= 0.4)
      return { compatible, weatherUnknown: false, score: result.score, thermal }
    })
    if (perDay.every(day => !day.weatherUnknown && day.score === null)) {
      skipped.push({ id: product.id, reason: 'Shell composition is unknown, so climate compatibility cannot be assessed.' })
      continue
    }
    items.set(product.id, { id: product.id, summary, perDay,
      comfortSum: perDay.reduce((sum, day) => sum + (day.score ?? 0), 0) })
  }

  // Universe of (day, need) pairs.
  const needs = []
  assessments.forEach(({ assessment }, dayIndex) => {
    for (const need of dayNeeds(assessment, policy)) needs.push({ key: dayIndex + ':' + need, dayIndex, need, weight: NEED_WEIGHTS[need] })
  })
  const covers = (item, need) => COVERS[need.need].includes(item.summary.slot) && item.perDay[need.dayIndex].compatible

  const selected = []
  const covered = new Set()
  const slotCount = {}
  const take = (item, lockedItem) => {
    const gained = needs.filter(need => !covered.has(need.key) && covers(item, need))
    gained.forEach(need => covered.add(need.key))
    slotCount[item.summary.slot] = (slotCount[item.summary.slot] ?? 0) + 1
    selected.push({ ...item, locked: lockedItem, coveredNeeds: gained.map(need => need.key),
      marginalWeight: gained.reduce((sum, need) => sum + need.weight, 0) })
  }

  const lockedItems = []
  for (const id of locked) {
    const item = items.get(id)
    if (item) lockedItems.push(item)
    else warnings.push({ code: 'LOCKED_UNAVAILABLE', message: `Locked item ${id} is not an eligible candidate.`, id })
  }
  let feasible = true
  if (lockedItems.length > limit) {
    feasible = false
    warnings.push({ code: 'LOCKS_EXCEED_LIMIT',
      message: `You locked ${lockedItems.length} items but the limit is ${limit}. Raise the limit or unlock items.` })
  } else {
    lockedItems.sort((a, b) => a.id.localeCompare(b.id)).forEach(item => take(item, true))
    for (const [slot, count] of Object.entries(slotCount)) {
      if (count > (slotCaps[slot] ?? Infinity)) warnings.push({ code: 'LOCKS_EXCEED_SLOT_CAP', message: `Locked ${slot} items exceed the usual cap.` })
    }
    while (selected.length < limit) {
      let best = null
      for (const item of items.values()) {
        if (selected.some(row => row.id === item.id)) continue
        if ((slotCount[item.summary.slot] ?? 0) >= (slotCaps[item.summary.slot] ?? Infinity)) continue
        const gain = needs.reduce((sum, need) => sum + (!covered.has(need.key) && covers(item, need) ? need.weight : 0), 0)
        if (gain <= 0) continue
        if (!best || gain > best.gain || (gain === best.gain && (item.comfortSum > best.item.comfortSum ||
            (item.comfortSum === best.item.comfortSum && item.id.localeCompare(best.item.id) < 0)))) best = { item, gain }
      }
      if (!best) break
      take(best.item, false)
    }
  }

  // Daily outfits from the selected capsule.
  const byScore = dayIndex => (a, b) => (b.perDay[dayIndex].score ?? -1) - (a.perDay[dayIndex].score ?? -1) || a.id.localeCompare(b.id)
  const dayPlans = assessments.map(({ date, source, assessment }, dayIndex) => {
    const pool = slot => selected.filter(item => item.summary.slot === slot && item.perDay[dayIndex].compatible).sort(byScore(dayIndex))
    const outfit = {}
    const required = dayNeeds(assessment, policy)
    const top = pool('top')[0]
    const bottom = pool('bottom')[0]
    const onepiece = pool('onepiece')[0]
    const mean = (...rows) => rows.reduce((sum, row) => sum + (row.perDay[dayIndex].score ?? 0), 0) / rows.length
    if (onepiece && (!top || !bottom || mean(onepiece) > mean(top, bottom))) outfit.onepiece = onepiece.id
    else {
      if (top) outfit.top = top.id
      if (bottom) outfit.bottom = bottom.id
    }
    for (const slot of ['base', 'mid', 'outer']) {
      if (required.includes(slot) && pool(slot)[0]) outfit[slot] = pool(slot)[0].id
    }
    const met = need => need === 'top' ? Boolean(outfit.top || outfit.onepiece) : need === 'bottom'
      ? Boolean(outfit.bottom || outfit.onepiece) : need !== 'rain-protection' && Boolean(outfit[need])
    const unmet = required.filter(need => !met(need)).map(need => ({ need, reason: unmetReason(need, assessment) }))
    return { date, source, conditions: assessment.known ? {
      cold: assessment.cold, heat: assessment.heat, wet: assessment.wet, windy: assessment.windy, flags: assessment.flags,
    } : null, weatherKnown: assessment.known, note: assessment.known ? null : assessment.reason, needs: required, outfit, unmet }
  })

  const totalWeight = needs.reduce((sum, need) => sum + need.weight, 0)
  const coveredWeight = needs.filter(need => covered.has(need.key)).reduce((sum, need) => sum + need.weight, 0)
  const unmetSlots = [...new Set(dayPlans.flatMap(day => day.unmet.map(row => row.need)))]
  if (limit === 0) warnings.push({ code: 'ZERO_LIMIT', message: 'The item limit is 0, so nothing can be packed.' })
  if (!items.size) warnings.push({ code: 'NO_CANDIDATES', message: 'No eligible items are available for this capsule.' })
  if (feasible && unmetSlots.some(need => need !== 'rain-protection') && selected.length >= limit && limit > 0) {
    warnings.push({ code: 'LIMIT_TOO_SMALL', message: 'The item limit is reached before all needs are covered.' })
  }

  return {
    algorithmVersion: CAPSULE_VERSION, policyVersion: policy.version, limit, feasible,
    capsule: selected.map(item => ({ id: item.id, product: item.summary, slot: item.summary.slot, locked: item.locked,
      owned: item.summary.origin === 'wardrobe', coveredNeedCount: item.coveredNeeds.length, marginalWeight: item.marginalWeight,
      compatibleDays: item.perDay.filter(day => day.compatible).length })),
    days: dayPlans,
    coverage: { coveredWeight, totalWeight, ratio: totalWeight ? Math.round(1000 * coveredWeight / totalWeight) / 1000 : 0 },
    unmetNeeds: unmetSlots,
    skipped, warnings,
    reminders: ['Footwear and accessories are not in the verified catalogue. Add your own as needed.'],
    disclaimer: 'Heuristic capsule (greedy set cover). It is not guaranteed to be the best possible packing.',
  }
}
