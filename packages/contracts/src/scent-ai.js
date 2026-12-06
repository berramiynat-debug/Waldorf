import { z } from 'zod'
import { Name, Slug, Source } from './base.js'

export const NoteChoice = z.strictObject({ noteId: Slug, intensity: z.int().min(1).max(5) })
const Layer = z.array(NoteChoice).max(60).refine(items => new Set(items.map(item => item.noteId)).size === items.length)
export const FragranceSpec = z.strictObject({
  top: Layer, heart: Layer, base: Layer, bottleStyle: Name, sources: z.array(Source).max(30),
}).refine(spec => spec.top.length + spec.heart.length + spec.base.length > 0, { message: 'Choose at least one note.' })

export const Perfume = z.strictObject({
  id: z.string().min(1), externalId: z.string().min(1), house: Name, name: Name,
  top: z.array(Slug).nullable(), heart: z.array(Slug).nullable(), base: z.array(Slug).nullable(), source: Source,
})
