import mongoose from 'mongoose'
import { z } from 'zod'
import { IsoDate, Name, PageQuery, Perfume, Slug, Source } from '@waldorf/contracts'
import { ApiError, notFound } from '../../utils/http.js'
import { findPage, literalSearch } from '../../utils/paged.js'
import { digest, enabled, maxImportRecords, permittedUrl, requireAdminContext } from './policy.js'
import { CatalogueMetadata } from './models.js'
import { finishImport, importKey, runImport } from './jobs.js'

const { Schema } = mongoose
const Mixed = Schema.Types.Mixed
const Doc = schema => new Schema(schema, { versionKey: false })
const perfume = Doc({ _id: String, datasetVersion: String, version: String, row: Mixed, attribution: String, importedAt: Date })
perfume.index({ datasetVersion: 1, 'row.house': 1, 'row.name': 1, _id: 1 })
perfume.index({ datasetVersion: 1, 'row.id': 1 }, { unique: true })
const note = Doc({ _id: String, datasetVersion: String, version: String, row: Mixed, attribution: String, importedAt: Date })
note.index({ datasetVersion: 1, 'row.family': 1, 'row.name': 1, _id: 1 })
note.index({ datasetVersion: 1, 'row.id': 1 }, { unique: true })
export const PerfumeModel = mongoose.model('PerfumeCatalogue', perfume, 'perfumes')
export const NoteModel = mongoose.model('FragranceNoteCatalogue', note, 'fragranceNotes')
export const Note = z.strictObject({ id: Slug, name: Name, family: Name.nullable(), source: Source })

const sha = z.string().regex(/^[a-f0-9]{64}$/)
const url = z.string().max(1000)
const perfumeInput = Perfume.omit({ source: true }).extend({ url })
const noteInput = Note.omit({ source: true }).extend({ url })
const count = z.int().nonnegative()
const reconciliation = z.strictObject({
  rawPerfumes: count, rawMaterials: count, eligiblePerfumes: count, eligibleNotes: count, missingPyramid: count,
  rejected: z.partialRecord(z.enum(['duplicateId', 'missingIdentityOrSource', 'unmappedNote']), count),
})
const dataset = z.strictObject({
  version: Name, datasetSha256: sha, collectedAt: IsoDate, license: z.literal('CC BY 4.0'),
  perfumes: z.array(perfumeInput), notes: z.array(noteInput), reconciliation: reconciliation.optional(),
})
const SOURCE_URL = 'https://github.com/Scento-com/perfume-dataset'
const ATTRIBUTION = 'Scento — https://www.scento.com/perfume-database'
const hosts = ['scento.com', 'www.scento.com', 'github.com']

