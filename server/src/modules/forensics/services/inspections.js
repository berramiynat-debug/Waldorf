// Owner-scoped inspection and cut-plan services. Each function returns DTOs, never Mongoose documents.
import mongoose from 'mongoose'
import { z } from 'zod'
import { CutPlanInput, Id, InspectionInput, PageQuery } from '@waldorf/contracts'
import { requireOwner } from '../../../middleware/session.js'
import { ApiError, notFound } from '../../../utils/http.js'
import { findPage } from '../../../utils/paged.js'
import { CutPlanModel, InspectionModel, RollLockModel } from '../models/inspection.js'
import { cutPlanDto, inspectionDto } from './dto.js'
import { planCut } from './cutting.js'
import { loadInspectionProfile } from './profile.js'
import { DEFECT_TYPES, inside, reviewComplete, scoreInspection, ScoringError, segmentCoverage } from './scoring.js'

export const LIMITS = Object.freeze({ candidates: 500, confirmed: 500, imageSide: 20_000 })
const ScoreInput = z.strictObject({
  profileVersion: z.string().trim().min(1).max(120),
  revision: z.int().nonnegative().optional(),
  updatedAt: z.iso.datetime().optional(),
})

const domain = (message, code = 'INVALID_VALUE', details) => new ApiError(422, code, message, details)

function fromScoring(error) {
  if (error instanceof ScoringError) return domain(error.message, error.code, error.details)
  return error
}

/** Geometry rules the shared Zod schema cannot express. Coordinates are original image pixels. */
export function validateGeometry(input) {
  const { imageSize, roi, reference, candidates, confirmed } = input
  if (imageSize.w > LIMITS.imageSide || imageSize.h > LIMITS.imageSide) throw domain('The image dimensions are too large.')
  const image = { x: 0, y: 0, w: imageSize.w, h: imageSize.h }
  if (!inside(roi, image)) throw domain('The inspection region must lie inside the image.')
  if (!inside(reference, image)) throw domain('The reference region must lie inside the image.')
  if (reference.w < 16 || reference.h < 16) throw domain('The reference region must be at least 16 × 16 px.', 'UNSUPPORTED_REFERENCE')
  if (candidates.length > LIMITS.candidates || confirmed.length > LIMITS.confirmed) throw domain('Too many candidates.')
  const candidateIds = new Set()
  for (const candidate of candidates) {
    if (candidateIds.has(candidate.id)) throw domain('Candidate IDs must be unique.')
    candidateIds.add(candidate.id)
    if (!inside(candidate.boxPx, roi)) throw domain('Candidate boxes must lie inside the inspection region.')
  }
  const confirmedIds = new Set()
  for (const defect of confirmed) {
    if (confirmedIds.has(defect.id)) throw domain('Operator decisions must have unique IDs.')
    confirmedIds.add(defect.id)
    if (!DEFECT_TYPES.includes(defect.type)) throw domain('Defect type must be one of ' + DEFECT_TYPES.join(', ') + '.')
    if (!inside(defect.boxPx, roi)) throw domain('Confirmed boxes must lie inside the inspection region.')
  }
  return input
}

function lockKey(ownerId, rollId) {
  return ownerId + ':' + rollId
}

async function assertNoOverlap(ownerId, values, session, exceptId = null) {
  const { startMm, lengthMm } = values.segment
  const clash = await InspectionModel.findOne({
    ownerId, rollId: values.rollId, ...(exceptId && { _id: { $ne: exceptId } }),
    'segment.startMm': { $lt: startMm + lengthMm },
    $expr: { $gt: [{ $add: ['$segment.startMm', '$segment.lengthMm'] }, startMm] },
  }).session(session).lean()
  if (clash) {
    throw new ApiError(409, 'SEGMENT_OVERLAP', 'This roll segment overlaps an existing inspection of the same roll.',
      { inspectionId: String(clash._id) })
  }
}

