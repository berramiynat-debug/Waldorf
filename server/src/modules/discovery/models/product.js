import mongoose from 'mongoose'
import { Product } from '@waldorf/contracts'
import { canonicalLookup, canonicalLookupKey, validCanonicalIds } from '../services/identity.js'
import { ApiError } from '../../../utils/http.js'

const product = new mongoose.Schema({
  provider: { type: String, required: true }, externalId: { type: String, required: true },
  market: { type: String, required: true }, brand: String, name: String, category: String, url: String,
  garmentParts: [mongoose.Schema.Types.Mixed], pattern: String, structure: String, colorHex: String,
  price: Number, currency: String, imageUrl: String, source: mongoose.Schema.Types.Mixed,
  expiresAt: { type: Date, expires: 0 }, status: { type: String, enum: ['published', 'withdrawn'] },
  verifiedAt: Date, dataVersion: String, attribution: String, colorName: String, care: [String],
  intendedUse: String, completeness: mongoose.Schema.Types.Mixed, stock: Boolean,
  canonicalKey: String, catalogKind: String, shellVerified: Boolean, shellEvidence: String, identityEvidence: String,
}, { versionKey: false })
export const identityFields = { provider: 1, brand: 1, market: 1, externalId: 1 }
product.index(identityFields, { unique: true, name: 'catalogue_identity_v3' })
product.index({ market: 1, canonicalKey: 1 }, {
  unique: true, partialFilterExpression: { canonicalKey: { $type: 'string' } }, name: 'canonical_product_market_v4',
})
product.index({ market: 1, 'source.fetchedAt': -1, _id: 1 }, { name: 'product_archive_market_v4' })
product.index({ 'source.fetchedAt': -1, _id: 1 }, { name: 'product_archive_release_v4' })
product.index({ market: 1, brand: 1, category: 1 })
product.index({ market: 1, url: 1 })
product.index({ market: 1, currency: 1, price: 1 })
product.index({ market: 1, 'garmentParts.composition.fiberId': 1 })

export const ProductModel = mongoose.model('Product', product)
const snapshot = new mongoose.Schema({
  productId: { type: mongoose.Schema.Types.ObjectId, required: true }, fetchedAt: String,
  price: Number, currency: String, stock: Boolean, dataVersion: String,
  source: mongoose.Schema.Types.Mixed, expiresAt: { type: Date, expires: 0 },
}, { versionKey: false })
snapshot.index({ productId: 1, fetchedAt: -1 }, { unique: true })
export const ProductSnapshotModel = mongoose.model('ProductSnapshot', snapshot)

export const publicCatalog = (now = new Date()) => ({
  'source.rights': 'allowed', status: { $ne: 'withdrawn' },
  $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
})
export const ProductData = Product.omit({ id: true })
export function archiveSource(source) {
  return source?.mode === 'live' ? { ...source, mode: 'snapshot' } : source
}

export function productDto(doc) {
  const data = Object.fromEntries(Object.keys(ProductData.shape).map(key => [key, doc[key]]))
  return Product.parse({ ...data, source: archiveSource(data.source), id: String(doc._id) })
}

export const productIdentity = row => ({ provider: row.provider, brand: row.brand, market: row.market, externalId: row.externalId })
export const productKey = row => JSON.stringify(Object.values(productIdentity(row)))

export async function initializeProductIndexes({ retireLegacy = false } = {}) {
  await ProductModel.createIndexes()
  const indexes = await ProductModel.collection.indexes()
  const legacy = indexes.find(index => index.unique &&
    JSON.stringify(index.key) === JSON.stringify({ provider: 1, externalId: 1, market: 1 }))
  if (retireLegacy && legacy) await ProductModel.collection.dropIndex(legacy.name)
  return { legacyIndex: legacy?.name ?? null, retired: Boolean(retireLegacy && legacy) }
}

