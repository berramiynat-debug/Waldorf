import { Source } from '@waldorf/contracts'
import { ProductModel, publicCatalog } from '../../modules/discovery/models/product.js'
import { archiveFilter, archiveOrder } from '../../modules/discovery/services/catalog.js'
import { completeShell } from '../../modules/discovery/services/match.js'
import { LibraryModel } from '../../modules/discovery/services/library.js'
import { NoteModel, PerfumeModel } from './fragrance.js'
import { CatalogueMetadata, ImportJob } from './models.js'
import { digest, requireAdminContext } from './policy.js'

const targets = { products: 1000, brands: 3, categories: 6, fibers: 8, libraryFibers: 12, samples: 20 }
const recordDistribution = (map, key) => map.set(key, (map.get(key) ?? 0) + 1)
const distribution = map => Object.fromEntries([...map].sort(([a], [b]) => a.localeCompare(b, 'en')))

export async function catalogueReleaseReport(ctx) {
  requireAdminContext(ctx)
  const [library, metadata, outcomes] = await Promise.all([
    LibraryModel.findById('verified-v1').lean(),
    CatalogueMetadata.find({ status: 'active' }).sort({ _id: 1 }).lean(),
    ImportJob.aggregate([{ $group: { _id: { catalogue: '$catalogue', status: '$status' }, count: { $sum: 1 },
      rejected: { $sum: '$summary.invalid' }, duplicateRows: { $sum: '$summary.inFileDuplicates' },
      previouslySeen: { $sum: '$summary.existing' } } }, { $sort: { '_id.catalogue': 1, '_id.status': 1 } }]),
  ])
  const traced = source => source?.rights === 'allowed' && Boolean(source.url && source.license && source.fetchedAt)
  const libraryFibers = new Set(library?.content.fibers.filter(fiber => fiber.sources.some(traced)).map(row => row.id))
  const sampleSources = new Set(library?.content.samples.filter(row => traced(row.source))
    .map(row => JSON.stringify([row.source.provider, row.source.externalId])))
  const brands = new Map()
  const categories = new Map()
  const fibers = new Map()
  const canonical = new Set()
  const versions = new Set()
  const rows = ProductModel.find(publicCatalog()).select('provider externalId market brand category url garmentParts source status '
    + 'canonicalKey catalogKind dataVersion identityEvidence shellEvidence shellVerified').sort(archiveOrder).lean().cursor({ batchSize: 4000 })
  const products = { visible: 0, incomplete: 0, home: 0, unverified: 0, duplicateCanonical: 0 }
  for await (const row of rows) {
    products.visible += 1
    if (row.catalogKind === 'home' || row.brand === 'zarahome') { products.home += 1; continue }
    const shell = completeShell(row)
    if (!shell || shell.some(fiber => !libraryFibers.has(fiber.fiberId))) { products.incomplete += 1; continue }
    const source = Source.safeParse(row.source).data
    if (row.catalogKind !== 'fashion' || row.status !== 'published' || !row.shellVerified || !row.identityEvidence ||
        !row.shellEvidence || !row.canonicalKey || !row.category || !row.brand || !row.dataVersion ||
        !traced(source) || source.mode === 'live' || source.provider !== row.provider || source.externalId !== row.externalId ||
        source.url !== row.url || !String(row.externalId ?? '').trim()) {
      products.unverified += 1
      continue
    }
    if (canonical.has(row.canonicalKey)) { products.duplicateCanonical += 1; continue }
    canonical.add(row.canonicalKey)
    versions.add(row.dataVersion)
    recordDistribution(brands, row.brand)
    recordDistribution(categories, row.category)
    for (const { fiberId, pct } of shell) if (pct > 0) recordDistribution(fibers, fiberId)
  }

  const fragrance = metadata.find(row => row._id === 'fragrance:scento')
  const fragranceFilter = { datasetVersion: fragrance?.source.catalogueKey ?? '__inactive' }
  const [perfumes, notes] = await Promise.all([
    PerfumeModel.countDocuments(fragranceFilter),
    NoteModel.countDocuments(fragranceFilter),
  ])
  const reconciliation = fragrance?.source.reconciliation ?? null
  const counts = { products: canonical.size, brands: brands.size, categories: categories.size, fibers: fibers.size,
    libraryFibers: libraryFibers.size, samples: sampleSources.size }
  return {
    measuredAt: new Date().toISOString(),
    thresholdsMet: Object.entries(targets).every(([key, min]) => counts[key] >= min), targets, counts,
    products: { ...products, dataVersions: [...versions].sort(),
      canonicalIdsSha256: digest(JSON.stringify([...canonical].sort())),
      brands: distribution(brands), categories: distribution(categories), fibers: distribution(fibers) },
    textiles: { version: library?.version ?? null, attributedFibers: libraryFibers.size, uniqueSampleSources: sampleSources.size },
    fragrance: { version: fragrance?.version ?? null, fileHash: fragrance?.fileHash ?? null,
      sourceHash: fragrance?.source.datasetSha256 ?? null, license: fragrance?.source.license ?? null,
      attribution: fragrance?.source.attribution ?? null, perfumes, notes, imported: fragrance?.counts ?? null,
      reconciliation, reconciled: Boolean(reconciliation && perfumes === reconciliation.eligiblePerfumes &&
        notes === reconciliation.eligibleNotes && !reconciliation.rejected.unmappedNote) },
    sources: metadata.filter(row => row._id.startsWith('products:')).map(row => ({
      provider: row._id.slice('products:'.length), version: row.version, fileHash: row.fileHash, importedAt: row.importedAt,
      rightsReference: row.source.rightsReference, attribution: row.source.attribution, storage: row.source.storage,
    })),
    jobs: outcomes,
  }
}

export async function catalogueQueryPlan(market) {
  const plan = await ProductModel.find(archiveFilter({ market, scope: 'fashion' }))
    .sort(archiveOrder).limit(20).explain('executionStats')
  const { nReturned, executionTimeMillis, totalKeysExamined, totalDocsExamined } = plan.executionStats
  const stages = new Set()
  const indexes = new Set()
  function visit(node) {
    if (!node || typeof node !== 'object') return
    if (node.stage) stages.add(node.stage)
    if (node.indexName) indexes.add(node.indexName)
    for (const value of Object.values(node)) if (typeof value === 'object') visit(value)
  }
  visit(plan.queryPlanner.winningPlan)
  return { nReturned, executionTimeMillis, totalKeysExamined, totalDocsExamined, stages: [...stages], indexes: [...indexes] }
}
