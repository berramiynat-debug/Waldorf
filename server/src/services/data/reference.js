import mongoose from 'mongoose'
import { z } from 'zod'
import { PageQuery, Slug } from '@waldorf/contracts'
import { CatalogueMetadata } from './models.js'
import { ApiError } from '../../utils/http.js'

export const FRAGRANCE_REFERENCE_METHOD = 'pyramid-pair-jaccard-v1'
export const FragranceReference = mongoose.model('FragranceReference', new mongoose.Schema({
  _id: String, version: String, sourceSha256: String, referenceSha256: String, method: String,
  houses: [mongoose.Schema.Types.Mixed], profiles: [mongoose.Schema.Types.Mixed],
  aliases: [mongoose.Schema.Types.Mixed], graph: mongoose.Schema.Types.Mixed,
}, { versionKey: false, collection: 'fragranceReferences' }))

export function buildNoteGraph(perfumes, noteIds) {
  const occurrences = new Map()
  const pairs = new Map()
  const seen = new Set()
  for (const row of perfumes) {
    if (seen.has(row.id)) throw new Error('Duplicate perfume in note graph.')
    seen.add(row.id)
    const ids = [...new Set([...(row.top ?? []), ...(row.heart ?? []), ...(row.base ?? [])])].sort()
    for (const [index, id] of ids.entries()) {
      if (!noteIds.has(id)) throw new Error('Unresolved note in note graph.')
      occurrences.set(id, (occurrences.get(id) ?? 0) + 1)
      for (const other of ids.slice(index + 1)) {
        const key = id + ':' + other
        pairs.set(key, (pairs.get(key) ?? 0) + 1)
      }
    }
  }
  return {
    perfumeCount: seen.size,
    nodes: [...noteIds].sort().map(id => ({ id, occurrences: occurrences.get(id) ?? 0 })),
    edges: [...pairs.keys()].sort().map(key => {
      const [from, to] = key.split(':')
      const count = pairs.get(key)
      return { from, to, occurrences: count, weight: count / (occurrences.get(from) + occurrences.get(to) - count) }
    }),
  }
}

export async function readFragranceReference() {
  const active = await CatalogueMetadata.findOne({ _id: 'fragrance:scento', status: 'active' }).lean()
  const reference = active && await FragranceReference.findById(active.source.catalogueKey).select('-_id').lean()
  if (!reference || reference.sourceSha256 !== active.source.datasetSha256 ||
      reference.method !== FRAGRANCE_REFERENCE_METHOD) {
    throw new ApiError(503, 'FRAGRANCE_REFERENCE_UNAVAILABLE', 'The active fragrance version needs its verified reference data.')
  }
  return reference
}

const technicalQuery = PageQuery.extend({
  construction: Slug.optional(),
  fiberId: Slug.optional(),
  minGsm: z.coerce.number().positive().optional(),
  maxGsm: z.coerce.number().positive().optional(),
}).refine(input => !input.minGsm || !input.maxGsm || input.minGsm <= input.maxGsm)

export async function readTechnicalSamples(input = {}) {
  const { page, limit, construction, fiberId, minGsm, maxGsm } = technicalQuery.parse(input)
  const filters = {
    ...(construction && { construction }),
    ...(fiberId && { fiberIds: fiberId }),
    ...((minGsm || maxGsm) && { gsm: { ...(minGsm && { $gte: minGsm }), ...(maxGsm && { $lte: maxGsm }) } }),
  }
  const samples = mongoose.connection.db.collection('knitting_samples_normalized_v1')
  const compositions = mongoose.connection.db.collection('knitting_compositions_mendeley_v1')
  const [total, rows] = await Promise.all([
    samples.countDocuments(filters),
    samples.find(filters).sort({ _id: 1 }).skip((page - 1) * limit).limit(limit).toArray(),
  ])
  const byId = new Map((await compositions.find({ _id: { $in: rows.map(row => row._id) } }).toArray())
    .map(row => [row._id, row]))
  const data = rows.map(({ _id: id, ...row }) => ({ id, ...row,
    compositionPercentages: byId.get(id)?.compositionPercentages ?? null,
    workbookRowIds: byId.get(id)?.workbookRowIds ?? [],
  }))
  return { data, meta: { page, limit, total } }
}
