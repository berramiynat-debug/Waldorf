import { Collection, Design, Look, Revision } from '@waldorf/contracts'

const id = value => String(value)
const optionalId = value => value ? id(value) : null
const owned = doc => ({ id: id(doc._id), ownerId: id(doc.ownerId), createdAt: doc.createdAt.toISOString() })
const timed = doc => ({ ...owned(doc), updatedAt: doc.updatedAt.toISOString() })

export const designDto = doc => Design.parse({
  ...timed(doc), kind: doc.kind, name: doc.name, spec: doc.spec,
  ...(doc.references && { references: doc.references }),
  revisionId: id(doc.revisionId), version: doc.version, favorite: doc.favorite,
})
export const revisionDto = doc => Revision.parse({
  ...owned(doc), designId: id(doc.designId), parentId: optionalId(doc.parentId), snapshot: doc.snapshot, version: doc.version,
})
export const lookDto = doc => Look.parse({
  ...timed(doc), name: doc.name, fabricRevisionId: id(doc.fabricRevisionId),
  fragranceRevisionId: optionalId(doc.fragranceRevisionId), productRefs: doc.productRefs.map(id), modelId: doc.modelId,
})
export const collectionDto = doc => Collection.parse({
  ...timed(doc), name: doc.name, lookIds: doc.lookIds.map(id),
  slots: doc.slots.map(slot => ({ slot: slot.slot, lookId: id(slot.lookId), light: slot.light })),
})
