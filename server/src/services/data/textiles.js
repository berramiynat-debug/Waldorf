import { z } from 'zod'
import { Library, Name, Slug } from '@waldorf/contracts'
import { LibraryModel, getLibrary } from '../../modules/discovery/services/library.js'
import { ApiError } from '../../utils/http.js'
import { digest, enabled, maxImportRecords, permittedUrl, requireAdminContext } from './policy.js'
import { finishImport, importKey, runImport } from './jobs.js'

const list = z.array(Slug).max(100)
const textileDataset = z.strictObject({
  version: Name, attribution: z.string().trim().min(1).max(300), library: Library,
  taxonomy: z.strictObject({ weaveStructures: list, knitStructures: list, finishes: list, fabricTypes: list }).optional(),
})

function apparelSource(source, env, now) {
  if (source.rights !== 'allowed' || source.mode === 'live' || Date.parse(source.fetchedAt) > now + 60000) return false
  const wikidata = permittedUrl(source.url, ['www.wikidata.org', 'wikidata.org'])
  const met = permittedUrl(source.url, ['www.metmuseum.org'])
  if (wikidata) return /^\/wiki\/Q[1-9][0-9]*$/.test(new URL(wikidata).pathname) && /^cc0(?: 1\.0)?$/i.test(source.license)
  if (met) return /^\/art\/collection\/search\/[0-9]+$/.test(new URL(met).pathname) && /^cc0(?: 1\.0)?$/i.test(source.license)
  const hosts = env.TEXTILE_SOURCE_HOSTS?.split(',').map(value => value.trim().toLowerCase()) ?? []
  return Boolean(env.TEXTILE_RIGHTS_REFERENCE && source.license === env.TEXTILE_RIGHTS_REFERENCE &&
    permittedUrl(source.url, hosts))
}

const mergeById = (existing = [], added = []) => {
  const lookup = new Map(existing.map(item => [item.id, item]))
  for (const item of added) lookup.set(item.id, item)
  return [...lookup.values()]
}

export async function importTextileDataset(input, ctx, { env = process.env, dryRun = false, fileHash } = {}) {
  requireAdminContext(ctx)
  const data = textileDataset.parse(input)
  if (!dryRun && !enabled(env, 'TEXTILE_IMPORT_ENABLED')) {
    throw new ApiError(503, 'TEXTILE_IMPORT_DISABLED', 'Textile imports are disabled.')
  }
  const sources = data.library.fibers.flatMap(row => row.sources).concat(data.library.samples.map(row => row.source))
  const now = Date.now()
  if (Object.values(data.library).reduce((count, rows) => count + rows.length, 0) > maxImportRecords(env) ||
      !sources.length || sources.some(source => !apparelSource(source, env, now))) {
    throw new ApiError(422, 'TEXTILE_SOURCE_RIGHTS', 'A verified source is missing or the import exceeds the record limit.')
  }
  for (const rows of Object.values(data.library)) {
    if (new Set(rows.map(row => row.id)).size !== rows.length) {
      throw new ApiError(422, 'TEXTILE_DUPLICATE_ID', 'The textile file repeats a canonical ID.')
    }
  }
  const hash = digest(JSON.stringify(data))
  const summary = { fibers: data.library.fibers.length, samples: data.library.samples.length, fileHash: fileHash ?? hash }
  if (dryRun) return { ...summary, dryRun: true }
  const job = { catalogue: 'textiles', provider: 'verified-sources', version: data.version, fileHash: summary.fileHash,
    id: importKey('textiles', 'verified-sources', data.version, hash) }
  return runImport(job, ctx, claimed => finishImport(claimed, summary, { attribution: data.attribution }, async session => {
    const current = await LibraryModel.findById('verified-v1').session(session).lean()
    const content = Library.parse(Object.fromEntries(Object.entries(data.library)
      .map(([key, rows]) => [key, mergeById(current?.content[key], rows)])))
    // Save the source version and previous active content without replacing the legacy record ID.
    if (current) {
      const archive = { content: current.content, version: current.version, taxonomy: current.taxonomy,
        verification: current.verification }
      const prior = 'snapshot:' + digest(JSON.stringify(archive))
      await LibraryModel.updateOne({ _id: prior }, { $setOnInsert: archive }, { upsert: true, session })
    }
    await LibraryModel.updateOne({ _id: 'verified-v1' }, { $set: {
      content, version: data.version, taxonomy: data.taxonomy ?? current?.taxonomy ?? {},
      verification: { attribution: data.attribution, hash: summary.fileHash, importedAt: new Date() },
    } }, { upsert: true, session })
    return { totalFibers: content.fibers.length, totalSamples: content.samples.length }
  }))
}

export const readLibrary = (_query, _ctx) => getLibrary()
