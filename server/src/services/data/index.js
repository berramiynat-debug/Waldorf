import mongoose from 'mongoose'
import { ProductModel, ProductSnapshotModel, initializeProductIndexes } from '../../modules/discovery/models/product.js'
import { LibraryModel, seedLibrary } from '../../modules/discovery/services/library.js'
import { NoteModel, PerfumeModel } from './fragrance.js'
import { gatewayModels } from './models.js'
import { FragranceReference } from './reference.js'
import { requireAdminContext } from './policy.js'

export { importCatalog, importHistory, catalogueStatus, withdrawProduct } from './catalogue.js'
export { readCatalogMarkets, readProducts, getProduct, getProductDetails } from '../../modules/discovery/services/catalog.js'
export { readLibrary, importTextileDataset } from './textiles.js'
export { readPerfumes, readPerfume, readNotes, readPermittedCatalogue, importFragranceDataset } from './fragrance.js'
export { readFragranceReference, readPublicTechnicalSamples, readTechnicalSamples } from './reference.js'
export { catalogueReleaseReport } from './release.js'
export { getWeather } from './weather.js'
export { runAI } from './ai.js'
export { reserveBudget } from './budget.js'

const models = [ProductModel, ProductSnapshotModel, LibraryModel, NoteModel, PerfumeModel, FragranceReference, ...gatewayModels]

export async function initializeGateway({ retireLegacy = false, bootstrapLibrary = true } = {}) {
  await Promise.all(models.map(async model => {
    await model.createCollection()
    if (model !== ProductModel) await model.createIndexes()
  }))
  const info = await initializeProductIndexes({ retireLegacy })
  if (bootstrapLibrary) await seedLibrary()
  return info
}

export async function storageUsage(ctx) {
  requireAdminContext(ctx)
  return Promise.all(models.map(async model => {
    const name = model.collection.name
    const count = await model.estimatedDocumentCount()
    try {
      const rows = await mongoose.connection.db.collection(name).aggregate([{ $collStats: { storageStats: {} } }]).toArray()
      return rows.reduce((total, row) => ({
        ...total, storageBytes: total.storageBytes + (row.storageStats?.storageSize ?? 0),
        indexBytes: total.indexBytes + (row.storageStats?.totalIndexSize ?? 0),
      }), { name, count, storageBytes: 0, indexBytes: 0 })
    } catch (error) {
      if (![13, 26].includes(error.code)) throw error
      return { name, count, storageBytes: null, indexBytes: null }
    }
  }))
}