export async function importFragranceDataset(input, ctx, { env = process.env, dryRun = false, fileHash } = {}) {
  requireAdminContext(ctx)
  const data = dataset.parse(input)
  if (data.datasetSha256 !== env.SCENTO_DATASET_SHA256 || data.version !== env.SCENTO_DATASET_VERSION ||
      (!dryRun && !enabled(env, 'FRAGRANCE_IMPORT_ENABLED'))) {
    throw new ApiError(503, 'FRAGRANCE_IMPORT_DISABLED', 'Confirm the licensed source release, hash and import authorization.')
  }
  if (!data.perfumes.length || !data.notes.length || data.perfumes.length + data.notes.length > maxImportRecords(env) ||
      Date.parse(data.collectedAt) > Date.now() + 60000) {
    throw new ApiError(422, 'FRAGRANCE_DATASET_LIMIT', 'Review the dataset size and collection date.')
  }
  const source = (id, originalUrl) => {
    const address = permittedUrl(originalUrl, hosts)
    if (!address) throw new ApiError(422, 'FRAGRANCE_SOURCE_URL', 'A fragrance source URL is not approved.')
    return { provider: 'Scento', externalId: id, url: address, fetchedAt: data.collectedAt,
      mode: 'snapshot', rights: 'allowed', license: data.license }
  }
  const notes = data.notes.map(({ url: ref, ...row }) => Note.parse({ ...row, source: source(row.id, ref) }))
  const noteIds = new Set(notes.map(row => row.id))
  const perfumes = data.perfumes.map(({ url: ref, ...row }) => Perfume.parse({ ...row, source: source(row.externalId, ref) }))
  if (noteIds.size !== notes.length || new Set(perfumes.map(row => row.id)).size !== perfumes.length ||
      new Set(perfumes.map(row => row.externalId)).size !== perfumes.length ||
      perfumes.some(row => [row.top, row.heart, row.base].some(layer =>
        layer && (new Set(layer).size !== layer.length || layer.some(id => !noteIds.has(id)))))) {
    throw new ApiError(422, 'FRAGRANCE_REFERENCES', 'Duplicate catalogue IDs or unpublished note references were found.')
  }
  const records = data.reconciliation
  if (records && (records.eligiblePerfumes !== perfumes.length || records.eligibleNotes !== notes.length ||
      records.rawMaterials !== notes.length || records.rawPerfumes !== perfumes.length +
      Object.values(records.rejected).reduce((total, value) => total + value, 0) ||
      records.missingPyramid !== perfumes.filter(row => row.top === null && row.heart === null && row.base === null).length)) {
    throw new ApiError(422, 'FRAGRANCE_RECONCILIATION', 'The licensed source inventory does not reconcile with the import.')
  }

  const normalizedHash = digest(JSON.stringify(data))
  const hash = fileHash ?? normalizedHash
  const summary = { perfumes: perfumes.length, notes: notes.length, datasetSha256: data.datasetSha256,
    fileHash: hash, attribution: ATTRIBUTION, source: SOURCE_URL, ...(records && { reconciliation: records }) }
  if (dryRun) return { ...summary, dryRun: true }
  const job = { catalogue: 'fragrance', provider: 'scento', version: data.version, fileHash: hash,
    id: importKey('fragrance', 'scento', data.version, normalizedHash) }
  return runImport(job, ctx, claimed => finishImport(claimed, summary,
    { url: SOURCE_URL, license: data.license, attribution: ATTRIBUTION, datasetSha256: data.datasetSha256,
      fetchedAt: data.collectedAt, catalogueKey: normalizedHash, ...(records && { reconciliation: records }) },
    async session => {
      await writeDataset(NoteModel, notes, normalizedHash, data.version, session)
      await writeDataset(PerfumeModel, perfumes, normalizedHash, data.version, session)
      return { perfumes: perfumes.length, notes: notes.length }
    }))
}

async function writeDataset(Model, rows, catalogueKey, version, session) {
  const importedAt = new Date()
  for (let offset = 0; offset < rows.length; offset += 100) {
    await Model.bulkWrite(rows.slice(offset, offset + 100).map(row => ({
      updateOne: { filter: { _id: catalogueKey + ':' + row.id }, upsert: true, update: {
        $set: { datasetVersion: catalogueKey, version, row, attribution: ATTRIBUTION, importedAt },
      } },
    })), { session })
  }
}

async function fragranceVersion() {
  return CatalogueMetadata.findOne({ _id: 'fragrance:scento', status: 'active' }).select('version source.catalogueKey').lean()
}
const querySchema = PageQuery.extend({ q: Name.optional(), family: Name.optional() })

async function readCatalogue(Model, input, isNote) {
  const query = querySchema.parse(input)
  const active = await fragranceVersion()
  const filter = { datasetVersion: active?.source.catalogueKey ?? '__inactive' }
  if (query.q) {
    const search = literalSearch(query.q)
    filter.$or = [{ 'row.name': search }, ...(isNote ? [] : [{ 'row.house': search }])]
  }
  if (isNote && query.family) filter['row.family'] = query.family
  const { items, meta } = await findPage(Model, filter, query, { 'row.name': 1, _id: 1 })
  return { data: items.map(({ row }) => row), meta: { ...meta, dataVersion: active?.version ?? null, attribution: ATTRIBUTION } }
}

export const readPerfumes = (query = {}, _ctx) => readCatalogue(PerfumeModel, query, false)
export const readNotes = (query = {}, _ctx) => readCatalogue(NoteModel, query, true)

export async function* readPermittedCatalogue(kind, _ctx) {
  const Model = { perfumes: PerfumeModel, notes: NoteModel }[kind]
  if (kind !== 'perfumes' && kind !== 'notes') throw new ApiError(422, 'FRAGRANCE_KIND', 'Choose perfumes or notes.')
  const active = await fragranceVersion()
  if (!active) return
  const rows = Model.find({ datasetVersion: active.source.catalogueKey }).sort({ _id: 1 }).select('row').lean()
    .cursor({ batchSize: 250 })
  for await (const { row } of rows) yield row
}

export async function readPerfume(id) {
  const active = await fragranceVersion()
  const row = active && await PerfumeModel.findOne({ datasetVersion: active.source.catalogueKey, 'row.id': Name.parse(id) })
    .select('row').lean()
  if (!row) throw notFound()
  return row.row
}
