import { z } from 'zod'
import { Hex, HttpsUrl, Id, Name, PageQuery, Slug, Source } from './base.js'
import { Composition, FabricSpec, PatternKind, Structures } from './material.js'

export const Market = z.string().trim().toUpperCase().pipe(z.string().regex(/^[A-Z]{2}$/))
export const Currency = z.string().trim().toUpperCase().pipe(z.string().regex(/^[A-Z]{3}$/))
export const GarmentPart = z.strictObject({
  part: z.enum(['shell', 'lining', 'filling', 'other']), composition: Composition.nullable(),
})
export const Product = z.strictObject({
  id: Id, provider: Name, externalId: z.string().min(1).max(180), brand: Name, market: Market,
  name: Name, category: Name.nullable(), url: HttpsUrl, garmentParts: z.array(GarmentPart).max(30),
  pattern: Name.nullable(), structure: Name.nullable(), colorHex: Hex.nullable(), price: z.number().nonnegative().nullable(),
  stock: z.boolean().nullable().optional(), currency: Currency.nullable(), imageUrl: HttpsUrl.nullable(), source: Source,
})
const CatalogScope = z.enum(['fashion', 'home', 'all'])
export const ProductQuery = PageQuery.extend({
  market: Market.default('TR'), brand: Name.optional(), category: Name.optional(), q: z.string().trim().min(1).max(1000)
    .refine(value => value.length <= 120 || HttpsUrl.safeParse(value).success, 'Use up to 120 characters or an exact HTTPS URL.').optional(),
  scope: CatalogScope.optional(), colorHex: Hex.optional(),
  currency: Currency.optional(), maxPrice: z.coerce.number().nonnegative().optional(), pattern: PatternKind.optional(),
  excludeFibers: z.string().max(2430).transform(value => value.split(',')).pipe(z.array(Slug).max(30)).optional(),
}).refine(query => query.maxPrice === undefined || query.currency !== undefined, { path: ['currency'] })
export const Fiber = z.strictObject({
  id: Slug, name: Name, synonyms: z.array(Name), type: z.enum(['natural', 'regenerated', 'synthetic']),
  sources: z.array(Source).min(1),
})
export const Sample = z.strictObject({
  id: Slug, name: Name, composition: Composition.nullable(), structure: Structures.nullable(),
  measuredGsm: z.number().positive().nullable(), source: Source,
})
const LibraryTerm = z.strictObject({ id: Slug, name: Name })
export const Library = z.strictObject({
  fibers: z.array(Fiber), structures: z.array(LibraryTerm), patterns: z.array(LibraryTerm), samples: z.array(Sample),
})
export const TechnicalSampleQuery = PageQuery.extend({
  construction: Slug.optional(),
  fiberId: Slug.optional(),
  minGsm: z.coerce.number().positive().optional(),
  maxGsm: z.coerce.number().positive().optional(),
}).refine(input => !input.minGsm || !input.maxGsm || input.minGsm <= input.maxGsm, { path: ['maxGsm'] })
export const TechnicalSample = z.strictObject({
  id: z.string().regex(/^knitting-sample-v1:[a-f0-9]{64}$/),
  construction: Slug, constructionLabel: Name, fiberIds: z.array(Slug),
  gsm: z.number().positive().nullable(), compositionPercentages: Composition.nullable(),
})
export const dimensions = ['composition', 'pattern', 'color', 'structure', 'use']
export const defaultWeights = Object.freeze({ composition: 50, pattern: 20, color: 15, structure: 10, use: 5 })
const MatchWeights = z.strictObject(Object.fromEntries(dimensions.map(key => [key, z.number().min(0).max(1e6)])))
  .refine(value => Object.values(value).some(weight => weight > 0), { message: 'Use at least one active weight.' })
export const MatchFilters = z.strictObject({
  brand: Name.optional(), category: Name.optional(), scope: CatalogScope.optional(), colorHex: Hex.optional(),
  maxPrice: z.number().nonnegative().optional(),
  currency: Currency.optional(), excludeFibers: z.array(Slug).max(30).optional(), pattern: PatternKind.optional(),
}).refine(filters => filters.maxPrice === undefined || filters.currency !== undefined, { path: ['currency'] })
export const MatchInput = z.strictObject({
  spec: FabricSpec, market: Market.default('TR'), filters: MatchFilters.default({}), weights: MatchWeights.optional(),
  page: z.int().min(1).max(10000).optional(), limit: z.int().min(1).max(100).optional(),
  productIds: z.array(Id).min(1).max(20).optional(),
})
const Score = z.number().min(0).max(100).nullable()
export const Match = z.strictObject({
  id: z.string().min(1), score: Score, coverage: z.number().min(0).max(1),
  breakdown: z.array(z.strictObject({ key: Slug, weight: z.number().nonnegative(), score: Score })), source: Source,
})
export const MatchResult = z.strictObject({
  matches: z.array(Match), lowCoverage: z.array(Match), totalCandidates: z.int().nonnegative(),
})
export const CatalogImport = z.strictObject({
  market: Market.default('TR'), brand: Name.default('zara'), limit: z.int().min(1).max(20).default(20),
})
