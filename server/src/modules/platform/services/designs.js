import { isDeepStrictEqual } from 'node:util'
import mongoose from 'mongoose'
import { z } from 'zod'
import {
  CreateDesign, FabricWriteInput, Id, Kind, PageQuery, RestoreDesign, Snapshot, UpdateDesign, parseSpec,
  unavailableFabricFiberIds,
} from '@waldorf/contracts'
import { requireOwner } from '../../../middleware/session.js'
import { ApiError, notFound } from '../../../utils/http.js'
import { findPage, literalSearch } from '../../../utils/paged.js'
import { getProductDetails } from '../../../services/data/index.js'
import { getLibrary } from '../../discovery/services/library.js'
import { DesignModel, RevisionModel } from '../models/archive.js'
import { designDto, revisionDto } from './dto.js'

const designQuery = PageQuery.extend({
  q: z.string().trim().min(1).max(120).optional(), kind: Kind.optional(),
  favorite: z.enum(['true', 'false']).optional(), sort: z.enum(['recent', 'oldest', 'name']).default('recent'),
})
const sorts = { recent: { updatedAt: -1, _id: 1 }, oldest: { createdAt: 1, _id: 1 }, name: { name: 1, _id: 1 } }
const versionConflict = () => new ApiError(409, 'VERSION_CONFLICT', 'This design changed. Reload it and try again.')
const ownedDesign = (id, ctx) => ({ _id: Id.parse(id), ownerId: requireOwner(ctx), deletedAt: null })

export async function listDesigns(input, ctx) {
  const options = designQuery.parse(input)
  const filter = { ownerId: requireOwner(ctx), deletedAt: null }
  if (options.kind) filter.kind = options.kind
  if (options.q) filter.name = literalSearch(options.q)
  if (options.favorite) filter.favorite = options.favorite === 'true'
  const { items, meta } = await findPage(DesignModel, filter, options, sorts[options.sort])
  return { data: items.map(designDto), meta }
}

export async function getDesign(id, ctx) {
  const doc = await DesignModel.findOne(ownedDesign(id, ctx)).lean()
  if (!doc) throw notFound()
  return designDto(doc)
}

// The optional owner modules register these models on the shared connection.
// Validate only new links. Historic revisions keep their original IDs after a deletion.
const referenceModels = { inspection: 'Inspection', cutPlan: 'CutPlan', travelPlan: 'ClimatePlanRevision' }
async function verifyReferences(references, ownerId, session) {
  if (!references?.length) return
  const inspectionId = references.find(ref => ref.kind === 'inspection')?.id
  for (const { kind, id, revisionId } of references) {
    const model = mongoose.models[referenceModels[kind]]
    const filter = kind === 'travelPlan' ? { _id: revisionId, planId: id, ownerId } : { _id: id, ownerId }
    if (kind === 'cutPlan' && inspectionId) filter.inspectionId = inspectionId
    if (!model || !await model.exists(filter).session(session)) throw notFound()
  }
}

async function validateFabricWrite(spec, session) {
  FabricWriteInput.parse({ spec })
  const fiberIds = unavailableFabricFiberIds(spec, await getLibrary(session))
  if (fiberIds.length) {
    throw new ApiError(422, 'FIBER_UNAVAILABLE', 'A fiber is absent from the permitted Textile Library.', { fiberIds })
  }
}

export function createDesign(input, ctx) {
  const ownerId = requireOwner(ctx)
  const payload = CreateDesign.parse(input)
  return mongoose.connection.transaction(async session => {
    if (payload.kind === 'fabric') await validateFabricWrite(payload.spec, session)
    const origin = payload.kind === 'fabric' && payload.spec.catalogOrigin
    if (origin) {
      const { meta } = await getProductDetails(origin.productId, session)
      if (!isDeepStrictEqual(meta.catalogOrigin, origin)) {
        throw new ApiError(409, 'CATALOG_ORIGIN_CHANGED', 'Reopen the catalog product to verify the shell evidence.')
      }
    }
    await verifyReferences(payload.references, ownerId, session)
    const designId = new mongoose.Types.ObjectId()
    const snapshot = Snapshot.parse({ ...payload, favorite: payload.favorite ?? false })
    const [revision] = await RevisionModel.create([{ ownerId, designId, parentId: null, version: 1, snapshot }], { session })
    const [design] = await DesignModel.create([{
      _id: designId, ownerId, ...snapshot, revisionId: revision._id, version: 1,
    }], { session })
    return designDto(design)
  })
}