function rollWrite(ownerId, rollIds, write) {
  return mongoose.connection.transaction(async session => {
    // Touching a per-roll lock makes concurrent writes to the same roll conflict and retry.
    for (const rollId of [...new Set(rollIds)].sort()) {
      await RollLockModel.updateOne({ _id: lockKey(ownerId, rollId) }, { $inc: { epoch: 1 } }, { upsert: true, session })
    }
    return write(session)
  })
}

const owned = (id, ctx) => ({ _id: Id.parse(id), ownerId: requireOwner(ctx) })

export async function listInspections(query, ctx) {
  const { items, meta } = await findPage(InspectionModel, { ownerId: requireOwner(ctx) }, PageQuery.parse(query))
  return { data: items.map(inspectionDto), meta }
}

export async function getInspection(id, ctx) {
  const doc = await InspectionModel.findOne(owned(id, ctx)).lean()
  if (!doc) throw notFound()
  return inspectionDto(doc)
}

export function createInspection(input, ctx) {
  const ownerId = requireOwner(ctx)
  const values = validateGeometry(InspectionInput.parse(input))
  return rollWrite(ownerId, [values.rollId], async session => {
    await assertNoOverlap(ownerId, values, session)
    const [doc] = await InspectionModel.create([{ ...values, ownerId, profileVersion: null, result: null }], { session })
    return inspectionDto(doc.toObject())
  })
}

const changed = () => new ApiError(409, 'CONFLICT', 'The inspection changed. Reload it before trying again.')
// Old documents may predate the revision field.
const versionFilter = doc => ({ revision: doc.revision ?? { $exists: false }, updatedAt: doc.updatedAt })

export async function updateInspection(id, input, ctx, expectedRevision, expectedUpdatedAt) {
  const filter = owned(id, ctx)
  const patch = z.strictObject(InspectionInput.shape).partial().parse(input)
  if (!Object.keys(patch).length) throw domain('Supply a change.')
  const current = await InspectionModel.findOne(filter).lean()
  if (!current) throw notFound()
  if (expectedRevision !== undefined && expectedRevision !== String(current.revision ?? 0)) throw changed()
  if (expectedUpdatedAt !== undefined && expectedUpdatedAt !== current.updatedAt.toISOString()) throw changed()
  const merged = { ...inspectionDto(current), ...patch }
  const values = validateGeometry(InspectionInput.parse(Object.fromEntries(
    Object.keys(InspectionInput.shape).filter(key => merged[key] !== undefined).map(key => [key, merged[key]]))))
  return rollWrite(filter.ownerId, [current.rollId, values.rollId], async session => {
    if (await CutPlanModel.exists({ inspectionId: filter._id, ownerId: filter.ownerId }).session(session)) {
      throw new ApiError(409, 'REFERENCED', 'Delete the cut plans of this inspection before changing it.')
    }
    await assertNoOverlap(filter.ownerId, values, session, filter._id)
    // Any change invalidates the server-computed score and counts as a new revision.
    const doc = await InspectionModel.findOneAndUpdate({ ...filter, ...versionFilter(current) },
      { $set: { ...values, profileVersion: null, result: null }, $inc: { revision: 1 } },
      { session, returnDocument: 'after' }).lean()
    if (!doc) throw changed()
    return inspectionDto(doc)
  })
}

export async function deleteInspection(id, ctx) {
  const filter = owned(id, ctx)
  const current = await InspectionModel.findOne(filter).lean()
  if (!current) throw notFound()
  await rollWrite(filter.ownerId, [current.rollId], async session => {
    if (!(await InspectionModel.exists({ ...filter, ...versionFilter(current) }).session(session))) throw changed()
    if (await CutPlanModel.exists({ inspectionId: filter._id, ownerId: filter.ownerId }).session(session)) {
      throw new ApiError(409, 'REFERENCED', 'Delete the cut plans of this inspection first.')
    }
    await InspectionModel.deleteOne(filter, { session })
  })
}

