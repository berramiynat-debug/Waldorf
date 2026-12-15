import { CatalogOrigin, Id, ProductQuery } from '@waldorf/contracts'
import { ProductData, ProductModel, productDto, publicCatalog } from '../models/product.js'
import { canonicalBrand } from './identity.js'
import { storedShellEvidence, verifiedComposition } from './eligibility.js'
import { getLibrary } from './library.js'
import { findPage, literalSearch } from '../../../utils/paged.js'
import { notFound } from '../../../utils/http.js'

export const archiveOrder = { 'source.fetchedAt': -1, _id: 1 }

export function archiveFilter({ market, scope } = {}) {
  const filter = publicCatalog()
  if (market) filter.market = market
  if (scope === 'fashion') filter.catalogKind = { $nin: ['home', 'other'] }
  if (scope === 'home') filter.catalogKind = 'home'
  return filter
}

// Only aggregate counts are reused. Product data and page totals always come from MongoDB.
const facetCache = new Map()
export function clearCatalogueFacets() {
  facetCache.clear()
}

function catalogueFacets({ market, scope }, filter) {
  const key = market + ':' + (scope ?? 'all')
  const now = Date.now()
  const cached = facetCache.get(key)
  if (cached?.db === ProductModel.db.db && cached.expires > now) return cached.promise
  if (facetCache.size >= 32) facetCache.delete(facetCache.keys().next().value)
  const entry = { db: ProductModel.db.db, expires: now + 15_000 }
  entry.promise = loadFacets(filter).then(({ counts, expiry }) => {
    if (expiry) entry.expires = Math.min(entry.expires, expiry.getTime())
    return counts
  }).catch(error => {
    if (facetCache.get(key) === entry) facetCache.delete(key)
    throw error
  })
  facetCache.set(key, entry)
  return entry.promise
}

async function loadFacets(filter) {
  const [facets] = await ProductModel.aggregate([{ $match: filter }, { $facet: {
    brands: [{ $group: { _id: '$brand', count: { $sum: 1 } } }, { $sort: { _id: 1 } }],
    categories: [{ $group: { _id: '$category', count: { $sum: 1 } } }, { $sort: { _id: 1 } }],
    versions: [{ $group: { _id: '$dataVersion' } }, { $match: { _id: { $ne: null } } }, { $sort: { _id: 1 } }, { $limit: 21 }],
    total: [{ $group: { _id: null, count: { $sum: 1 }, expiry: { $min: '$expiresAt' } } }],
  } }])
  const counts = rows => rows.map(({ _id, count }) => ({ value: _id, count }))
  const versions = facets.versions.slice(0, 20).map(row => row._id)
  const countsByScope = {
    archiveTotal: facets.total[0]?.count ?? 0,
    dataVersion: versions.length === 1 ? versions[0] : null, dataVersions: versions,
    moreVersions: facets.versions.length > 20, brands: counts(facets.brands), categories: counts(facets.categories),
  }
  return { counts: countsByScope, expiry: facets.total[0]?.expiry }
}

export async function readProducts(input) {
  const options = ProductQuery.parse(input)
  const scope = archiveFilter(options)
  const filter = { ...scope }
  if (options.brand) filter.brand = canonicalBrand(options.brand)
  if (options.category) filter.category = options.category.toLowerCase()
  if (options.colorHex) filter.colorHex = options.colorHex
  if (options.pattern) filter.pattern = options.pattern
  if (options.currency) filter.currency = options.currency
  if (options.maxPrice !== undefined) filter.price = { $gte: 0, $lte: options.maxPrice }
  if (options.excludeFibers?.length) {
    filter.garmentParts = { $elemMatch: {
      part: 'shell', 'composition.0': { $exists: true },
      composition: { $not: { $elemMatch: { fiberId: { $in: options.excludeFibers }, pct: { $gt: 0 } } } },
    } }
    filter.$expr = { $eq: [1, { $size: { $filter: {
      input: { $ifNull: ['$garmentParts', []] }, cond: { $eq: ['$$this.part', 'shell'] },
    } } }] }
  }
  if (options.q) {
    if (/^https:\/\//i.test(options.q) || options.q.length > 120) filter.url = options.q
    else filter.$and = [{ $or: [{ name: literalSearch(options.q) }, { url: options.q }] }]
  }
  const [{ items, meta }, facets] = await Promise.all([
    findPage(ProductModel, filter, options, archiveOrder),
    catalogueFacets(options, scope),
  ])
  return { data: items.map(productDto), meta: { ...meta, ...facets } }
}

export const listProducts = readProducts

export async function readCatalogMarkets() {
  const markets = await ProductModel.distinct('market', archiveFilter({ scope: 'fashion' }))
  return markets.filter(value => /^[A-Z]{2}$/.test(value)).sort()
}

export async function getProduct(id) {
  const doc = await ProductModel.findOne({ ...publicCatalog(), _id: Id.parse(id) }).lean()
  if (!doc) throw notFound()
  return productDto(doc)
}

const productProjection = Object.fromEntries(Object.keys(ProductData.shape).map(field => [field, 1]))
export async function getProductDetails(id, session = null) {
  const doc = await ProductModel.findOne({ ...publicCatalog(), _id: Id.parse(id) })
    .select({ ...productProjection, dataVersion: 1, verifiedShell: storedShellEvidence }).session(session).lean()
  if (!doc) throw notFound()
  const data = productDto(doc)
  const library = doc.verifiedShell ? await getLibrary(session) : null
  const composition = library && verifiedComposition(doc, new Set(library.fibers.map(fiber => fiber.id)))
  const catalogOrigin = composition && CatalogOrigin.safeParse({
    productId: data.id, dataVersion: doc.dataVersion, composition, source: data.source,
  }).data
  return { data, meta: { catalogOrigin: catalogOrigin || null } }
}
