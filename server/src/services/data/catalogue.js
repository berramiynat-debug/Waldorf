import { z } from 'zod'
import mongoose from 'mongoose'
import { CatalogImport, Id, IsoDate, Market, Name, PageQuery } from '@waldorf/contracts'
import { ApiError, notFound } from '../../utils/http.js'
import { ProductData, ProductModel, productKey, relatedProductRows, writeProducts } from '../../modules/discovery/models/product.js'
import { allowedProductUrl, normalizeProduct, parseParts } from '../../modules/discovery/services/normalize.js'
import { canonicalBrand, canonicalLookupKey, reviewedIdentity, validCanonicalIds } from '../../modules/discovery/services/identity.js'
import { clearCatalogueFacets } from '../../modules/discovery/services/catalog.js'
import { getLibrary, libraryAliases } from '../../modules/discovery/services/library.js'
import { prepareCatalogProvider } from '../../modules/discovery/services/providers.js'
import { CatalogueMetadata, ImportJob } from './models.js'
import { finishImport, importKey, runImport, stageImport } from './jobs.js'
import { catalogPolicy, digest, enabled, maxImportRecords, permittedUrl, requireAdminContext } from './policy.js'
import { findPage } from '../../utils/paged.js'

const fileInput = z.strictObject({
  source: z.string().trim().min(1).max(120),
  format: z.enum(['normalized', 'apify', 'reef']).default('normalized'),
  market: Market.optional(), brand: Name.optional(), maxRecords: z.int().positive().optional(),
  version: Name, collectedAt: IsoDate.optional(), dryRun: z.boolean().default(false),
  records: z.array(z.unknown()).min(1),
  stage: z.boolean().default(false), approval: z.string().regex(/^[a-f0-9]{64}$/).optional(),
})
const liveInput = CatalogImport.extend({ dryRun: z.boolean().optional(), version: Name.optional() })
const problem = (code, message) => new ApiError(422, code, message)
const label = value => typeof value === 'string' ? value.replace(/[\p{Cc}\p{Cf}<>]/gu, '').trim().slice(0, 120) || null : null
const fileLimit = 3 * 1024 * 1024

function normalizeRow(raw, input, policy, lookup, now) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const provider = input.source
  const brand = canonicalBrand(label(input.brand ?? raw.brand))
  const market = Market.safeParse(input.market ?? raw.market ?? raw.country).data
  const fetchedAt = IsoDate.safeParse(raw.source?.fetchedAt ?? raw.collectedAt ?? input.collectedAt).data
  if (!brand || !market || !fetchedAt || Date.parse(fetchedAt) > now + 60000 ||
      (raw.brand && canonicalBrand(label(raw.brand)) !== brand)) return null
  if (raw.source?.rights && raw.source.rights !== 'allowed') return null
  const expiry = policy.retentionHours ? Date.parse(fetchedAt) + policy.retentionHours * 3600000 : null
  if (expiry !== null && expiry <= now) return null

  const mode = raw.source?.mode === 'manual' || (input.format === 'normalized' && raw.source?.mode === undefined &&
    !['apify', 'reef'].includes(provider)) ? 'manual' : 'snapshot'
  let product
  if (input.format === 'normalized') {
    const url = allowedProductUrl(raw.url, brand, market) ?? permittedUrl(raw.url, policy.productHosts)
    if (!url || (raw.provider && raw.provider !== provider) ||
        (raw.market && Market.safeParse(raw.market).data !== market) ||
        (raw.source?.provider && raw.source.provider !== provider) ||
        (raw.source?.externalId && raw.source.externalId !== raw.externalId) ||
        (raw.source?.license && raw.source.license !== policy.rights) ||
        (raw.source?.url && raw.source.url !== raw.url && raw.source.url !== url)) return null
    product = ProductData.safeParse({
      provider, brand, market, externalId: raw.externalId, name: label(raw.name), category: label(raw.category)?.toLowerCase() ?? null, url,
      garmentParts: parseParts(raw.garmentParts, lookup), pattern: label(raw.pattern)?.toLowerCase() ?? null,
      structure: label(raw.structure)?.toLowerCase() ?? null, colorHex: raw.colorHex ?? null,
      price: raw.price ?? null, currency: raw.currency ?? null, imageUrl: permittedUrl(raw.imageUrl, policy.imageHosts),
      source: { provider, externalId: raw.externalId, url, fetchedAt, mode, rights: 'allowed', license: policy.rights },
    }).data
  } else {
    product = normalizeProduct(raw, { provider, brand, market, rightsReference: policy.rights, fetchedAt, lookup })
    if (product) product.imageUrl = permittedUrl(raw.main_image ?? raw.imageUrl, policy.imageHosts)
  }
  if (!product) return null
  const identity = reviewedIdentity(raw, brand, input.format, policy)
  if (identity === false) return null
  const shell = product.garmentParts.filter(part => part.part === 'shell')
  const intendedUse = label(raw.intendedUse ?? raw.intended_use)
  const care = (Array.isArray(raw.care) ? raw.care : [raw.care]).slice(0, 20)
    .map(value => label(typeof value === 'object' ? value?.description ?? value?.name : value)).filter(Boolean)
  const completeness = {
    shell: shell.length === 1 && shell[0].composition !== null,
    color: product.colorHex !== null, pattern: product.pattern !== null, structure: product.structure !== null,
    price: product.price !== null && product.currency !== null, use: intendedUse !== null,
  }
  const reportedStock = raw.in_stock ?? raw.stock
  return { ...product, ...(identity ?? {}), stock: policy.stockAllowed && typeof reportedStock === 'boolean' ? reportedStock : null,
    intendedUse, colorName: label(raw.colorName ?? raw.color_name), care, completeness,
    status: 'published', attribution: policy.attribution, dataVersion: input.version,
    verifiedAt: new Date(now), expiresAt: expiry === null ? null : new Date(expiry) }
}