/** POST /inspections/:id/score — recomputes the result from stored geometry; the client never sends a score. */
export async function scoreStoredInspection(id, input, ctx) {
  const filter = owned(id, ctx)
  const { profileVersion, revision, updatedAt } = ScoreInput.parse(input)
  const doc = await InspectionModel.findOne(filter).lean()
  if (!doc) throw notFound()
  // Reject edits made before this request. The atomic versionFilter below covers later edits.
  if (revision !== undefined && revision !== (doc.revision ?? 0)) throw changed()
  if (updatedAt !== undefined && updatedAt !== doc.updatedAt.toISOString()) throw changed()
  const profile = await loadInspectionProfile(profileVersion)
  const current = inspectionDto(doc)
  let result
  try {
    result = scoreInspection({ ...current, profileVersion }, profile)
  } catch (error) {
    throw fromScoring(error)
  }
  if (result === null) {
    const coverage = segmentCoverage(current)
    throw domain(coverage.calibrated
      ? 'The inspected region covers only part of the declared segment, so no normalized segment score is produced.'
      : 'Calibrate the image before scoring.', coverage.calibrated ? 'PARTIAL_SEGMENT' : 'UNCALIBRATED', coverage)
  }
  const updated = await InspectionModel.findOneAndUpdate({ ...filter, ...versionFilter(doc) },
    { $set: { profileVersion, result } }, { returnDocument: 'after', timestamps: false }).lean()
  if (!updated) throw new ApiError(409, 'CONFLICT', 'The inspection changed while scoring. Reload and try again.')
  return inspectionDto(updated)
}

export async function listCutPlans(query, ctx) {
  const { items, meta } = await findPage(CutPlanModel, { ownerId: requireOwner(ctx) }, PageQuery.parse(query))
  return { data: items.map(cutPlanDto), meta }
}

export async function getCutPlan(id, ctx) {
  const doc = await CutPlanModel.findOne(owned(id, ctx)).lean()
  if (!doc) throw notFound()
  return cutPlanDto(doc)
}

/** POST /cut-plans — the server recomputes the deterministic layout from the owner's calibrated inspection. */
export async function createCutPlan(input, ctx) {
  const ownerId = requireOwner(ctx)
  const values = CutPlanInput.parse(input)
  const inspectionDoc = await InspectionModel.findOne({ _id: values.inspectionId, ownerId }).lean()
  if (!inspectionDoc) throw notFound()
  const inspection = inspectionDto(inspectionDoc)
  const coverage = segmentCoverage(inspection)
  if (!coverage.calibrated) throw domain('Ghost Cut needs a calibrated inspection. Uncalibrated plans stay schematic.', 'UNCALIBRATED')
  if (!coverage.full) throw domain('Ghost Cut needs an inspection covering the full declared segment.', 'PARTIAL_SEGMENT', coverage)
  if (!reviewComplete(inspection)) throw domain('Approve or reject every candidate before planning cuts.', 'REVIEW_INCOMPLETE')
  let plan
  try {
    plan = planCut(inspection, values)
  } catch (error) {
    throw fromScoring(error)
  }
  // Compute outside the transaction, then recheck under the same lock used by edits and deletion.
  return rollWrite(ownerId, [inspection.rollId], async session => {
    const current = await InspectionModel.findOne({ _id: values.inspectionId, ownerId }).session(session).lean()
    if (!current) throw notFound()
    if (current.revision !== inspectionDoc.revision || +current.updatedAt !== +inspectionDoc.updatedAt) throw changed()
    const [doc] = await CutPlanModel.create([{
      ...values, ownerId, positions: plan.positions, unplaced: plan.unplaced,
      utilization: plan.utilization, algorithmVersion: plan.algorithmVersion,
    }], { session })
    return cutPlanDto(doc.toObject())
  })
}

export async function deleteCutPlan(id, ctx) {
  const result = await CutPlanModel.deleteOne(owned(id, ctx))
  if (!result.deletedCount) throw notFound()
}
