import mongoose from 'mongoose'
import { z } from 'zod'
import { CollectionInput, Id, LookInput, PageQuery } from '@waldorf/contracts'
import { requireOwner } from '../../../middleware/session.js'
import { ApiError, failValidation, notFound } from '../../../utils/http.js'
import { findPage } from '../../../utils/paged.js'
import { ProductModel, publicCatalog } from '../../discovery/models/product.js'
import { UserModel } from '../models/auth.js'
import { CollectionModel, LookModel, RevisionModel } from '../models/archive.js'
import { collectionDto, lookDto } from './dto.js'

function ownerWrite(ctx, update) {
  const ownerId = requireOwner(ctx)
  return mongoose.connection.transaction(async session => {
    // Serialize look and collection changes for this owner to prevent dangling references.
    const guard = await UserModel.updateOne({ _id: ownerId }, { $inc: { archiveEpoch: 1 } }, { session, timestamps: false })
    if (!guard.matchedCount) throw notFound()
    return update(ownerId, session)
  })
}

async function validateLook(input, ownerId, session, oldProducts = []) {
  const pins = [[input.fabricRevisionId, 'fabric'], [input.fragranceRevisionId, 'fragrance']]
  for (const [id, kind] of pins) {
    if (id === null) continue
    const revision = await RevisionModel.findOne({ _id: id, ownerId }).session(session).lean()
    if (!revision) throw notFound()
    if (revision.snapshot.kind !== kind) throw failValidation('This revision has the wrong design kind.')
  }
  const newProducts = input.productRefs.filter(id => !oldProducts.includes(id))
  const products = await ProductModel.countDocuments({ ...publicCatalog(), _id: { $in: newProducts } }).session(session)
  if (products !== newProducts.length) throw notFound()
}

async function validateCollection(input, ownerId, session) {
  const count = await LookModel.countDocuments({ _id: { $in: input.lookIds }, ownerId }).session(session)
  if (count !== input.lookIds.length) throw notFound()
}

function archiveService(Model, inputSchema, dto, validate, beforeDelete) {
  const owned = (id, ctx) => ({ _id: Id.parse(id), ownerId: requireOwner(ctx) })
  return {
    async list(input, ctx) {
      const { items, meta } = await findPage(Model, { ownerId: requireOwner(ctx) }, PageQuery.parse(input))
      return { data: items.map(dto), meta }
    },
    async get(id, ctx) {
      const doc = await Model.findOne(owned(id, ctx)).lean()
      if (!doc) throw notFound()
      return dto(doc)
    },
    create(input, ctx) {
      const values = inputSchema.parse(input)
      return ownerWrite(ctx, async (ownerId, session) => {
        await validate(values, ownerId, session)
        const [doc] = await Model.create([{ ...values, ownerId }], { session })
        return dto(doc)
      })
    },
    patch(id, input, ctx) {
      const patch = z.strictObject(inputSchema.shape).partial().parse(input)
      if (!Object.keys(patch).length) throw failValidation('Supply a change.')
      const filter = owned(id, ctx)
      return ownerWrite(ctx, async (ownerId, session) => {
        const doc = await Model.findOne(filter).session(session).lean()
        if (!doc) throw notFound()
        const old = dto(doc)
        const values = inputSchema.parse(Object.fromEntries(Object.keys(inputSchema.shape).map(key => [
          key, Object.hasOwn(patch, key) ? patch[key] : old[key],
        ])))
        await validate(values, ownerId, session, old.productRefs)
        const updated = await Model.findOneAndUpdate(filter, { $set: values }, { session, returnDocument: 'after' }).lean()
        return dto(updated)
      })
    },
    remove(id, ctx) {
      const filter = owned(id, ctx)
      return ownerWrite(ctx, async (ownerId, session) => {
        if (!(await Model.exists(filter).session(session))) throw notFound()
        await beforeDelete?.(id, ownerId, session)
        await Model.deleteOne(filter, { session })
      })
    },
  }
}

export const looks = archiveService(LookModel, LookInput, lookDto, validateLook, async (id, ownerId, session) => {
  if (await CollectionModel.exists({ ownerId, lookIds: id }).session(session)) {
    throw new ApiError(409, 'REFERENCED', 'Remove this look from its collections first.')
  }
})
export const createLook = looks.create
export const collections = archiveService(CollectionModel, CollectionInput, collectionDto, validateCollection)
