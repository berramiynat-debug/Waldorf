import { assessConditions, scoreFabric } from './comfort.js'

export const RANKING_VERSION = 'climate-rank-v1'

/**
 * Explicit category → slot table for the verified catalogue vocabulary
 * (docs/evidence/atlas-read-only-2026-12-13.json on feat/berra-platform) plus the ABO `jackets` row.
 * Categories that are not part of weather layering are excluded, not guessed.
 */
export const CATEGORY_SLOTS = Object.freeze({
  tshirt_polo: 'top', shirt_blouse: 'top', top_generic: 'top', tank_camisole_vest: 'top',
  sweater_cardigan: 'mid', sweatshirt_hoodie: 'mid',
  jeans: 'bottom', trousers: 'bottom', joggers: 'bottom', shorts: 'bottom', skirts: 'bottom',
  dresses: 'onepiece', jumpsuits_overalls: 'onepiece',
  outerwear_coat: 'outer', outerwear_jacket: 'outer', outerwear_gilet: 'outer', jackets: 'outer',
  leggings: 'base', bodysuit: 'base',
})
export const EXCLUDED_CATEGORIES = Object.freeze(['bras_lingerie', 'underwear_bottoms', 'socks_hosiery',
  'sleepwear_homewear', 'swimwear'])
// Garments that expose skin; documented rule: incompatible once cold stress reaches 0.4.
export const EXPOSED_CATEGORIES = Object.freeze(['shorts', 'tank_camisole_vest', 'skirts'])
export const STRUCTURES = Object.freeze(['plain', 'twill', 'satin', 'knit', 'pile', 'other'])

export function slotForCategory(category) {
  if (typeof category !== 'string') return { slot: null, reason: 'Category is unknown.' }
  const key = category.trim().toLowerCase()
  if (EXCLUDED_CATEGORIES.includes(key)) return { slot: null, reason: 'Category is outside weather layering.' }
  const slot = CATEGORY_SLOTS[key] ?? null
  return slot ? { slot, reason: null } : { slot: null, reason: `Category "${category}" has no documented slot.` }
}

/** Exactly one shell part with a complete composition; anything else is unknown. */
export function shellComposition(product) {
  const shells = (product?.garmentParts ?? []).filter(part => part.part === 'shell')
  if (shells.length !== 1 || !Array.isArray(shells[0].composition) || !shells[0].composition.length) return null
  const rows = shells[0].composition
  const total = rows.reduce((sum, row) => sum + Math.round(row.pct * 100), 0)
  if (total !== 10000 || rows.some(row => !(row.pct > 0))) return null
  return rows.map(({ fiberId, pct }) => ({ fiberId, pct }))
}

export function productFabric(product) {
  const structure = STRUCTURES.includes(product?.structure) ? product.structure : null
  return { composition: shellComposition(product), structure, gsm: null, gsmStatus: 'unavailable',
    waterResistance: null, windResistance: null }
}

/** FabricSpec (Cemre/Berra contract) → fabric input. targetGsm is a user-entered design value. */
export function specFabric(spec) {
  return { composition: spec?.composition ?? null, structure: STRUCTURES.includes(spec?.structure) ? spec.structure : null,
    gsm: Number.isFinite(spec?.targetGsm) ? spec.targetGsm : null,
    gsmStatus: Number.isFinite(spec?.targetGsm) ? 'user_entered' : 'unavailable',
    waterResistance: null, windResistance: null }
}

/** Public, archival product summary. Unknown fields stay null; no price/stock claims. */
export function productSummary(product, origin) {
  const { slot, reason } = slotForCategory(product.category)
  return {
    id: product.id, origin, brand: product.brand, name: product.name, category: product.category ?? null,
    market: product.market, slot, slotReason: reason, url: product.url, imageUrl: product.imageUrl ?? null,
    colorHex: product.colorHex ?? null, structure: product.structure ?? null, pattern: product.pattern ?? null,
    shellComposition: shellComposition(product), availabilityStatus: 'archival',
    source: product.source ? { provider: product.source.provider, mode: product.source.mode,
      fetchedAt: product.source.fetchedAt, license: product.source.license, url: product.source.url,
      rights: product.source.rights } : null,
  }
}

/** Ranks real products for conditions. Deterministic: rankValue ↓, coverage ↓, id ↑. */
export function rankProducts(products, conditions, preferences, { origin = 'catalog' } = {}) {
  const assessment = assessConditions(conditions, preferences)
  const seen = new Set()
  const ranked = []
  const unrankable = []
  for (const product of products) {
    if (!product?.id || seen.has(product.id)) continue
    seen.add(product.id)
    const summary = productSummary(product, product.origin ?? origin)
    const result = scoreFabric(productFabric(product), assessment)
    if (summary.slot && EXPOSED_CATEGORIES.includes(String(product.category).toLowerCase()) && assessment.known &&
        assessment.cold >= 0.4) {
      result.notes.push('This garment type exposes skin; it is not suited to the expected cold.')
      result.exposedInCold = true
    }
    const row = { product: summary, ...result }
    if (result.rankValue === null) unrankable.push(row)
    else ranked.push(row)
  }
  ranked.sort((a, b) => Number(Boolean(a.exposedInCold)) - Number(Boolean(b.exposedInCold)) ||
    b.rankValue - a.rankValue || b.coverage - a.coverage || a.product.id.localeCompare(b.product.id))
  unrankable.sort((a, b) => a.product.id.localeCompare(b.product.id))
  return { assessment, ranked, unrankable, rankingVersion: RANKING_VERSION }
}