async function revise(id, expectedVersion, ctx, getSnapshot) {
  const filter = ownedDesign(id, ctx)
  return mongoose.connection.transaction(async session => {
    const current = await DesignModel.findOne(filter).session(session).lean()
    if (!current) throw notFound()
    if (current.version !== expectedVersion) throw versionConflict()
    const nextSnapshot = await getSnapshot(current, session)
    if (current.references && !nextSnapshot.references) nextSnapshot.references = []
    const snapshot = Snapshot.parse(nextSnapshot)
    const next = new mongoose.Types.ObjectId()
    const version = expectedVersion + 1
    const updated = await DesignModel.findOneAndUpdate({ ...filter, version: expectedVersion },
      { $set: { ...snapshot, version, revisionId: next } }, { session, returnDocument: 'after' }).lean()
    if (!updated) throw versionConflict()
    await RevisionModel.create([{
      _id: next, ownerId: current.ownerId, designId: current._id, parentId: current.revisionId, version, snapshot,
    }], { session })
    return designDto(updated)
  })
}

export function updateDesign(id, input, ctx) {
  const patch = UpdateDesign.parse(input)
  return revise(id, patch.expectedVersion, ctx, async (current, session) => {
    const references = patch.references ?? current.references
    if (patch.references && !isDeepStrictEqual(references, current.references)) {
      await verifyReferences(references, current.ownerId, session)
    }
    const spec = patch.spec === undefined ? current.spec : parseSpec(current.kind, patch.spec)
    if (current.kind === 'fabric') {
      if (patch.spec !== undefined) await validateFabricWrite(spec, session)
      if (spec.catalogOrigin && !isDeepStrictEqual(spec.catalogOrigin, current.spec.catalogOrigin)) {
        throw new ApiError(409, 'CATALOG_ORIGIN_CHANGED', 'A saved design keeps its original catalog evidence.')
      }
      if (current.spec.catalogOrigin) spec.catalogOrigin = current.spec.catalogOrigin
    }
    return { kind: current.kind, name: patch.name ?? current.name, favorite: patch.favorite ?? current.favorite,
      spec, ...(references && { references }) }
  })
}

export function restoreDesign(id, input, ctx) {
  const body = RestoreDesign.parse(input)
  return revise(id, body.expectedVersion, ctx, async (current, session) => {
    const old = await RevisionModel.findOne({ _id: body.revisionId, designId: current._id, ownerId: current.ownerId }).session(session).lean()
    if (!old) throw notFound()
    if (current.kind === 'fabric') await validateFabricWrite(old.snapshot.spec, session)
    return old.snapshot
  })
}

export async function deleteDesign(id, expectedVersion, ctx) {
  const filter = ownedDesign(id, ctx)
  const result = await DesignModel.updateOne({ ...filter, version: expectedVersion }, { $set: { deletedAt: new Date() } })
  if (result.matchedCount) return
  if (await DesignModel.exists(filter)) throw versionConflict()
  throw notFound()
}

export async function getRevision(id, ctx) {
  const rev = await RevisionModel.findOne({ _id: Id.parse(id), ownerId: requireOwner(ctx) }).lean()
  if (!rev) throw notFound()
  return revisionDto(rev)
}

export async function listRevisions(id, input, ctx) {
  await getDesign(id, ctx)
  const { items, meta } = await findPage(RevisionModel,
    { designId: id, ownerId: requireOwner(ctx) }, PageQuery.parse(input), { version: -1 })
  return { data: items.map(revisionDto), meta }
}
