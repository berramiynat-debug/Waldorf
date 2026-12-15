import { z } from 'zod'
import { Hex, Id, ModelId, Slug, Source } from './base.js'

export const Structures = z.enum(['plain', 'twill', 'satin', 'knit', 'pile', 'other'])
export const PatternKind = z.enum(['solid', 'stripe', 'plaid', 'floral', 'dot', 'geometric'])
export const FiberPct = z.strictObject({
  fiberId: Slug,
  pct: z.number().min(0).max(100).refine(value => Number(value.toFixed(2)) === value),
})
export const Composition = z.array(FiberPct).min(1).max(100).refine(items =>
  new Set(items.map(item => item.fiberId)).size === items.length &&
  items.reduce((sum, item) => sum + Math.round(item.pct * 100), 0) === 10000,
{ message: 'Use unique fibers totaling exactly 100%.' })
export const Pattern = z.strictObject({
  kind: PatternKind, colors: z.array(Hex).min(1).max(32), scale: z.number().positive(),
  angleDeg: z.number().min(0).max(359), repeat: z.int().positive(),
})
const Cell = z.union([z.literal(0), z.literal(1)])
export const Weave = z.strictObject({
  rows: z.int().min(1).max(32), cols: z.int().min(1).max(32), cells: z.array(Cell).max(1024),
  warpColor: Hex, weftColor: Hex,
}).refine(value => value.cells.length === value.rows * value.cols, { path: ['cells'] })
export const CatalogOrigin = z.strictObject({
  productId: Id, dataVersion: z.string().min(1).max(180), composition: Composition, source: Source,
})
// Derive the label from the immutable source vector, including on pre-existing revisions.
export function hasModifiedComposition(spec) {
  if (!spec.catalogOrigin) return false
  const original = new Map(spec.catalogOrigin.composition.map(row => [row.fiberId, row.pct]))
  return original.size !== spec.composition.length ||
    spec.composition.some(row => original.get(row.fiberId) !== row.pct)
}

export const FabricSpec = z.strictObject({
  composition: Composition, structure: Structures, pattern: Pattern, weave: Weave,
  targetGsm: z.number().positive().nullable(), use: z.string().trim().min(1).max(100).nullable(),
  modelId: ModelId, sources: z.array(Source).max(30),
  catalogOrigin: CatalogOrigin.optional(),
})
