import mongoose from 'mongoose'

const { Schema } = mongoose
const Mixed = Schema.Types.Mixed
const options = { versionKey: false }

export const ProviderUsage = mongoose.model('ProviderUsage', new Schema({
  _id: String, provider: String, window: String, unit: String, scope: String,
  reserved: { type: Number, default: 0 }, observed: { type: Number, default: 0 }, limit: Number,
  expiresAt: { type: Date, expires: 0 },
}, { ...options, collection: 'providerUsage' }))

const importJob = new Schema({
  _id: String, catalogue: String, provider: String, version: String, fileHash: String, approvedBy: String, requestId: String,
  status: String, checkpoint: String, stagedBy: String, lease: String, leaseUntil: Date, summary: Mixed, failureCode: String, approvedBudget: Mixed,
  expiresAt: { type: Date, expires: 0 },
}, { ...options, timestamps: true, collection: 'importJobs' })
importJob.index({ catalogue: 1, createdAt: -1 })
export const ImportJob = mongoose.model('ImportJob', importJob)

export const CatalogueMetadata = mongoose.model('CatalogueMetadata', new Schema({
  _id: String, version: String, fileHash: String, source: Mixed, status: String, counts: Mixed, importedAt: Date,
}, { ...options, collection: 'catalogueMetadata' }))

export const WeatherCache = mongoose.model('WeatherCache', new Schema({
  _id: String, kind: String, data: Mixed, fetchedAt: Date, freshUntil: Date, leaseUntil: Date, leaseOwner: String,
  expiresAt: { type: Date, expires: 0 },
}, { ...options, collection: 'weatherCache' }))

export const AICache = mongoose.model('AICache', new Schema({
  _id: String, ownerId: String, provider: String, data: Mixed, model: String, createdAt: Date,
  expiresAt: { type: Date, expires: 0 },
}, { ...options, collection: 'aiCache' }))

export const AIRun = mongoose.model('AIRun', new Schema({
  _id: String, ownerId: String, purpose: String, model: String, status: String, inputTokens: Number,
  outputTokens: Number, totalTokens: Number, failureCode: String, expiresAt: { type: Date, expires: 0 },
}, { ...options, timestamps: true, collection: 'aiRuns' }))

export const gatewayModels = [ProviderUsage, ImportJob, CatalogueMetadata, WeatherCache, AICache, AIRun]
