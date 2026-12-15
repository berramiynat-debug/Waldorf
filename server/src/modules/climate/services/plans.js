import mongoose from 'mongoose'
import { Id } from '@waldorf/contracts'
import { requireOwner } from '../../../middleware/session.js'
import { ApiError, notFound } from '../../../utils/http.js'
import { PlanCreate, PlanListQuery, PlanRestore, PlanUpdate } from '../contracts.js'
import { ClimatePlanModel, ClimatePlanRevisionModel } from '../models/plan.js'
import { computeCapsule } from './climate.js'

const conflict = () => new ApiError(409, 'VERSION_CONFLICT', 'This plan changed. Reload it and try again.')
const round = (value, digits) => Math.round(value * 10 ** digits) / 10 ** digits

/**
 * Architectural gate: the plan collections are a proposal, not an approved shared schema.
 * Until Berra approves and CLIMATE_PLAN_STORAGE=enabled is configured, every plan operation returns
 * 503 FEATURE_UNAVAILABLE / pending_contract_approval and no collection or index is created.
 */
export function planStorageEnabled(env = process.env) {
  return env.CLIMATE_PLAN_STORAGE === 'enabled'
}
const pendingApproval = () => new ApiError(503, 'FEATURE_UNAVAILABLE',
  'Saved travel plans are pending shared-contract approval. You can still generate, print and export a capsule.',
  { port: 'planStorage', owner: 'Berra', status: 'pending_contract_approval' })

let ready = null
async function createIfMissing(model) {
  try {
    await model.createCollection()
  } catch (error) {
    if (error.code !== 48) throw error // NamespaceExists
  }
}
export function ensurePlanStorage(env = process.env) {
  if (!planStorageEnabled(env)) return Promise.reject(pendingApproval())
  ready ??= (async () => {
    // Collections must exist before the transactional writes below.
    await Promise.all([ClimatePlanModel, ClimatePlanRevisionModel].map(createIfMissing))
    await Promise.all([ClimatePlanModel.createIndexes(), ClimatePlanRevisionModel.createIndexes()])
  })().catch(error => {
    ready = null
    throw error
  })
  return ready
}

/** Saved destinations never keep precise coordinates: 2 decimals for chosen places, 1 for device geolocation. */
export function privacySafeInput(input) {
  const destination = { ...input.destination }
  if (destination.coordinates) {
    const digits = destination.geolocated ? 1 : 2
    destination.coordinates = { latitude: round(destination.coordinates.latitude, digits),
      longitude: round(destination.coordinates.longitude, digits) }
  }
  return { ...input, destination }
}

const iso = value => (value instanceof Date ? value.toISOString() : value)
export function planDto(doc) {
  return {
    id: String(doc._id), ownerId: String(doc.ownerId), name: doc.name, version: doc.version, revisionId: String(doc.revisionId),
    input: doc.input, result: doc.result, forecastSnapshot: doc.forecastSnapshot, policyVersion: doc.policyVersion,
    algorithmVersion: doc.algorithmVersion, createdAt: iso(doc.createdAt), updatedAt: iso(doc.updatedAt),
  }
}
function summaryDto(doc) {
  const { input, result, forecastSnapshot } = doc
  return { id: String(doc._id), name: doc.name, version: doc.version, revisionId: String(doc.revisionId),
    destination: input.destination.label ?? input.destination.city ?? null, startDate: input.startDate, endDate: input.endDate,
    limit: input.limit, itemCount: result.capsule?.length ?? 0, coverage: result.coverage?.ratio ?? null,
    forecastFetchedAt: forecastSnapshot?.fetchedAt ?? null, updatedAt: iso(doc.updatedAt) }
}
function revisionDto(doc) {
  return { id: String(doc._id), planId: String(doc.planId), version: doc.version, parentId: doc.parentId ? String(doc.parentId) : null,
    reason: doc.reason, restoredFrom: doc.restoredFrom ? String(doc.restoredFrom) : null, createdAt: iso(doc.createdAt),
    snapshot: doc.snapshot }
}

const owned = (id, ctx) => ({ _id: Id.parse(id), ownerId: requireOwner(ctx), deletedAt: null })
const snapshotOf = plan => ({ name: plan.name, input: plan.input, result: plan.result, forecastSnapshot: plan.forecastSnapshot,
  policyVersion: plan.policyVersion, algorithmVersion: plan.algorithmVersion })

async function computed(input, ctx, options) {
  const safe = privacySafeInput(input)
  const outcome = await computeCapsule(safe, ctx, options)
  const { forecastSnapshot, ...result } = outcome
  delete result.schemaVersion
  return { input: safe, result, forecastSnapshot, policyVersion: outcome.policyVersion, algorithmVersion: outcome.algorithmVersion }
}

export async function createPlan(body, ctx, options) {
  await ensurePlanStorage()
  const ownerId = requireOwner(ctx)
  const { name, input } = PlanCreate.parse(body)
  const values = await computed(input, ctx, options)
  return mongoose.connection.transaction(async session => {
    const planId = new mongoose.Types.ObjectId()
    const revisionId = new mongoose.Types.ObjectId()
    const plan = { _id: planId, ownerId, name, version: 1, revisionId, ...values }
    await ClimatePlanRevisionModel.create([{ _id: revisionId, ownerId, planId, version: 1, reason: 'create', snapshot: snapshotOf(plan) }], { session })
    const [doc] = await ClimatePlanModel.create([plan], { session })
    return planDto(doc.toObject())
  })
}

