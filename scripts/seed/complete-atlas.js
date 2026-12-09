import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import mongoose from 'mongoose'
import { connectDb } from '../../server/src/config/db.js'
import { SessionModel, UserModel } from '../../server/src/modules/platform/models/auth.js'
import { archiveModels } from '../../server/src/modules/platform/models/archive.js'
import { getProduct, importCatalog, readProducts, readLibrary, readFragranceReference, readTechnicalSamples,
  initializeGateway } from '../../server/src/services/data/index.js'
import { CatalogueMetadata } from '../../server/src/services/data/models.js'
import { NoteModel, PerfumeModel } from '../../server/src/services/data/fragrance.js'
import { buildNoteGraph, FragranceReference, FRAGRANCE_REFERENCE_METHOD } from '../../server/src/services/data/reference.js'
import { digest } from '../../server/src/services/data/policy.js'
import { catalogProbe } from './verify-atlas-reads.js'
import { createWeatherService } from '../../server/src/services/data/weather.js'

const manifest = JSON.parse(await readFile(new URL('../../docs/database/SOURCE_MANIFEST.json', import.meta.url), 'utf8'))
const { values } = parseArgs({ options: {
  'scento-reference': { type: 'string' }, 'abo-product': { type: 'string' },
  apply: { type: 'boolean' }, weather: { type: 'boolean' },
} })
const domainModels = [UserModel, SessionModel, ...archiveModels]

async function fragrance(active) {
  const source = active.source
  const reference = manifest.sources.scento
  assert.equal(active.version, reference.version)
  assert.equal(source.datasetSha256, reference.sha256)
  assert.equal(source.license, reference.license)
  assert(values['scento-reference'], 'A publisher-pinned Scento reference file is required.')
  const bytes = await readFile(values['scento-reference'])
  const referenceSha256 = digest(bytes)
  assert.equal(referenceSha256, reference.referenceSha256, 'Scento reference fingerprint changed.')
  const { houses, profiles, aliases } = JSON.parse(bytes)
  const filter = { datasetVersion: source.catalogueKey }
  const [perfumes, notes] = await Promise.all([
    PerfumeModel.find(filter).select('row').lean(),
    NoteModel.find(filter).select('row.id').lean(),
  ])
  const noteIds = new Set(notes.map(row => row.row.id))
  const perfumeIds = new Set(perfumes.map(row => row.row.id))
  const houseIds = new Set(houses.map(row => row.id))
  assert.equal(houseIds.size, 160)
  assert.equal(houses.length, houseIds.size)
  assert.equal(perfumeIds.size, 1479)
  assert.equal(noteIds.size, 420)
  assert.equal(new Set(profiles.map(row => row.id)).size, perfumeIds.size)
  assert.equal(new Set(aliases.map(row => row.id)).size, noteIds.size)
  assert(profiles.every(row => perfumeIds.has(row.id) && houseIds.has(row.house_id)))
  assert(aliases.every(row => noteIds.has(row.id)))
  const rows = perfumes.map(row => row.row)
  const graph = buildNoteGraph(rows, noteIds)
  assert.deepEqual(graph, buildNoteGraph([...rows].reverse(), noteIds))
  return {
    version: active.version, sourceSha256: source.datasetSha256, referenceSha256,
    method: FRAGRANCE_REFERENCE_METHOD,
    houses: houses.map(({ id, name, country, founded, type, portrait, url }) => ({
      id, name, country: country || null, founded: founded ? Number(founded) : null, type: type || null,
      portrait: portrait || null, url,
    })),
    profiles: profiles.map(row => ({ id: row.id, houseId: row.house_id, year: row.year ?? null,
      family: row.family || null, secondaryFamily: row.secondary_family || null })),
    aliases, graph,
  }
}

async function weatherSmoke() {
  const env = { EXTERNAL_REQUESTS_ENABLED: 'true', WEATHER_NONCOMMERCIAL_ENABLED: 'true',
    WEATHER_DAILY_REQUESTS: '2', WEATHER_TIMEOUT_MS: '7000' }
  const statuses = []
  const service = createWeatherService({ env, fetcher: async (...args) => {
    const response = await fetch(...args)
    statuses.push(response.status)
    return response
  } })
  const timezone = 'Europe/Istanbul'
  const date = new Intl.DateTimeFormat('sv', { timeZone: timezone, dateStyle: 'short' }).format(new Date())
  const query = { coordinates: { latitude: 39.9334, longitude: 32.8597 }, timezone, date }
  const first = await service.getWeather(query)
  const second = await service.getWeather(query)
  assert(second.meta.cacheHit && first.source.fetchedAt === second.source.fetchedAt)
  assert(first.meta.cacheHit ? statuses.length === 0 : statuses.length === 1 && statuses[0] === 200)
  return { date, statuses, first: first.meta, second: second.meta, source: first.source }
}

