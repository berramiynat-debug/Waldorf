import { readFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import mongoose from 'mongoose'
import { Composition } from '@waldorf/contracts'
import { connectDb } from '../../server/src/config/db.js'
import { ProductModel } from '../../server/src/modules/discovery/models/product.js'
import { getLibrary, libraryAliases } from '../../server/src/modules/discovery/services/library.js'
import { matchMaterial } from '../../server/src/modules/discovery/services/match.js'
import { NoteModel, PerfumeModel } from '../../server/src/services/data/fragrance.js'
import { catalogueQueryPlan } from '../../server/src/services/data/release.js'
import {
  catalogueReleaseReport, importCatalog, importFragranceDataset, initializeGateway, readLibrary,
  readNotes, readPerfume, readPerfumes, readProducts,
} from '../../server/src/services/data/index.js'
import { digest } from '../../server/src/services/data/policy.js'
import { measureProviderRequests } from '../../server/src/services/data/http.js'
import { ApiError } from '../../server/src/utils/http.js'

const database = 'waldorf'
const atlasHost = 'waldorf-cluster.ipflhif.mongodb.net'
const zenodo = 'https://zenodo.org/records/20006389'
const source = 'Zenodo'
const version = '10.5281/zenodo.20006389-v1.0.0'
const sourceRights = 'CC BY 4.0 (Li & Walther, doi:10.5281/zenodo.20006389)'
const scentoVersion = '086769ecf1add770ea6646bd4d88d39f0e7cddeb'
const scentoFileHash = '0428e06bb2797bc29ec0da0170d4532f036537722d1bb1867c348e6317662a3f'
const collection = 'garment_variants_normalized_v1'
const fashionEnv = {
  CATALOG_LICENSED_PROVIDER: source,
  CATALOG_RIGHTS_REFERENCE: sourceRights,
  CATALOG_ATTRIBUTION: 'Kai Li and Grit Walther (2026), ' + zenodo + ', CC BY 4.0. Historical main fabrics normalized and grouped by retailer style and market.',
  CATALOG_STORAGE: 'persistent',
  CATALOG_PRODUCT_HOSTS: 'www2.hm.com,www.uniqlo.com',
  CATALOG_IMPORT_ENABLED: 'true',
}
const { values, positionals } = parseArgs({
  allowPositionals: true, options: {
    file: { type: 'string' }, apply: { type: 'boolean' },
    'start-batch': { type: 'string' }, 'end-batch': { type: 'string' },
  },
})

async function atlasOperator() {
  const auth = (await mongoose.connection.db.admin().command({ connectionStatus: 1 })).authInfo
  if (auth.authenticatedUsers.length !== 1 ||
      !auth.authenticatedUserRoles.some(role => role.db === 'admin' && role.role === 'atlasAdmin')) {
    throw new Error('This local operator needs an authenticated Atlas administrator.')
  }
  const [{ db, user }] = auth.authenticatedUsers
  return { userId: `atlas:${db}/${user}`, role: 'admin', requestId: 'atlas-catalogue-loader' }
}

async function loadFragrance(ctx) {
  if (!values.file) throw new Error('Supply the pinned prepared Scento JSON with --file.')
  const bytes = await readFile(values.file)
  const fileHash = digest(bytes)
  if (fileHash !== scentoFileHash) throw new Error('The prepared Scento file fingerprint does not match.')
  const dataset = JSON.parse(bytes.toString('utf8'))
  const env = {
    SCENTO_DATASET_VERSION: scentoVersion,
    SCENTO_DATASET_SHA256: '695d9e7b5a61bb482ab84e04ae82806ca684bd26fab95b2c8e2931b6d561dfe2',
    FRAGRANCE_IMPORT_ENABLED: 'true',
    MAX_IMPORT_RECORDS: '2000',
  }
  const preview = await importFragranceDataset(dataset, ctx, { env, dryRun: true, fileHash })
  if (!values.apply) return preview
  await initializeGateway()
  const receipt = await importFragranceDataset(dataset, ctx, { env, fileHash })
  const [perfumes, notes, library, newest] = await Promise.all([
    readPerfumes({ limit: 1 }), readNotes({ limit: 1 }), readLibrary(), catalogueReleaseReport(ctx),
  ])
  const perfume = await readPerfume(perfumes.data[0]?.id)
  const filter = { datasetVersion: (await mongoose.connection.db.collection('catalogueMetadata')
    .findOne({ _id: 'fragrance:scento' })).source.catalogueKey }
  const [actualPerfumes, actualNotes] = await Promise.all([
    PerfumeModel.find(filter).select('row').lean(), NoteModel.find(filter).select('row.id').lean(),
  ])
  const noteIds = new Set(actualNotes.map(row => row.row.id))
  const danglingReferences = actualPerfumes.flatMap(({ row }) => ['top', 'heart', 'base']
    .flatMap(layer => (row[layer] ?? []).filter(id => !noteIds.has(id)))).length
  if (!newest.fragrance.reconciled || danglingReferences || perfumes.meta.total !== 1479 || notes.meta.total !== 420) {
    throw new Error('Active Scento data did not reconcile with the licensed release.')
  }
  return {
    ...receipt, actualPerfumes: perfumes.meta.total, actualNotes: notes.meta.total, danglingReferences,
    testedPerfumeId: perfume.id, libraryFibers: library.fibers.length, librarySamples: library.samples.length,
  }
}

function mainFabric(observation, resolveFiber) {
  const main = observation.components.filter(component => component.class === 'surface_component' &&
    ['main', 'shell', 'body', 'outer_layer'].includes(component.name))
  if (main.length !== 1) return null
  const fibers = main[0].materials.map(item => ({ fiberId: resolveFiber(item.fiber), pct: item.percent }))
  const parsed = Composition.safeParse(fibers)
  return parsed.success ? parsed.data.sort((a, b) => a.fiberId.localeCompare(b.fiberId, 'en')) : null
}

async function* marketStyles(rows) {
  let currentKey
  let variants = []
  for await (const row of rows) {
    const key = JSON.stringify([row.market, row.brand, row.parentProductId])
    if (currentKey !== key && variants.length) {
      yield variants
      variants = []
    }
    currentKey = key
    variants.push(row)
  }
  if (variants.length) yield variants
}

function productFromVariants(variants, resolveFiber) {
  const { market, brand, parentProductId } = variants[0]
  const observations = variants.flatMap(row => row.observations)
  const shells = observations.map(row => mainFabric(row, resolveFiber))
  if (shells.some(shell => !shell)) return { excluded: 'missingOrUnverifiedMainFabric' }
  if (new Set(shells.map(shell => JSON.stringify(shell))).size !== 1) return { excluded: 'variantCompositionConflict' }
  if (new Set(observations.map(row => row.category)).size !== 1) return { excluded: 'variantCategoryConflict' }
  if (observations[0].category === 'set') return { excluded: 'garmentSet' }

  const order = row => `${row.observedAt}\n${row.url}\n${row.name}`
  const selected = observations.reduce((a, b) => order(a) >= order(b) ? a : b)
  if (!selected.name || !selected.category || !selected.url) return { excluded: 'missingMetadata' }
  return {
    product: {
      brand: brand === 'hm' ? 'h&m' : brand, market, externalId: parentProductId,
      canonicalId: parentProductId, catalogKind: 'fashion',
      identityEvidence: `${zenodo} • published parent_product_id ${parentProductId}; original URLs in source archive`,
      shellVerified: true,
      shellEvidence: `${zenodo} • source main components and complete composition agree across ${observations.length} observations`,
      url: selected.url, name: selected.name, category: selected.category,
      collectedAt: new Date(selected.observedAt).toISOString(),
      garmentParts: [{ part: 'shell', composition: shells[0] }],
    },
  }
}

async function loadFashion(ctx) {
  const startBatch = Number(values['start-batch'] ?? 1)
  const endBatch = Number(values['end-batch'] ?? Number.MAX_SAFE_INTEGER)
  if (!Number.isSafeInteger(startBatch) || !Number.isSafeInteger(endBatch) || startBatch < 1 || endBatch < startBatch) {
    throw new Error('Choose a positive inclusive batch range.')
  }
  const db = mongoose.connection.db
  const variants = db.collection(collection)
  const [archiveCount, normalizedCount] = await Promise.all([
    db.collection('garment_variants_zenodo_v1').countDocuments({}), variants.countDocuments({}),
  ])
  if (archiveCount !== 47522 || normalizedCount !== 47410) throw new Error('Verified Zenodo archive and variants are required.')
  const stats = await db.command({ dbStats: 1 })
  if (stats.dataSize + stats.indexSize + 120_000_000 > 450_000_000) {
    throw new Error('Projected fashion storage exceeds the Free cluster budget.')
  }
  const resolveFiber = libraryAliases(await getLibrary())
  const cursor = variants.find({ sourceDoi: '10.5281/zenodo.20006389' })
    .sort({ market: 1, brand: 1, parentProductId: 1 }).batchSize(250)
  const report = { archiveCount, normalizedCount, receivedStyles: 0, eligibleMarketStyles: 0, excluded: {},
    excludedByGateway: 0, staged: 0, batches: 0, skippedBatches: 0, appliedBatches: 0, reusedBatches: 0 }
  let records = []

  async function flush() {
    report.batches += 1
    if (report.batches < startBatch || report.batches > endBatch) {
      report.skippedBatches += 1
      records = []
      return
    }
    const input = { source, version, records }
    const preview = await importCatalog({ ...input, dryRun: true }, ctx, { env: fashionEnv })
    report.excludedByGateway += preview.invalid + preview.inFileDuplicates + preview.missingShell
    if (preview.valid !== records.length || preview.releaseCandidates !== records.length) {
      throw new Error('The shared product gateway rejected a reviewed source batch.')
    }
    if (values.apply) {
      const stage = await importCatalog({ ...input, stage: true }, ctx, { env: fashionEnv })
      report.staged += 1
      const applied = await importCatalog({ ...input, approval: stage.jobId }, ctx, { env: fashionEnv })
      if (applied.reused) report.reusedBatches += 1
      else report.appliedBatches += 1
      if (report.batches % 5 === 0) console.error(`Zenodo gateway: batch ${report.batches} completed`)
    }
    records = []
  }

  for await (const style of marketStyles(cursor)) {
    report.receivedStyles += 1
    const { excluded, product } = productFromVariants(style, resolveFiber)
    if (excluded) report.excluded[excluded] = (report.excluded[excluded] ?? 0) + 1
    else {
      records.push(product)
      report.eligibleMarketStyles += 1
      if (records.length === 250) await flush()
    }
  }
  if (records.length) await flush()
  if (values.apply) {
    report.actualZenodoProducts = await ProductModel.countDocuments({ provider: source, dataVersion: version })
    if (!report.skippedBatches && report.actualZenodoProducts !== report.eligibleMarketStyles) {
      throw new Error('Zenodo gateway style counts did not reconcile.')
    }
  }
  return report
}

async function verify(ctx) {
  const result = await measureProviderRequests(async () => {
    const release = await catalogueReleaseReport(ctx)
    const matching = {}
    for (const market of ['AU', 'GB']) {
      const started = performance.now()
      const page = await readProducts({ market, limit: 1 })
      const shell = page.data[0]?.garmentParts.find(part => part.part === 'shell')?.composition
      const milliseconds = Math.round(performance.now() - started)
      const sample = shell && await matchMaterial({ market, page: 1, limit: 3, spec: {
        composition: shell, structure: 'other',
        pattern: { kind: 'solid', colors: ['#808080'], scale: 1, angleDeg: 0, repeat: 1 },
        weave: { rows: 1, cols: 1, cells: [0], warpColor: '#808080', weftColor: '#808080' },
        modelId: 'dress', targetGsm: null, use: null, sources: [],
      }, weights: { composition: 1, structure: 0, pattern: 0, color: 0, use: 0 } }, ctx)
      matching[market] = { total: page.meta.total, returned: page.data.length, milliseconds,
        candidates: sample?.totalCandidates ?? 0, matched: sample?.matches.length ?? 0, query: await catalogueQueryPlan(market) }
    }
    return { release, matching }
  })
  return { ...result.data, providerRequests: result.providerRequests }
}

try {
  const [operation] = positionals
  const uri = process.env.MONGODB_URI
  const address = uri && URL.canParse(uri) && new URL(uri)
  if (!address || address.protocol !== 'mongodb+srv:' || address.hostname !== atlasHost ||
      positionals.length !== 1 || !['fragrance', 'fashion', 'verify'].includes(operation)) {
    throw new Error('Supply the verified Waldorf Atlas URI and choose fragrance, fashion, or verify.')
  }
  await connectDb(uri, { dbName: database, autoCreate: false, autoIndex: false })
  const ctx = await atlasOperator()
  const result = await { fragrance: loadFragrance, fashion: loadFashion, verify }[operation](ctx)
  console.log(JSON.stringify(result, null, 2))
} catch (error) {
  // Print no driver messages, request documents, or connection strings.
  console.error(error instanceof ApiError ? error.code : error.name, Number.isInteger(error.code) ? error.code : '')
  process.exitCode = 1
} finally {
  await mongoose.disconnect()
}
