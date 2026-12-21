import mongoose from 'mongoose'
import { TechnicalSample, TechnicalSampleQuery } from '@waldorf/contracts'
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

const knittingDoi = '10.17632/vs2vjzkw5h.1'
const knittingSource = {
  title: 'knitting-dataset', author: 'Toufique Ahmed', version: '1', doi: knittingDoi,
  url: 'https://data.mendeley.com/datasets/vs2vjzkw5h/1',
  license: 'CC BY 4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
}

export async function readPublicTechnicalSamples(input) {
  const { data, meta } = await readTechnicalSamples(input, { sourceDoi: knittingDoi })
  return {
    data: data.map(row => TechnicalSample.parse({
      id: row.id, construction: row.construction, constructionLabel: row.constructionLabel,
      fiberIds: row.fiberIds, gsm: row.gsm ?? null, compositionPercentages: row.compositionPercentages,
    })),
    meta: { ...meta, source: knittingSource },
  }
}

export async function readTechnicalSamples(input = {}, { sourceDoi } = {}) {
  const { page, limit, construction, fiberId, minGsm, maxGsm } = TechnicalSampleQuery.parse(input)
  const filters = {
    ...(sourceDoi && { sourceDoi }),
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
  const byId = new Map((await compositions.find({ _id: { $in: rows.map(row => row._id) },
    ...(sourceDoi && { sourceDoi }) }).toArray())
    .map(row => [row._id, row]))
  const data = rows.map(({ _id: id, ...row }) => ({ id, ...row,
    compositionPercentages: byId.get(id)?.compositionPercentages ?? null,
    workbookRowIds: byId.get(id)?.workbookRowIds ?? [],
  }))
  return { data, meta: { page, limit, total } }
}
