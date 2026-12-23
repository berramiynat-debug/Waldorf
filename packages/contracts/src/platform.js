import { z } from 'zod'
import { Id, IsoDate, ModelId, Name } from './base.js'
import { FabricSpec } from './material.js'
import { FragranceSpec } from './scent-ai.js'

export const Version = z.int().min(1)
export const Owned = { id: Id, ownerId: Id }
const Times = { createdAt: IsoDate, updatedAt: IsoDate }
export const SessionToken = z.string().regex(/^[a-f0-9]{64}$/)
const email = z.string().trim().toLowerCase().pipe(z.email().max(254))
export const Credentials = z.strictObject({
  email,
  password: z.string().min(8).max(72).refine(value => new TextEncoder().encode(value).length <= 72,
    { message: 'Password must fit within 72 UTF-8 bytes.' }),
})
export const User = z.strictObject({ id: Id, email, role: z.enum(['user', 'admin']) })
export const AuthResult = z.strictObject({ user: User, token: SessionToken, expiresAt: IsoDate })
export const Kind = z.enum(['fabric', 'fragrance'])
export const Spec = z.union([FabricSpec, FragranceSpec])
export function parseSpec(kind, value) {
  return (kind === 'fabric' ? FabricSpec : FragranceSpec).parse(value)
}
const Reference = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('inspection'), id: Id }),
  z.strictObject({ kind: z.literal('cutPlan'), id: Id }),
  // Travel plans keep immutable revisions, so the passport pins the exact one that was linked.
  z.strictObject({ kind: z.literal('travelPlan'), id: Id, revisionId: Id }),
])
const References = z.array(Reference).max(3).refine(items => unique(items.map(item => item.kind)), 'Choose one record of each kind.')

function byKind(fields) {
  return z.discriminatedUnion('kind', [
    z.strictObject({ ...fields, kind: z.literal('fabric'), spec: FabricSpec, references: References.optional() }),
    z.strictObject({ ...fields, kind: z.literal('fragrance'), spec: FragranceSpec }),
  ])
}
export const CreateDesign = byKind({ name: Name, favorite: z.boolean().optional() })
export const Design = byKind({ ...Owned, ...Times, name: Name, favorite: z.boolean(), revisionId: Id, version: Version })
export const Snapshot = byKind({ name: Name, favorite: z.boolean() })
export const Revision = z.strictObject({
  ...Owned, designId: Id, parentId: Id.nullable(), snapshot: Snapshot, version: Version, createdAt: IsoDate,
})
export const UpdateDesign = z.strictObject({
  expectedVersion: Version, references: References.optional(), name: Name.optional(), spec: Spec.optional(), favorite: z.boolean().optional(),
}).refine(body => body.name !== undefined || body.spec !== undefined || body.favorite !== undefined || body.references !== undefined,
{ message: 'Supply a change.' })
export const RestoreDesign = z.strictObject({ revisionId: Id, expectedVersion: Version })

function unique(items) {
  return new Set(items).size === items.length
}
export const LookInput = z.strictObject({
  name: Name, fabricRevisionId: Id, fragranceRevisionId: Id.nullable(), productRefs: z.array(Id).max(20).refine(unique),
  modelId: ModelId,
})
export const Look = LookInput.extend({ ...Owned, ...Times })
export const Slot = z.strictObject({
  slot: z.union([z.literal(0), z.literal(1), z.literal(2)]), lookId: Id, light: z.enum(['day', 'evening']),
})
export const CollectionInput = z.strictObject({
  name: Name, lookIds: z.array(Id).max(100).refine(unique), slots: z.array(Slot).max(3),
}).refine(body => unique(body.slots.map(slot => slot.slot)) && body.slots.every(slot => body.lookIds.includes(slot.lookId)),
{ path: ['slots'], message: 'Slots must be unique and reference looks in this collection.' })
export const Collection = z.strictObject({ ...CollectionInput.shape, ...Owned, ...Times }).refine(body =>
  CollectionInput.safeParse({ name: body.name, lookIds: body.lookIds, slots: body.slots }).success, { path: ['slots'] })
