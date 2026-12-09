import { Composition, defaultWeights, dimensions, MatchInput, MatchResult, Product } from '@waldorf/contracts'
import { archiveSource, ProductModel, publicCatalog } from '../models/product.js'
import { canonicalBrand } from './identity.js'

const family = { solid: 'solid', stripe: 'linear', plaid: 'linear', floral: 'organic', dot: 'geometric', geometric: 'geometric' }
const normalize = value => value?.normalize('NFKC').toLowerCase().trim()
const knownEquality = (left, right) => left && right ? (normalize(left) === normalize(right) ? 100 : 0) : null
const MatchProduct = Product.pick({
  brand: true, market: true, category: true, garmentParts: true, pattern: true,
  structure: true, colorHex: true, price: true, currency: true,
})
const ScoreFields = MatchProduct.pick({ garmentParts: true, pattern: true, structure: true, colorHex: true })
const scoringFields = Object.keys(MatchProduct.shape)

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
    const canonicalize = field === 'brand' ? canonicalBrand : normalize
    if (filters[field] && canonicalize(filters[field]) !== canonicalize(product[field])) return false
  }
  if (filters.scope && filters.scope !== 'all' && (product.catalogKind ?? 'fashion') !== filters.scope) return false
  if (filters.colorHex && product.colorHex !== filters.colorHex) return false
  if (filters.currency && product.currency !== filters.currency) return false
  if (filters.maxPrice !== undefined && (product.price === null || product.price > filters.maxPrice)) return false
  return acceptsShell(product, filters.excludeFibers)
}

function acceptsShell(product, excludeFibers) {
  if (!excludeFibers?.length) return true
  const shell = completeShell(product)
  return Boolean(shell && !shell.some(item => item.pct > 0 && excludeFibers.includes(item.fiberId)))
}

const compare = (left, right) =>
  (right.score ?? -1) - (left.score ?? -1) || right.coverage - left.coverage || left.id.localeCompare(right.id, 'en')
const reliable = rated => rated.score !== null && rated.coverage >= .70

function orderedRankings(matches, lowCoverage) {
  return { matches: matches.sort(compare), lowCoverage: lowCoverage.sort(compare),
    totalCandidates: matches.length + lowCoverage.length }
}

export function rankMaterials(input, products) {
  const matches = []
  const lowCoverage = []
  for (const product of products) {
    if (product.source.rights !== 'allowed' || !passes(product, input)) continue
    const rated = scoreMaterial(input.spec, product, input.weights, product.intendedUse)
    const group = reliable(rated) ? matches : lowCoverage
    group.push(rated)
  }
  return MatchResult.parse(orderedRankings(matches, lowCoverage))
}

async function scanRankings(query, filter, session) {
  const matches = []
  const lowCoverage = []
  const projection = [...scoringFields, 'catalogKind', 'intendedUse']
  if (!session) projection.push('source')
  const products = ProductModel.find(filter).select(projection).session(session).lean().cursor({ batchSize: 4000 })
  for await (const row of products) {
    const fields = Object.fromEntries(scoringFields.map(key => [key, row[key]]))
    const product = { ...MatchProduct.parse(fields), id: String(row._id),
      source: archiveSource(row.source), catalogKind: row.catalogKind }
    if (!passes(product, query)) continue
    const rated = scoreMaterial(query.spec, product, query.weights, row.intendedUse ?? null)
    const group = reliable(rated) ? matches : lowCoverage
    group.push(rated)
  }
  return orderedRankings(matches, lowCoverage)
}

async function groupRankings(query, filter, session) {
  // Group identical score inputs without dropping product IDs or loading other garment parts.
  const scoreKey = Object.fromEntries(['pattern', 'structure', 'colorHex', 'intendedUse']
    .map(key => [key, { $ifNull: ['$' + key, null] }]))
  scoreKey.garmentParts = { $filter: { input: { $ifNull: ['$garmentParts', []] },
    as: 'part', cond: { $eq: ['$$part.part', 'shell'] } } }
  const groups = ProductModel.aggregate([
    { $match: filter }, { $group: { _id: scoreKey, ids: { $push: '$_id' } } },
  ]).session(session).cursor({ batchSize: 4000 })
  const matches = []
  const lowCoverage = []
  for await (const { _id: { intendedUse, ...fields }, ids } of groups) {
    const product = ScoreFields.parse(fields)
    if (!acceptsShell(product, query.filters.excludeFibers)) continue
    const rated = scoreMaterial(query.spec, product, query.weights, intendedUse)
    const results = reliable(rated) ? matches : lowCoverage
    for (const id of ids) results.push({ ...rated, id: String(id) })
  }
  return orderedRankings(matches, lowCoverage)
}

async function rankPage(query, rankings, session) {
  const { matches, lowCoverage, totalCandidates } = rankings
  const limit = query.limit ?? 20
  const offset = ((query.page ?? 1) - 1) * limit
  const first = matches.slice(offset, offset + limit)
  const second = lowCoverage.slice(Math.max(0, offset - matches.length), Math.max(0, offset + limit - matches.length))
  const ids = [...first, ...second].map(row => row.id)
  if (!ids.length) return MatchResult.parse({ matches: [], lowCoverage: [], totalCandidates })

  const documents = await ProductModel.find({ _id: { $in: ids } }).select('source').session(session).lean()
  const sources = new Map(documents.map(row => [String(row._id), archiveSource(row.source)]))
  const withSource = row => ({ ...row, source: sources.get(row.id) })
  return MatchResult.parse({
    matches: first.map(withSource),
    lowCoverage: second.map(withSource),
    totalCandidates,
  })
}

export async function matchMaterial(input, _ctx) {
  const query = MatchInput.parse(input)
  const filter = { ...publicCatalog(), market: query.market }
  const { currency, maxPrice } = query.filters
  for (const field of ['brand', 'category', 'pattern']) {
    if (query.filters[field]) filter[field] = field === 'brand' ? canonicalBrand(query.filters[field]) : normalize(query.filters[field])
  }
  if (currency) filter.currency = currency
  if (maxPrice !== undefined) filter.price = { $gte: 0, $lte: maxPrice }
  if (query.filters.colorHex) filter.colorHex = query.filters.colorHex
  if (query.filters.scope === 'fashion') filter.catalogKind = { $nin: ['home', 'other'] }
  if (query.filters.scope === 'home') filter.catalogKind = 'home'
  if (query.page === undefined && query.limit === undefined) return MatchResult.parse(await scanRankings(query, filter, null))

  // Use the same read snapshot for scoring and page provenance during concurrent catalogue changes.
  const session = await ProductModel.startSession({ snapshot: true })
  try {
    const rankings = await groupRankings(query, filter, session).catch(error => {
      if (![146, 292, 10334].includes(error.code)) throw error
      return scanRankings(query, filter, session)
    })
    return await rankPage(query, rankings, session)
  } finally {
    await session.endSession()
  }
}