async function previewRows(input, policy, maximum, now) {
  if (input.records.length > maximum || input.records.length > (input.maxRecords ?? maximum)) {
    throw problem('IMPORT_LIMIT', 'The file exceeds the configured record limit.')
  }
  if (Buffer.byteLength(JSON.stringify(input.records)) > fileLimit) throw problem('IMPORT_SIZE', 'The import exceeds 3 MiB.')
  const lookup = libraryAliases(await getLibrary())
  const rows = new Map()
  const errors = []
  const providerGroups = new Map()
  let invalid = 0
  for (const [index, raw] of input.records.entries()) {
    const row = normalizeRow(raw, input, policy, lookup, now)
    if (!row) {
      invalid += 1
      if (errors.length < 50) errors.push({ row: index + 1, code: 'PRODUCT_VALIDATION' })
      continue
    }
    const key = productKey(row)
    const group = row.canonicalKey && canonicalLookupKey(row)
    const priorGroup = providerGroups.get(key)
    if (priorGroup && group && priorGroup !== group) {
      invalid += 1
      if (errors.length < 50) errors.push({ row: index + 1, code: 'CANONICAL_ID_CONFLICT' })
      continue
    }
    if (group) providerGroups.set(key, group)
    const releaseKey = group || priorGroup || key
    const prior = rows.get(releaseKey) ?? rows.get(key)
    const newQuality = Number(Boolean(row.shellVerified && row.completeness.shell))
    const oldQuality = Number(Boolean(prior?.shellVerified && prior.completeness.shell))
    if (!prior || (row.canonicalKey && !prior.canonicalKey) || newQuality > oldQuality ||
        (newQuality === oldQuality && Boolean(row.canonicalKey) === Boolean(prior.canonicalKey) &&
          prior.source.fetchedAt < row.source.fetchedAt)) {
      rows.set(releaseKey, row)
    }
    if (key !== releaseKey) rows.delete(key)
  }
  const records = [...rows.values()]
  const inFileDuplicates = input.records.length - invalid - records.length
  const existing = await relatedProductRows(records)
  return { records, summary: {
    received: input.records.length, valid: records.length, invalid, inFileDuplicates,
    existing: records.filter(row => validCanonicalIds(existing, row).length).length,
    duplicates: inFileDuplicates + records.filter(row => validCanonicalIds(existing, row).length).length,
    releaseCandidates: records.filter(row => row.catalogKind === 'fashion' && row.shellVerified && row.completeness.shell).length,
    missingShell: records.filter(row => !row.completeness.shell).length,
    estimatedBytes: Buffer.byteLength(JSON.stringify(records)), errors,
    preview: records.slice(0, 10).map(row => ({
      externalId: row.externalId, brand: row.brand, market: row.market, name: row.name, completeness: row.completeness,
    })),
  } }
}

