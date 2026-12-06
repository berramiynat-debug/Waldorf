import mongoose from 'mongoose'
import { Product } from '@waldorf/contracts'

const product = new mongoose.Schema({
  provider: { type: String, required: true }, externalId: { type: String, required: true },
  market: { type: String, required: true }, brand: String, name: String, category: String, url: String,
  garmentParts: [mongoose.Schema.Types.Mixed], pattern: String, structure: String, colorHex: String,
  price: Number, currency: String, imageUrl: String, source: mongoose.Schema.Types.Mixed,
  expiresAt: { type: Date, expires: 0, required: true },
}, { versionKey: false })
product.index({ provider: 1, externalId: 1, market: 1 }, { unique: true })
product.index({ market: 1, brand: 1, category: 1 })
product.index({ market: 1, url: 1 })

export const ProductModel = mongoose.model('Product', product)
export const publicCatalog = () => ({ 'source.rights': 'allowed', expiresAt: { $gt: new Date() } })
export const ProductData = Product.omit({ id: true })
export function productDto(doc) {
  const data = Object.fromEntries(Object.keys(ProductData.shape).map(key => [key, doc[key]]))
  return Product.parse({ ...data, id: String(doc._id) })
}

export async function saveCatalog(rows, hours) {
  if (!Number.isInteger(hours) || hours < 1 || hours > 2160) throw new Error('Invalid licensed retention window.')
  const deduped = new Map()
  const now = Date.now()
  for (const value of rows) {
    const row = ProductData.parse(value)
    const sourceDate = Date.parse(row.source.fetchedAt)
    const expires = sourceDate + hours * 3600000
    if (row.source.rights !== 'allowed' || sourceDate > now + 60_000 || expires <= now) continue
    const key = JSON.stringify([row.provider, row.externalId, row.market])
    const existing = deduped.get(key)
    if (!existing || row.source.fetchedAt > existing.source.fetchedAt) deduped.set(key, row)
  }
  if (!deduped.size) return 0
  await ProductModel.bulkWrite([...deduped.values()].map(row => ({
    updateOne: {
      filter: { provider: row.provider, externalId: row.externalId, market: row.market },
      update: { $set: { ...row, expiresAt: new Date(Date.parse(row.source.fetchedAt) + hours * 3600000) } },
      upsert: true,
    },
  })))
  return deduped.size
}
