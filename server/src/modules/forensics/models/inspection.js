import mongoose from 'mongoose'

const { Schema } = mongoose
const options = { timestamps: true, versionKey: false }
const rect = new Schema({ x: Number, y: Number, w: Number, h: Number }, { _id: false })

const inspection = new Schema({
  ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  rollId: { type: String, required: true },
  imageSize: { type: new Schema({ w: Number, h: Number }, { _id: false }), required: true },
  roi: { type: rect, required: true },
  reference: { type: rect, required: true },
  pixelsPerMm: { type: Number, default: null },
  segment: { type: new Schema({ widthMm: Number, lengthMm: Number, startMm: Number }, { _id: false }), required: true },
  // Geometry only: no image bytes or image URLs are ever stored.
  candidates: { type: [Schema.Types.Mixed], default: [] },
  confirmed: { type: [Schema.Types.Mixed], default: [] },
  // Settings of the last scan and the number of saved edits (contract fields are optional).
  detector: { type: Schema.Types.Mixed, default: undefined },
  revision: { type: Number, default: 0 },
  profileVersion: { type: String, default: null },
  result: { type: Schema.Types.Mixed, default: null },
}, options)
inspection.index({ ownerId: 1, rollId: 1, 'segment.startMm': 1 })
inspection.index({ ownerId: 1, createdAt: -1 })

const cutPlan = new Schema({
  ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  inspectionId: { type: Schema.Types.ObjectId, ref: 'Inspection', required: true, index: true },
  pieces: { type: [Schema.Types.Mixed], required: true },
  marginMm: { type: Number, required: true },
  positions: { type: [Schema.Types.Mixed], default: [] },
  unplaced: { type: [String], default: [] },
  utilization: { type: Number, required: true },
  algorithmVersion: { type: String, required: true },
}, options)

// One lock document per owner and roll serializes segment writes inside transactions.
const rollLock = new Schema({ _id: String, epoch: Number }, { versionKey: false })

export const InspectionModel = mongoose.model('Inspection', inspection)
export const CutPlanModel = mongoose.model('CutPlan', cutPlan)
export const RollLockModel = mongoose.model('ForensicsRollLock', rollLock)
export const forensicsModels = [InspectionModel, CutPlanModel, RollLockModel]
