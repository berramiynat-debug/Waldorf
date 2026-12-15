import { CutPlan, Inspection } from '@waldorf/contracts'

const id = value => String(value)
// The shared contract gained these optional fields later; stay valid with both versions.
const optional = fields => Object.fromEntries(Object.entries(fields)
  .filter(([key, value]) => key in Inspection.shape && value !== undefined && value !== null))
const rect = ({ x, y, w, h }) => ({ x, y, w, h })

export const inspectionDto = doc => Inspection.parse({
  id: id(doc._id), ownerId: id(doc.ownerId), rollId: doc.rollId,
  imageSize: { w: doc.imageSize.w, h: doc.imageSize.h }, roi: rect(doc.roi), reference: rect(doc.reference),
  pixelsPerMm: doc.pixelsPerMm ?? null,
  segment: { widthMm: doc.segment.widthMm, lengthMm: doc.segment.lengthMm, startMm: doc.segment.startMm },
  candidates: doc.candidates, confirmed: doc.confirmed, profileVersion: doc.profileVersion ?? null,
  ...optional({ detector: doc.detector, revision: doc.revision ?? 0 }),
  result: doc.result ?? null, createdAt: doc.createdAt.toISOString(), updatedAt: doc.updatedAt.toISOString(),
})

export const cutPlanDto = doc => CutPlan.parse({
  id: id(doc._id), ownerId: id(doc.ownerId), inspectionId: id(doc.inspectionId), pieces: doc.pieces,
  marginMm: doc.marginMm, positions: doc.positions, unplaced: doc.unplaced, utilization: doc.utilization,
  algorithmVersion: doc.algorithmVersion,
})