// Existing test and normalized import callers keep their original compatibility helper.
export async function saveCatalog(rows, hours) {
  if (!Number.isInteger(hours) || hours < 1 || hours > 2160) throw new Error('Invalid licensed retention window.')
  const deduped = new Map()
  const now = Date.now()
  for (const value of rows) {
    const row = ProductData.parse(value)
    const sourceDate = Date.parse(row.source.fetchedAt)
    const expires = sourceDate + hours * 3600000
    if (row.source.rights !== 'allowed' || sourceDate > now + 60_000 || expires <= now) continue
    const key = productKey(row)
    const existing = deduped.get(key)
    if (!existing || row.source.fetchedAt > existing.source.fetchedAt) deduped.set(key, { ...row, expiresAt: new Date(expires) })
  }
  await writeProducts([...deduped.values()])
  return deduped.size
}

export async function relatedProductRows(rows, session) {
  const result = new Map()
  for (let offset = 0; offset < rows.length; offset += 100) {
    const keys = rows.slice(offset, offset + 100).flatMap(row =>
      [productIdentity(row), canonicalLookup(row)].filter(Boolean))
    const existing = await ProductModel.find({ $or: keys })
      .select('provider brand market externalId status canonicalKey shellVerified completeness source price currency stock dataVersion expiresAt')
      .session(session ?? null).lean()
    for (const row of existing) {
      result.set(productKey(row), row)
      if (row.canonicalKey) result.set(canonicalLookupKey(row), row)
    }
  }
  return result
}

function importOperations(previous, row) {
  const candidates = validCanonicalIds(previous, row)
  const existing = candidates[0]
  if (candidates.length > 1 || (existing?.canonicalKey && row.canonicalKey && existing.canonicalKey !== row.canonicalKey)) {
    throw new ApiError(409, 'CATALOG_CANONICAL_CONFLICT', 'Review conflicting provider and canonical product IDs.')
  }
  if (!existing) return { row, filter: productIdentity(row) }
  if (existing.status === 'withdrawn') return null
  const verified = row.shellVerified && row.completeness?.shell
  const alreadyVerified = existing.shellVerified && existing.completeness?.shell
  const sameProviderRow = productKey(existing) === productKey(row)
  if (alreadyVerified && !verified) return null
  if ((!sameProviderRow || existing.source?.fetchedAt > row.source.fetchedAt) && !(verified && !alreadyVerified)) return null
  return { row, filter: { _id: existing._id }, previous: existing }
}

async function archiveSnapshots(operations, session) {
  const previous = operations.map(item => item.previous).filter(row => row?.source.fetchedAt && row.source.rights === 'allowed')
  if (!previous.length) return
  await ProductSnapshotModel.bulkWrite(previous.map(row => {
    const { _id: productId, price, currency, stock, source, dataVersion, expiresAt } = row
    return { updateOne: { filter: { productId, fetchedAt: source.fetchedAt }, upsert: true,
      update: { $setOnInsert: { price, currency, stock, source, dataVersion, expiresAt } } } }
  }), { session })
}

export async function writeProducts(rows, session) {
  const previous = await relatedProductRows(rows, session)
  const operations = rows.map(row => importOperations(previous, row)).filter(Boolean)
  let created = 0
  let updated = 0
  for (let offset = 0; offset < operations.length; offset += 100) {
    const slice = operations.slice(offset, offset + 100)
    try {
      if (session) await archiveSnapshots(slice.filter(item => item.row.source.fetchedAt !== item.previous?.source.fetchedAt), session)
      const result = await ProductModel.bulkWrite(slice.map(({ row, filter, previous: existing }) => ({
        updateOne: { filter, update: { $set: row }, upsert: !existing },
      })), { session })
      created += result.upsertedCount
      updated += result.modifiedCount
    } catch (error) {
      if (error.code !== 11000) throw error
      throw new ApiError(409, 'CATALOG_IDENTITY_CONFLICT',
        'A parallel import or a legacy index conflicted. Check the import history and index migration.')
    }
  }
  return { created, updated, unchanged: rows.length - created - updated }
}
