import { Composition, defaultWeights, dimensions, MatchInput, MatchResult } from '@waldorf/contracts'
import { ProductModel, productDto, publicCatalog } from '../models/product.js'
import { ApiError } from '../../../utils/http.js'

const family = { solid: 'solid', stripe: 'linear', plaid: 'linear', floral: 'organic', dot: 'geometric', geometric: 'geometric' }
const normalize = value => value?.normalize('NFKC').toLowerCase().trim()
const knownEquality = (left, right) => left && right ? (normalize(left) === normalize(right) ? 100 : 0) : null

export function completeShell(product) {
  const parts = product.garmentParts.filter(item => item.part === 'shell')
  if (parts.length !== 1) return null
  const vector = Composition.safeParse(parts[0].composition)
  return vector.success ? vector.data : null
}

function compositionScore(first, second) {
  const left = new Map(first.map(({ fiberId, pct }) => [fiberId, Math.round(pct * 100)]))
  const right = new Map(second.map(({ fiberId, pct }) => [fiberId, Math.round(pct * 100)]))
  const ids = new Set([...left.keys(), ...right.keys()])
  const distance = [...ids].reduce((sum, key) => sum + Math.abs((left.get(key) ?? 0) - (right.get(key) ?? 0)), 0)
  return 100 - distance / 200
}
function patternScore(left, right) {
  if (!Object.hasOwn(family, right)) return null
  if (left === right) return 100
  return family[left] === family[right] ? 60 : 0
}
function colorScore(first, second) {
  if (!second) return null
  const delta = [1, 3, 5].map(start => parseInt(first.slice(start, start + 2), 16) - parseInt(second.slice(start, start + 2), 16))
  return Math.max(0, 100 * (1 - Math.hypot(...delta) / (Math.sqrt(3) * 255)))
}

export function scoreMaterial(spec, product, weights = defaultWeights, documentedUse = null) {
  const composition = completeShell(product)
  const scores = {
    composition: composition ? compositionScore(spec.composition, composition) : null,
    pattern: patternScore(spec.pattern.kind, product.pattern), color: colorScore(spec.pattern.colors[0], product.colorHex),
    structure: knownEquality(spec.structure, product.structure), use: knownEquality(spec.use, documentedUse),
  }
  const breakdown = dimensions.map(key => ({ key, weight: weights[key], score: scores[key] }))
  const known = breakdown.filter(item => item.weight > 0 && item.score !== null)
  const total = breakdown.reduce((sum, item) => sum + item.weight, 0)
  const knownWeight = known.reduce((sum, item) => sum + item.weight, 0)
  return { id: product.id, score: composition && knownWeight ?
    known.reduce((sum, item) => sum + item.weight * item.score, 0) / knownWeight : null,
  coverage: knownWeight / total, breakdown, source: product.source }
}

function passes(product, input) {
  const { filters } = input
  if (product.market !== input.market) return false
  for (const field of ['brand', 'category', 'pattern']) {
    if (filters[field] && normalize(filters[field]) !== normalize(product[field])) return false
  }
  if (filters.currency && product.currency !== filters.currency) return false
  if (filters.maxPrice !== undefined && (product.price === null || product.price > filters.maxPrice)) return false
  if (filters.excludeFibers?.length) {
    const shell = completeShell(product)
    if (!shell || shell.some(item => item.pct > 0 && filters.excludeFibers.includes(item.fiberId))) return false
  }
  return true
}

const compare = (left, right) =>
  (right.score ?? -1) - (left.score ?? -1) || right.coverage - left.coverage || left.id.localeCompare(right.id, 'en')

export function rankMaterials(input, products) {
  const matches = []
  const lowCoverage = []
  for (const product of products) {
    if (product.source.rights !== 'allowed' || !passes(product, input)) continue
    const rated = scoreMaterial(input.spec, product, input.weights, product.intendedUse)
    const group = rated.score !== null && rated.coverage >= .70 ? matches : lowCoverage
    group.push(rated)
  }
  return MatchResult.parse({
    matches: matches.sort(compare), lowCoverage: lowCoverage.sort(compare), totalCandidates: matches.length + lowCoverage.length,
  })
}

export async function matchMaterial(input, _ctx) {
  const query = MatchInput.parse(input)
  const filter = { ...publicCatalog(), market: query.market }
  const { currency, maxPrice } = query.filters
  for (const field of ['brand', 'category', 'pattern']) {
    if (query.filters[field]) filter[field] = normalize(query.filters[field])
  }
  if (currency) filter.currency = currency
  if (maxPrice !== undefined) filter.price = { $gte: 0, $lte: maxPrice }
  const products = await ProductModel.find(filter).sort({ _id: 1 }).limit(5001).lean()
  if (products.length > 5000) throw new ApiError(422, 'MATCH_SCOPE_TOO_BROAD', 'Narrow the market selection by currency or maximum price.')
  const ranked = rankMaterials(query, products.map(row => ({ ...productDto(row), intendedUse: row.intendedUse ?? null })))
  if (query.page === undefined && query.limit === undefined) return ranked
  const limit = query.limit ?? 20
  const offset = ((query.page ?? 1) - 1) * limit
  return {
    matches: ranked.matches.slice(offset, offset + limit),
    lowCoverage: ranked.lowCoverage.slice(Math.max(0, offset - ranked.matches.length),
      Math.max(0, offset + limit - ranked.matches.length)),
    totalCandidates: ranked.totalCandidates,
  }
}