async function publishAbo(ctx) {
  const source = manifest.sources.abo
  const bytes = await readFile(values['abo-product'])
  const fileHash = digest(bytes)
  assert.equal(fileHash, source.preparedSha256, 'Reviewed ABO file fingerprint changed.')
  const input = JSON.parse(bytes)
  assert.equal(input.version, source.version)
  const env = {
    CATALOG_LICENSED_PROVIDER: input.source, CATALOG_STORAGE: 'persistent',
    CATALOG_IMPORT_ENABLED: 'true', CATALOG_PRODUCT_HOSTS: 'www.amazon.co.uk',
    CATALOG_RIGHTS_REFERENCE: 'CC BY 4.0 (Amazon Berkeley Objects)',
    CATALOG_ATTRIBUTION: source.attribution,
  }
  const preview = await importCatalog({ ...input, dryRun: true }, ctx, { env, fileHash })
  assert.equal(preview.releaseCandidates, 1)
  assert.equal(preview.invalid, 0)
  if (!values.apply) return preview
  const stage = await importCatalog({ ...input, stage: true }, ctx, { env, fileHash })
  const publication = await importCatalog({ ...input, approval: stage.jobId }, ctx, { env, fileHash })
  const page = await readProducts({ market: 'GB', brand: 'The Drop', limit: 1 })
  assert.equal(page.meta.total, 1)
  assert.equal(page.data[0].externalId, input.records[0].externalId)
  return { publication, styleId: input.records[0].canonicalId, actual: page.meta.total }
}

try {
  const uri = process.env.MONGODB_URI
  const host = uri && URL.canParse(uri) && new URL(uri)
  assert(host?.protocol === 'mongodb+srv:' && host.hostname === 'waldorf-cluster.ipflhif.mongodb.net')
  assert(!values.weather || values.apply, 'Weather smoke needs an explicit write run.')
  await connectDb(uri, { dbName: 'waldorf', autoCreate: false, autoIndex: false })
  const db = mongoose.connection.db
  const auth = (await db.admin().command({ connectionStatus: 1 })).authInfo
  assert(auth.authenticatedUsers.length === 1 &&
    auth.authenticatedUserRoles.some(row => row.db === 'admin' && row.role === 'atlasAdmin'))
  const [{ db: authDb, user }] = auth.authenticatedUsers
  const ctx = { userId: `atlas:${authDb}/${user}`, role: 'admin', requestId: 'atlas-master' }
  const [active, stats, databases] = await Promise.all([
    CatalogueMetadata.findOne({ _id: 'fragrance:scento', status: 'active' }).lean(),
    db.command({ dbStats: 1 }), db.admin().listDatabases(),
  ])
  assert(databases.databases.every(row => ['waldorf', 'admin', 'local', 'config'].includes(row.name)),
    'Unexpected database needs a cluster-wide storage review.')
  assert(stats.dataSize + stats.indexSize + 10_000_000 <= 350_000_000, 'Free cluster reserve would be exceeded.')
  assert(active, 'An active Scento release is required.')
  const reference = await fragrance(active)
  const result = { mode: values.apply ? 'apply' : 'dry-run', before: {
    documents: stats.objects, collections: stats.collections, logicalBytes: stats.dataSize + stats.indexSize,
  }, reference: { houses: reference.houses.length, profiles: reference.profiles.length, aliases: reference.aliases.length,
    nodes: reference.graph.nodes.length, edges: reference.graph.edges.length, graphSha256: digest(JSON.stringify(reference.graph)) } }
  if (!values.apply && values['abo-product']) result.abo = await publishAbo(ctx)
  if (values.apply) {
    await initializeGateway()
    if (values['abo-product']) result.abo = await publishAbo(ctx)
    for (const model of domainModels) {
      await model.createCollection()
      await model.createIndexes()
    }
    const fingerprint = digest(JSON.stringify(manifest))
    const document = { ...manifest, _id: fingerprint }
    const manifests = db.collection('sourceManifests')
    result.manifestInserted = (await manifests.updateOne({ _id: fingerprint },
      { $setOnInsert: document }, { upsert: true })).upsertedCount
    result.referenceInserted = (await FragranceReference.updateOne({
      _id: active.source.catalogueKey, referenceSha256: reference.referenceSha256, method: reference.method,
    }, { $setOnInsert: reference }, { upsert: true })).upsertedCount
    const [stored, textiles, library] = await Promise.all([
      readFragranceReference(), readTechnicalSamples({ construction: 'rib', fiberId: 'cotton' }), readLibrary(),
    ])
    assert.deepEqual(stored, reference)
    assert(textiles.data.length && textiles.data.every(row => row.construction === 'rib' && row.fiberIds.includes('cotton')))
    result.textiles = { filteredTotal: textiles.meta.total, fibers: library.fibers.length, curatedSamples: library.samples.length }
    result.catalogue = await catalogProbe(ctx, { readProducts, getProduct, market: 'GB' })
    if (values.weather) result.weather = await weatherSmoke()
    const after = await db.command({ dbStats: 1 })
    result.after = { documents: after.objects, collections: after.collections, dataSize: after.dataSize,
      storageSize: after.storageSize, indexSize: after.indexSize, freeBytes: 500_000_000 - after.dataSize - after.indexSize }
    result.domainIndexes = Object.fromEntries(await Promise.all(domainModels.map(async model => [
      model.collection.name, (await model.collection.indexes()).map(index => index.name),
    ])))
  }
  console.log(JSON.stringify(result, null, 2))
} catch (error) {
  console.error(error instanceof assert.AssertionError ? 'Atlas validation assertion failed.' : error.code ?? error.name)
  process.exitCode = 1
} finally {
  await mongoose.disconnect()
}
