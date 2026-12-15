import mongoose from 'mongoose'

const { Schema } = mongoose
const oid = Schema.Types.ObjectId
const ref = model => ({ type: oid, ref: model, required: true })
const owner = () => ({ ...ref('User'), index: true })
const options = { timestamps: true, versionKey: false }

const design = new Schema({
  ownerId: owner(), kind: { type: String, enum: ['fabric', 'fragrance'], required: true },
  name: { type: String, required: true }, spec: { type: Schema.Types.Mixed, required: true },
  references: { type: [Schema.Types.Mixed], default: undefined }, revisionId: ref('Revision'),
  version: { type: Number, required: true }, favorite: { type: Boolean, default: false }, deletedAt: { type: Date, default: null },
}, options)
design.index({ ownerId: 1, deletedAt: 1, createdAt: -1 })

const revision = new Schema({
  ownerId: owner(), designId: ref('Design'), parentId: { type: oid, ref: 'Revision', default: null },
  snapshot: { type: Schema.Types.Mixed, required: true, immutable: true }, version: { type: Number, required: true, immutable: true },
}, { timestamps: { createdAt: true, updatedAt: false }, versionKey: false })
revision.index({ designId: 1, version: 1 }, { unique: true })

const look = new Schema({
  ownerId: owner(), name: { type: String, required: true }, fabricRevisionId: ref('Revision'),
  fragranceRevisionId: { type: oid, ref: 'Revision', default: null },
  productRefs: { type: [oid], ref: 'Product', default: [] },
  modelId: { type: String, enum: ['dress', 'blazer', 'skirt'], required: true },
}, options)

const slot = new Schema({ slot: Number, lookId: ref('Look'), light: String }, { _id: false })
const collection = new Schema({
  ownerId: owner(), name: { type: String, required: true },
  lookIds: { type: [oid], ref: 'Look', default: [] }, slots: { type: [slot], default: [] },
}, options)
collection.index({ ownerId: 1, lookIds: 1 })

export const DesignModel = mongoose.model('Design', design)
export const RevisionModel = mongoose.model('Revision', revision)
export const LookModel = mongoose.model('Look', look)
export const CollectionModel = mongoose.model('Collection', collection)
export const archiveModels = [DesignModel, RevisionModel, LookModel, CollectionModel]
