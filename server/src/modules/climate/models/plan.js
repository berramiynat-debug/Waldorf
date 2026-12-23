import mongoose from 'mongoose'

const { Schema } = mongoose

// Travel Capsule plans. PROPOSED schema awaiting shared-contract approval (docs/team/requests/berkan.md).
// autoCreate/autoIndex are off: compiling this model never creates collections or indexes. They are created
// only by ensurePlanStorage() when CLIMATE_PLAN_STORAGE=enabled is set after Berra approves the contract.
const options = { minimize: false, strict: 'throw', autoCreate: false, autoIndex: false }

const planSchema = new Schema({
  ownerId: { type: Schema.Types.ObjectId, required: true },
  name: { type: String, required: true, maxlength: 120 },
  version: { type: Number, required: true, min: 1 },
  revisionId: { type: Schema.Types.ObjectId, required: true },
  input: { type: Schema.Types.Mixed, required: true },
  result: { type: Schema.Types.Mixed, required: true },
  forecastSnapshot: { type: Schema.Types.Mixed, required: true },
  policyVersion: { type: String, required: true },
  algorithmVersion: { type: String, required: true },
  deletedAt: { type: Date, default: null },
}, { ...options, collection: 'climatePlans', timestamps: true })
planSchema.index({ ownerId: 1, deletedAt: 1, updatedAt: -1, _id: 1 })

const revisionSchema = new Schema({
  ownerId: { type: Schema.Types.ObjectId, required: true },
  planId: { type: Schema.Types.ObjectId, required: true },
  version: { type: Number, required: true, min: 1 },
  parentId: { type: Schema.Types.ObjectId, default: null },
  reason: { type: String, enum: ['create', 'rename', 'edit', 'refresh', 'restore'], required: true },
  restoredFrom: { type: Schema.Types.ObjectId, default: null },
  snapshot: { type: Schema.Types.Mixed, required: true },
}, { ...options, collection: 'climatePlanRevisions', timestamps: { createdAt: true, updatedAt: false } })
revisionSchema.index({ planId: 1, version: 1 }, { unique: true })
revisionSchema.index({ ownerId: 1, planId: 1, version: -1 })

export const ClimatePlanModel = mongoose.models.ClimatePlan ?? mongoose.model('ClimatePlan', planSchema)
export const ClimatePlanRevisionModel = mongoose.models.ClimatePlanRevision ??
  mongoose.model('ClimatePlanRevision', revisionSchema)
