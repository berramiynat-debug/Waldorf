import mongoose from 'mongoose'
import { Product } from '@waldorf/contracts'
import { ApiError } from '../../../utils/http.js'

const product = new mongoose.Schema({
  provider: { type: String, required: true }, externalId: { type: String, required: true },
  market: { type: String, required: true }, brand: String, name: String, category: String, url: String,
  garmentParts: [mongoose.Schema.Types.Mixed], pattern: String, structure: String, colorHex: String,
  price: Number, currency: String, imageUrl: String, source: mongoose.Schema.Types.Mixed,
  expiresAt: { type: Date, expires: 0 }, status: { type: String, enum: ['published', 'withdrawn'] },
  verifiedAt: Date, dataVersion: String, attribution: String, colorName: String, care: [String],
  intendedUse: String, completeness: mongoose.Schema.Types.Mixed,
}, { versionKey: false })
export const identityFields = { provider: 1, brand: 1, market: 1, externalId: 1 }
product.index(identityFields, { unique: true, name: 'catalogue_identity_v3' })
product.index({ market: 1, brand: 1, category: 1 })
product.index({ market: 1, url: 1 })
product.index({ market: 1, currency: 1, price: 1 })
product.index({ market: 1, 'garmentParts.composition.fiberId': 1 })

export const ProductModel = mongoose.model('Product', product)
export const publicCatalog = (now = new Date()) => ({
  'source.rights': 'allowed', status: { $ne: 'withdrawn' },
  $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
})
export const ProductData = Product.omit({ id: true })
export function productDto(doc) {
  const data = Object.fromEntries(Object.keys(ProductData.shape).map(key => [key, doc[key]]))
  const source = data.source.mode === 'live' ? { ...data.source, mode: 'snapshot' } : data.source
  return Product.parse({ ...data, source, id: String(doc._id) })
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
  if (!rows.length) return new Map()
  const result = new Map()
  for (let offset = 0; offset < rows.length; offset += 100) {
    const slice = rows.slice(offset, offset + 100)
    const existing = await ProductModel.find({ $or: slice.map(productIdentity) })
      .select('provider brand market externalId status source.fetchedAt').session(session ?? null).lean()
    for (const row of existing) result.set(productKey(row), row)
  }
  return result
}

export async function writeProducts(rows, session) {
  const previous = await relatedProductRows(rows, session)
  const eligible = rows.filter(row => {
    const existing = previous.get(productKey(row))
    return existing?.status !== 'withdrawn' && (!existing || existing.source?.fetchedAt <= row.source.fetchedAt)
  })
  let created = 0
  let updated = 0
  for (let offset = 0; offset < eligible.length; offset += 100) {
    const slice = eligible.slice(offset, offset + 100)
    try {
      const result = await ProductModel.bulkWrite(slice.map(row => ({
        updateOne: { filter: productIdentity(row), update: { $set: row }, upsert: true },
      })), { session })
      created += result.upsertedCount
      updated += result.modifiedCount
    } catch (error) {
      if (error.code !== 11000) throw error
      throw new ApiError(409, 'CATALOG_IDENTITY_CONFLICT',
        'A parallel import or the legacy identity index conflicted. Check the import history and index migration.')
    }
  }
  return { created, updated, unchanged: rows.length - created - updated }
}