export async function importCatalog(body, ctx, { env = process.env, signal, fileHash } = {}) {
  requireAdminContext(ctx)
  const manual = Object.hasOwn(body ?? {}, 'records')
  const maximum = maxImportRecords(env)
  const now = Date.now()
  if (manual) {
    const input = fileInput.parse(body)
    const policy = catalogPolicy(input.source, env, { preview: input.dryRun })
    const digestInput = digest(JSON.stringify([input.source, input.format, input.market, input.brand,
      input.version, input.collectedAt, input.records]))
    const job = { catalogue: 'products', provider: input.source, version: input.version, fileHash: fileHash ?? digestInput,
      id: importKey('products', input.source, input.version, digest(JSON.stringify([digestInput, policy.rights,
        policy.storage, policy.retentionHours, policy.productHosts, policy.imageHosts, policy.attribution, policy.stockAllowed]))) }
    const { records, summary } = await previewRows(input, policy, maximum, now)
    if (input.dryRun) return { ...summary, dryRun: true, fileHash: job.fileHash }
    if (!records.length) throw problem('IMPORT_NO_VALID_ROWS', 'The import contains no publishable rows.')
    if (input.stage && input.approval) throw problem('IMPORT_PHASE', 'Choose either staging or publication.')
    if (input.stage) return stageImport(job, ctx, { ...summary, fileHash: job.fileHash })
    if (records.some(row => row.canonicalKey) && input.approval !== job.id) {
      throw problem('IMPORT_REVIEW_REQUIRED', 'Stage the exact file and publish it using its reviewed approval ID.')
    }
    const result = await runImport(job, ctx, claimed => finishImport(claimed, summary,
      { rightsReference: policy.rights, attribution: policy.attribution, storage: policy.storage },
      session => writeProducts(records, session)), { staged: Boolean(input.approval) })
    clearCatalogueFacets()
    return result
  }

  const input = liveInput.parse(body)
  if (input.dryRun) throw problem('UPLOAD_REQUIRED', 'Use a local JSON export for a dry run without contacting a provider.')
  const provider = env.CATALOG_PROVIDER
  const policy = catalogPolicy(provider, env)
  const options = { env, market: input.market, brand: input.brand.toLowerCase(), limit: Math.min(maximum, input.limit), signal, ctx }
  const fetchProducts = prepareCatalogProvider(provider, options)
  const day = new Date(now).toISOString().slice(0, 10)
  const version = input.version ?? day
  const job = { catalogue: 'products', provider, version, id: importKey('products', provider, day, 'paid-refresh'),
    approvedBudget: { maxRecords: options.limit, cap: provider === 'apify' ? env.CATALOG_MAX_TOTAL_CHARGE_USD : env.CATALOG_REEF_MAX_CREDITS } }
  if (await mongoose.connection.db.collection('catalogattempts').findOne({ _id: 'catalog:' + day }, { projection: { _id: 1 } })) {
    throw new ApiError(429, 'CATALOG_QUOTA', 'A legacy provider attempt already exists for this UTC day.')
  }
  const result = await runImport(job, ctx, async claimed => {
    const output = await fetchProducts()
    if (!Array.isArray(output) || !output.length) throw new ApiError(503, 'CATALOG_EMPTY', 'The provider returned no catalog records.')
    const fetchedAt = new Date().toISOString()
    const normalized = await previewRows({
      source: provider, format: provider, records: output.slice(0, options.limit),
      market: options.market, brand: options.brand, version, collectedAt: fetchedAt,
    }, policy, maximum, Date.now())
    if (!normalized.records.length) throw new ApiError(503, 'CATALOG_EMPTY', 'The provider returned no records that met the catalog contract.')
    const summary = { ...normalized.summary, fileHash: digest(JSON.stringify(output)), provider, fetchedAt,
      imported: normalized.records.length, normalized: normalized.records.length }
    return finishImport(claimed, summary, { rightsReference: policy.rights, attribution: policy.attribution, storage: policy.storage },
      session => writeProducts(normalized.records, session))
  }, { retry: false })
  clearCatalogueFacets()
  return result
}

export async function importHistory(input, ctx) {
  requireAdminContext(ctx)
  const options = PageQuery.parse(input)
  const { items, meta } = await findPage(ImportJob, {}, options)
  return { data: items.map(({ _id, lease: _lease, leaseUntil: _leaseUntil, ...item }) => ({ ...item, id: _id })), meta }
}

export async function withdrawProduct(id, ctx) {
  requireAdminContext(ctx)
  if (!(await ProductModel.updateOne({ _id: Id.parse(id) }, { $set: { status: 'withdrawn' } })).matchedCount) throw notFound()
  clearCatalogueFacets()
}

export async function catalogueStatus(ctx, env = process.env) {
  requireAdminContext(ctx)
  const outbound = enabled(env, 'EXTERNAL_REQUESTS_ENABLED')
  const paid = outbound && enabled(env, 'PROVIDER_PAID_ENABLED')
  const catalogImports = enabled(env, 'CATALOG_IMPORT_ENABLED') && Boolean(env.CATALOG_RIGHTS_REFERENCE) &&
    Boolean(env.CATALOG_ATTRIBUTION) && ['persistent', 'cache'].includes(env.CATALOG_STORAGE)
  return {
    catalogues: await CatalogueMetadata.find().sort({ _id: 1 }).limit(100).lean(),
    providers: {
      catalogue: { acceptsFileImports: catalogImports, selection: ['apify', 'reef'].includes(env.CATALOG_PROVIDER) ? env.CATALOG_PROVIDER : null,
        outboundEligible: paid && catalogImports && (env.CATALOG_PROVIDER === 'apify' ? Boolean(env.APIFY_TOKEN) :
          env.CATALOG_PROVIDER === 'reef' && Boolean(env.REEF_API_KEY)) },
      weather: { outboundEligible: outbound && enabled(env, 'WEATHER_NONCOMMERCIAL_ENABLED') },
      ai: { outboundEligible: outbound && enabled(env, 'AI_ENABLED') && !enabled(env, 'PROVIDER_PAID_ENABLED') &&
        Boolean(env.GEMINI_MODEL && env.GEMINI_API_KEY) && env.GEMINI_FREE_TIER_MODEL === env.GEMINI_MODEL },
    },
  }
}
