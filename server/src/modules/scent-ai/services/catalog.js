import mongoose from 'mongoose'
import { Name, PageQuery, Slug } from '@waldorf/contracts'
import { notFound } from '../../../utils/http.js'
import { literalSearch } from '../../../utils/paged.js'

export const ATTRIBUTION = 'Scento — https://www.scento.com/perfume-database'
export const ACTIVE_CATALOGUE_ID = 'fragrance:scento'

const METADATA = 'catalogueMetadata'
const PERFUMES = 'perfumes'
const NOTES = 'fragranceNotes'

export const noteQuerySchema = PageQuery.extend({
  q: Name.optional(),
  family: Name.optional(),
})

export const perfumeQuerySchema = PageQuery.extend({
  q: Name.optional(),
  house: Name.optional(),
  noteId: Slug.optional(),
})

let fragranceModulePromise

// Berra's data gateway owns the canonical fragrance reader once it lands on
// the integration branch. Keep a graceful fallback for branches where the
// shared module is not available yet.
function fragranceModule() {
  if (!fragranceModulePromise) {
    fragranceModulePromise = import('../../../services/data/fragrance.js').catch(() => null)
  }
  return fragranceModulePromise
}

async function moduleFunction(name) {
  const module = await fragranceModule()
  return module && typeof module[name] === 'function' ? module[name] : null
}

function catalogueDb() {
  const db = mongoose.connection.db
  if (!db) throw new Error('MongoDB connection is not ready.')
  return db
}

function collection(name) {
  return catalogueDb().collection(name)
}

export async function getActiveMetadata() {
  return collection(METADATA).findOne(
    { _id: ACTIVE_CATALOGUE_ID, status: 'active' },
    { projection: { version: 1, source: 1, status: 1 } },
  )
}

export function catalogueKey(active) {
  return active?.source?.catalogueKey ?? null
}

export function activeDatasetVersion(active) {
  return catalogueKey(active) ?? active?.version ?? null
}

const cache = { key: null, perfumes: null, notes: null }

export function clearCatalogCache() {
  cache.key = null
  cache.perfumes = null
  cache.notes = null
}

function syncCache(active) {
  const key = active && catalogueKey(active)
    ? `${catalogueKey(active)}:${active.version ?? ''}`
    : null
  if (cache.key !== key) {
    cache.key = key
    cache.perfumes = null
    cache.notes = null
  }
  return key
}

async function distinctField(field, active) {
  const key = catalogueKey(active)
  if (!key) return []
  const values = await collection(field === 'house' ? PERFUMES : NOTES)
    .distinct(field === 'house' ? 'row.house' : 'row.family', { datasetVersion: key })
  return values
    .filter(value => typeof value === 'string' && value.trim().length > 0)
    .sort((left, right) => (left < right ? -1 : left > right ? 1 : 0))
}

export async function listHouses(_ctx) {
  return distinctField('house', await getActiveMetadata())
}

export async function listFamilies(_ctx) {
  return distinctField('family', await getActiveMetadata())
}

function parseMeta(active, query, total, extra = {}) {
  return {
    page: query.page,
    limit: query.limit,
    total,
    dataVersion: active?.version ?? null,
    attribution: ATTRIBUTION,
    ...extra,
  }
}

async function readCatalogue(collectionName, query, ctx, isNote) {
  const parsed = (isNote ? noteQuerySchema : perfumeQuerySchema).parse(query ?? {})
  const active = await getActiveMetadata()
  const key = catalogueKey(active)

  if (!key) {
    const extra = isNote ? { families: [] } : {}
    return { data: [], meta: parseMeta(active, parsed, 0, extra) }
  }

  const filter = { datasetVersion: key }
  const and = []
  if (parsed.q) {
    const search = literalSearch(parsed.q)
    and.push({
      $or: [
        { 'row.name': search },
        ...(isNote ? [] : [{ 'row.house': search }]),
      ],
    })
  }
  if (isNote && parsed.family) filter['row.family'] = parsed.family
  if (!isNote && parsed.house) filter['row.house'] = parsed.house
  if (!isNote && parsed.noteId) {
    and.push({
      $or: [
        { 'row.top': parsed.noteId },
        { 'row.heart': parsed.noteId },
        { 'row.base': parsed.noteId },
      ],
    })
  }
  if (and.length) filter.$and = and

  const source = collection(collectionName)
  const [docs, total] = await Promise.all([
    source.find(filter, { projection: { _id: 0, row: 1 } })
      .sort({ 'row.name': 1, _id: 1 })
      .skip((parsed.page - 1) * parsed.limit)
      .limit(parsed.limit)
      .toArray(),
    source.countDocuments(filter),
  ])
  const data = docs.map(doc => doc.row)
  const extra = isNote ? { families: await listFamilies(ctx) } : {}
  return { data, meta: parseMeta(active, parsed, total, extra) }
}

export async function readNotes(query = {}, ctx) {
  const reader = await moduleFunction('readNotes')
  if (reader) {
    const parsed = noteQuerySchema.parse(query ?? {})
    const result = await reader(parsed, ctx)
    const families = await listFamilies(ctx)
    return { data: result?.data ?? [], meta: { ...result?.meta, families } }
  }
  return readCatalogue(NOTES, query, ctx, true)
}

export async function readPerfumes(query = {}, ctx) {
  const parsed = perfumeQuerySchema.parse(query ?? {})
  if (parsed.house === undefined && parsed.noteId === undefined) {
    const reader = await moduleFunction('readPerfumes')
    if (reader) return reader(parsed, ctx)
  }
  return readCatalogue(PERFUMES, parsed, ctx, false)
}

export async function readPerfume(id, ctx) {
  const reader = await moduleFunction('readPerfume')
  if (reader) return reader(id, ctx)
  const validated = Name.parse(id)
  const active = await getActiveMetadata()
  const key = catalogueKey(active)
  if (!key) throw notFound()
  const doc = await collection(PERFUMES).findOne(
    { datasetVersion: key, 'row.id': validated },
    { projection: { _id: 0, row: 1 } },
  )
  if (!doc) throw notFound()
  return doc.row
}

async function collectPermitted(kind, ctx) {
  const reader = await moduleFunction('readPermittedCatalogue')
  if (reader) {
    const rows = []
    for await (const row of reader(kind, ctx)) rows.push(row)
    return rows
  }
  const active = await getActiveMetadata()
  const key = catalogueKey(active)
  if (!key) return []
  const docs = await collection(kind === 'perfumes' ? PERFUMES : NOTES)
    .find({ datasetVersion: key }, { projection: { _id: 0, row: 1 } })
    .sort({ _id: 1 })
    .toArray()
  return docs.map(doc => doc.row)
}

async function loadPermitted(kind, ctx) {
  const active = await getActiveMetadata()
  const key = syncCache(active)
  if (!key) return []
  if (cache[kind]) return cache[kind]
  const rows = await collectPermitted(kind, ctx)
  if (cache.key === key) cache[kind] = rows
  return rows
}

export async function loadPermittedPerfumes(ctx) {
  return loadPermitted('perfumes', ctx)
}

export async function loadPermittedNotes(ctx) {
  return loadPermitted('notes', ctx)
}
