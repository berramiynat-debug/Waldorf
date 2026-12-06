import { z } from 'zod'

export const Id = z.string().regex(/^[0-9a-f]{24}$/)
export const Slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(80)
export const Name = z.string().trim().min(1).max(120)
export const IsoDate = z.iso.datetime()
export const Hex = z.string().regex(/^#[0-9a-f]{6}$/i).transform(value => value.toUpperCase())
export const ModelId = z.enum(['dress', 'blazer', 'skirt'])
export const HttpsUrl = z.url({ protocol: /^https$/ })
export const Source = z.strictObject({
  provider: Name,
  externalId: z.string().min(1).max(180),
  url: HttpsUrl.nullable(),
  fetchedAt: IsoDate,
  mode: z.enum(['live', 'snapshot', 'manual']),
  license: Name,
  rights: z.enum(['allowed', 'restricted', 'unknown']),
}).refine(source => source.url !== null || source.mode === 'manual', { path: ['url'] })

export const PageQuery = z.strictObject({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
})
export const pageMeta = z.strictObject({ page: z.int().positive(), limit: z.int().positive(), total: z.int().nonnegative() })
export const ErrorEnvelope = z.strictObject({
  error: z.strictObject({ code: z.string(), message: z.string(), details: z.unknown().optional(), requestId: z.string() }),
})