export async function listPlans(query, ctx) {
  await ensurePlanStorage()
  const { page, limit } = PlanListQuery.parse(query)
  const filter = { ownerId: requireOwner(ctx), deletedAt: null }
  const [items, total] = await Promise.all([
    ClimatePlanModel.find(filter).sort({ updatedAt: -1, _id: 1 }).skip((page - 1) * limit).limit(limit).lean(),
    ClimatePlanModel.countDocuments(filter),
  ])
  return { data: items.map(summaryDto), meta: { page, limit, total } }
}

export async function getPlan(id, ctx) {
  await ensurePlanStorage()
  const doc = await ClimatePlanModel.findOne(owned(id, ctx)).lean()
  if (!doc) throw notFound()
  return planDto(doc)
}

async function writeRevision(filter, expectedVersion, next, reason, ctx, restoredFrom = null) {
  const ownerId = requireOwner(ctx)
  return mongoose.connection.transaction(async session => {
    const current = await ClimatePlanModel.findOne(filter).session(session).lean()
    if (!current) throw notFound()
    if (current.version !== expectedVersion) throw conflict()
    const revisionId = new mongoose.Types.ObjectId()
    const version = current.version + 1
    const plan = { ...current, ...next, version, revisionId }
    await ClimatePlanRevisionModel.create([{ _id: revisionId, ownerId, planId: current._id, version, parentId: current.revisionId,
      reason, restoredFrom, snapshot: snapshotOf(plan) }], { session })
    const updated = await ClimatePlanModel.findOneAndUpdate({ ...filter, version: expectedVersion },
      { $set: { ...next, version, revisionId } }, { session, returnDocument: 'after' }).lean()
    if (!updated) throw conflict()
    return planDto(updated)
  })
}

/** Rename, edit inputs or explicitly refresh the forecast. Every change is a new immutable revision. */
export async function updatePlan(id, body, ctx, options) {
  await ensurePlanStorage()
  const patch = PlanUpdate.parse(body)
  const filter = owned(id, ctx)
  const current = await ClimatePlanModel.findOne(filter).lean()
  if (!current) throw notFound()
  if (current.version !== patch.expectedVersion) throw conflict()
  const next = {}
  if (patch.name !== undefined) next.name = patch.name
  let reason = 'rename'
  if (patch.input !== undefined || patch.refresh) {
    Object.assign(next, await computed(patch.input ?? current.input, ctx, options))
    reason = patch.input !== undefined ? 'edit' : 'refresh'
  }
  return writeRevision(filter, patch.expectedVersion, next, reason, ctx)
}

export async function restorePlan(id, body, ctx) {
  await ensurePlanStorage()
  const { revisionId, expectedVersion } = PlanRestore.parse(body)
  const filter = owned(id, ctx)
  const revision = await ClimatePlanRevisionModel.findOne({ _id: revisionId, planId: filter._id, ownerId: filter.ownerId }).lean()
  if (!revision) throw notFound()
  const { name, input, result, forecastSnapshot, policyVersion, algorithmVersion } = revision.snapshot
  return writeRevision(filter, expectedVersion, { name, input, result, forecastSnapshot, policyVersion, algorithmVersion },
    'restore', ctx, revision._id)
}

export async function listPlanRevisions(id, query, ctx) {
  await ensurePlanStorage()
  const { page, limit } = PlanListQuery.parse(query)
  const filter = owned(id, ctx)
  if (!(await ClimatePlanModel.exists(filter))) throw notFound()
  const revFilter = { planId: filter._id, ownerId: filter.ownerId }
  const [items, total] = await Promise.all([
    ClimatePlanRevisionModel.find(revFilter).sort({ version: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    ClimatePlanRevisionModel.countDocuments(revFilter),
  ])
  return { data: items.map(revisionDto), meta: { page, limit, total } }
}

/** Soft delete: the plan leaves lists, revisions remain for audit and any Passport reference. */
export async function deletePlan(id, ctx) {
  await ensurePlanStorage()
  const updated = await ClimatePlanModel.updateOne(owned(id, ctx), { $set: { deletedAt: new Date() } })
  if (!updated.matchedCount) throw notFound()
}

/**
 * Passport handoff (Berra): the exact owned revision of a plan, or null when it is not the actor's.
 * Returns only plan facts with their weather attribution; no precise personal location.
 */
export async function getPlanRevisionForPassport(planId, revisionId, ctx) {
  await ensurePlanStorage()
  const ownerId = requireOwner(ctx)
  const revision = await ClimatePlanRevisionModel.findOne({ _id: Id.parse(revisionId), planId: Id.parse(planId), ownerId }).lean()
  if (!revision) return null
  const { name, input, result, forecastSnapshot, policyVersion, algorithmVersion } = revision.snapshot
  return { kind: 'travel-capsule', planId: String(revision.planId), revisionId: String(revision._id), version: revision.version,
    name, destination: input.destination.label ?? input.destination.city ?? null, startDate: input.startDate, endDate: input.endDate,
    items: (result.capsule ?? []).map(item => ({ id: item.id, slot: item.slot, owned: item.owned, source: item.product?.source ?? null })),
    coverage: result.coverage, unmetNeeds: result.unmetNeeds, forecast: forecastSnapshot?.available
      ? { snapshotId: forecastSnapshot.snapshotId, fetchedAt: forecastSnapshot.fetchedAt, provider: forecastSnapshot.source?.provider ?? null,
        attribution: forecastSnapshot.attribution } : null,
    policyVersion, algorithmVersion, createdAt: iso(revision.createdAt),
    limitations: 'Heuristic packing suggestion. Not a certification, booking or weather guarantee.' }
}
