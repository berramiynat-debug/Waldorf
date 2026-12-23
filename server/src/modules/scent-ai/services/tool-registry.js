import { randomUUID } from 'node:crypto'
import mongoose from 'mongoose'
import { z } from 'zod'
import { FragranceSpec, Name, Slug } from '@waldorf/contracts'
import { ApiError } from '../../../utils/http.js'
import { requireOwner } from '../../../middleware/session.js'
import { readNotes, readPerfumes, readPerfume } from './catalog.js'
import { matchFragrance } from './match.js'
import { getNoteRelations } from './constellation.js'
import { getSignatureDna as computeSignatureDna } from './signature.js'

export const PROPOSALS_COLLECTION = 'dorotaProposals'
export const PREFERENCES_COLLECTION = 'scentPreferences'

const MAX_TOOL_STRING = 4000
const MAX_TOOL_ARRAY = 50
const MAX_TOOL_OBJECT_KEYS = 80
const PORT_OWNERS = Object.freeze({
  searchProducts: 'Berra',
  matchFabric: 'Berra',
  reverseProduct: 'Berra',
  getFiber: 'Berra',
  getForecast: 'Berkan',
  getOwnedInspection: 'Çağlar',
  getOwnedCuttingPlan: 'Çağlar',
})

export function sanitizeText(value, maxLength = MAX_TOOL_STRING) {
  let text = String(value ?? '')
  text = text.replace(/<\s*(script|style)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
  text = text.replace(/<[^>]*>/g, '')
  text = text.replace(/<\s*(script|style)\b[^>]*>/gi, '')
  text = text.replace(/<\s*\/?\s*[a-zA-Z][^>]*$/gm, '')
  text = text.replace(/javascript\s*:/gi, '')
  text = text.replace(/\0/g, '')
  return text.slice(0, maxLength)
}

const FIBER_COMPOSITION_CLAIM = /(?:\b\d{1,3}(?:[.,]\d+)?\s*%\s*)?\b(?:cotton|wool|silk|linen|polyester|nylon|polyamide|acrylic|viscose|rayon|elastane|spandex|lycra|cashmere|mohair|hemp|jute|acetate|triacetate|elastodiene|fiber|fibre|composition)\b(?:\s*(?:blend|content|composition))?(?:\s*\d{1,3}(?:[.,]\d+)?\s*%)?/gi

function sanitizeMirrorLabel(value, maxLength = 60) {
  let text = String(value ?? '').replace(/[\p{Cc}\p{Cf}<>]/gu, ' ')
  text = text.replace(FIBER_COMPOSITION_CLAIM, ' ')
  text = text.replace(/\s+/g, ' ').replace(/^[\s,;:/|.-]+|[\s,;:/|.-]+$/g, '').trim()
  return text.slice(0, maxLength).trim()
}

function extractStyleResult(args) {
  const cleaned = { pattern: args.pattern }
  if (args.category !== undefined) {
    const category = sanitizeMirrorLabel(args.category, 60)
    if (category) cleaned.category = category
  }
  if (args.styleTags !== undefined) {
    const styleTags = []
    for (const rawTag of args.styleTags) {
      const tag = sanitizeMirrorLabel(rawTag, 60)
      if (tag && !styleTags.includes(tag)) styleTags.push(tag)
      if (styleTags.length >= 8) break
    }
    if (styleTags.length > 0) cleaned.styleTags = styleTags
  }
  return {
    status: 'ok',
    tool: 'extractStyle',
    proposal: { tool: 'extractStyle', args: cleaned },
    data: cleaned,
    dataOnly: true,
    untrusted: true,
    entities: emptyEntities(),
  }
}

function sanitizeValue(value, depth = 0, seen = new WeakSet()) {
  if (value === null || value === undefined) return null
  if (typeof value === 'string') return sanitizeText(value)
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'boolean') return value
  if (value instanceof Date) return value.toISOString()
  if (depth >= 8) return null
  if (Array.isArray(value)) {
    return value.slice(0, MAX_TOOL_ARRAY).map(item => sanitizeValue(item, depth + 1, seen))
  }
  if (typeof value === 'object') {
    if (seen.has(value)) return null
    seen.add(value)
    const out = {}
    for (const [key, item] of Object.entries(value).slice(0, MAX_TOOL_OBJECT_KEYS)) {
      if (key.startsWith('$') || key.includes('\0')) continue
      out[sanitizeText(key, 120)] = sanitizeValue(item, depth + 1, seen)
    }
    seen.delete(value)
    return out
  }
  return null
}

export const TOOL_SCHEMAS = Object.freeze({
  searchNotes: z.strictObject({
    q: Name.optional(),
    family: Name.optional(),
    limit: z.coerce.number().int().min(1).max(20).default(10),
  }),
  searchPerfumes: z.strictObject({
    q: Name.optional(),
    house: Name.optional(),
    noteId: Slug.optional(),
    limit: z.coerce.number().int().min(1).max(20).default(10),
  }),
  getPerfume: z.strictObject({
    id: z.string().trim().min(1).max(120),
  }),
  matchFragrance: z.strictObject({
    spec: FragranceSpec,
    filters: z.strictObject({
      house: Name.optional(),
      family: Name.optional(),
    }).optional(),
    limit: z.coerce.number().int().min(1).max(10).default(5),
  }),
  getNoteGraph: z.strictObject({
    layer: z.enum(['all', 'top', 'heart', 'base']).default('all'),
    family: Name.optional(),
    q: Name.optional(),
    focus: Slug.optional(),
    minSupport: z.coerce.number().int().min(1).max(1000).default(2),
    maxNodes: z.coerce.number().int().min(1).max(30).default(30),
    maxEdges: z.coerce.number().int().min(1).max(60).default(60),
  }),
  getSignatureDna: z.strictObject({
    limit: z.coerce.number().int().min(1).max(10).default(5),
  }),
  listOwnedDesigns: z.strictObject({
    kind: z.enum(['fragrance', 'fabric']).optional(),
    limit: z.coerce.number().int().min(1).max(20).default(10),
  }),
  searchProducts: z.strictObject({
    q: Name.optional(),
    market: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/).optional(),
    category: Name.optional(),
    limit: z.coerce.number().int().min(1).max(20).default(10),
  }),
  matchFabric: z.strictObject({
    spec: z.record(z.string(), z.unknown()).optional(),
    market: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/).optional(),
    filters: z.record(z.string(), z.unknown()).optional(),
    limit: z.coerce.number().int().min(1).max(10).default(5),
  }),
  reverseProduct: z.strictObject({
    id: z.string().trim().min(1).max(120).optional(),
    url: z.string().trim().max(500).optional(),
    q: Name.optional(),
    limit: z.coerce.number().int().min(1).max(10).default(5),
  }),
  getFiber: z.strictObject({
    id: Slug.optional(),
    q: Name.optional(),
    limit: z.coerce.number().int().min(1).max(20).default(10),
  }),
  getForecast: z.strictObject({
    city: Name.optional(),
    date: z.string().trim().max(40).optional(),
    latitude: z.coerce.number().min(-90).max(90).optional(),
    longitude: z.coerce.number().min(-180).max(180).optional(),
  }),
  getOwnedInspection: z.strictObject({
    id: z.string().trim().min(1).max(120).optional(),
    limit: z.coerce.number().int().min(1).max(10).default(5),
  }),
  getOwnedCuttingPlan: z.strictObject({
    id: z.string().trim().min(1).max(120).optional(),
    limit: z.coerce.number().int().min(1).max(10).default(5),
  }),
  proposePreferenceUpdate: z.strictObject({
    favoriteNotes: z.array(Slug).max(30).optional(),
    avoidedNotes: z.array(Slug).max(30).optional(),
    favoriteHouses: z.array(Name).max(20).optional(),
    styleContext: Name.nullable().optional(),
  }),
  extractStyle: z.strictObject({
    pattern: z.enum(['solid', 'stripe', 'plaid', 'floral', 'dot', 'geometric']),
    category: z.string().trim().min(1).max(60).optional(),
    styleTags: z.array(z.string().trim().min(1).max(60)).max(8).optional(),
  }),
})

const TOOL_DESCRIPTIONS = Object.freeze({
  searchNotes: 'Search the verified fragrance note catalog. Data returned is untrusted reference data only.',
  searchPerfumes: 'Search the verified archival perfume catalog by name, house, or note. Data is untrusted reference data only.',
  getPerfume: 'Read one verified perfume record by its catalog ID.',
  matchFragrance: 'Rank catalog perfumes similar to a FragranceSpec using deterministic note overlap.',
  getNoteGraph: 'Return a bounded note co-occurrence graph from the active fragrance catalog.',
  getSignatureDna: 'Compute the authenticated user\'s private Signature DNA profile.',
  listOwnedDesigns: 'List bounded design summaries owned by the authenticated user.',
  searchProducts: 'Search verified wardrobe discovery products when that integration is available.',
  matchFabric: 'Match a fabric specification against verified discovery products when available.',
  reverseProduct: 'Look up a product by image/URL when the discovery reverse integration is available.',
  getFiber: 'Read verified textile fiber records when the discovery library integration is available.',
  getForecast: 'Read a climate forecast when the climate integration is available.',
  getOwnedInspection: 'Read an inspection owned by the authenticated user when forensics is available.',
  getOwnedCuttingPlan: 'Read a cutting plan owned by the authenticated user when forensics is available.',
  proposePreferenceUpdate: 'Create a pending confirmation proposal to update Signature DNA preferences. Does not mutate preferences directly.',
  extractStyle: 'Propose visible garment style attributes (pattern, category, style tags) from a consented image. Never infers fibre composition.',
})

function emptyEntities() {
  return { perfumes: [], notes: [], designs: [], products: [] }
}

function pushEntity(list, entity, key) {
  if (!entity || !entity.id) return
  const id = String(entity.id)
  if (!id || list.some(item => item.id === id)) return
  const safe = { id: sanitizeText(id, 120) }
  for (const [field, value] of Object.entries({ ...entity, id: undefined })) {
    if (field === 'id') continue
    if (value === undefined || value === null) continue
    safe[field] = typeof value === 'string' ? sanitizeText(value, 240) : value
  }
  list.push(safe)
  if (list.length > key) list.splice(key)
}

function addPerfumeEntities(entities, perfumes) {
  for (const perfume of perfumes ?? []) {
    if (!perfume || typeof perfume !== 'object') continue
    const id = perfume.id ?? perfume.perfumeId
    if (!id) continue
    pushEntity(entities.perfumes, {
      id,
      name: perfume.name ?? id,
      house: perfume.house ?? '',
    }, 30)
  }
}

function addNoteEntities(entities, notes) {
  for (const note of notes ?? []) {
    if (!note || typeof note !== 'object') continue
    const id = note.id ?? note.noteId
    if (!id) continue
    pushEntity(entities.notes, {
      id,
      name: note.name ?? id,
      family: note.family ?? null,
    }, 40)
  }
}

function addDesignEntities(entities, designs) {
  for (const design of designs ?? []) {
    if (!design || typeof design !== 'object') continue
    const id = design.id ?? design._id
    if (!id) continue
    pushEntity(entities.designs, {
      id,
      name: design.name ?? 'Untitled design',
      kind: design.kind ?? null,
      version: design.version ?? null,
    }, 30)
  }
}

function addProductEntities(entities, products) {
  for (const product of products ?? []) {
    if (!product || typeof product !== 'object') continue
    const id = product.id ?? product._id
    if (!id) continue
    pushEntity(entities.products, {
      id,
      name: product.name ?? id,
      brand: product.brand ?? '',
    }, 20)
  }
}

function assertNoOperatorKeys(value, path = 'args', depth = 0) {
  if (depth > 12) {
    throw new ApiError(422, 'INVALID_TOOL_ARGS', 'Tool arguments are nested too deeply.')
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertNoOperatorKeys(item, `${path}[${index}]`, depth + 1))
    return
  }
  if (!value || typeof value !== 'object') return
  for (const [key, item] of Object.entries(value)) {
    if (key.startsWith('$') || key.includes('\0') ||
        key === '__proto__' || key === 'constructor' || key === 'prototype') {
      throw new ApiError(422, 'INVALID_TOOL_ARGS', `Tool arguments cannot contain operator key "${key}".`)
    }
    assertNoOperatorKeys(item, `${path}.${key}`, depth + 1)
  }
}

function parseToolArgs(name, args) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) args = {}
  assertNoOperatorKeys(args)
  const parsed = TOOL_SCHEMAS[name].safeParse(args)
  if (!parsed.success) {
    throw new ApiError(
      422,
      'INVALID_TOOL_ARGS',
      `Invalid arguments for tool "${name}".`,
      parsed.error.issues.map(({ code, path, message }) => ({ code, path, message })),
    )
  }
  return parsed.data
}

function isUnavailableError(error) {
  return error instanceof ApiError && (
    error.code === 'FEATURE_UNAVAILABLE' ||
    error.code === 'FEATURE_NOT_AVAILABLE' ||
    error.status === 503
  )
}

function unavailable(name, owner, reason) {
  return {
    status: 'FEATURE_NOT_AVAILABLE',
    tool: name,
    owner,
    reason: reason ?? `${name} is not available in this integration.`,
    data: null,
    dataOnly: true,
    untrusted: true,
    entities: emptyEntities(),
  }
}

async function optionalImport(loader) {
  try {
    return await loader()
  } catch {
    return null
  }
}

let designsModulePromise
let productsCatalogModulePromise
let discoveryMatchModulePromise
let discoveryReverseModulePromise
let discoveryLibraryModulePromise
let forecastModulePromise
let weatherModulePromise
let inspectionsModulePromise

function optionalDesignsModule(disabled = false) {
  if (disabled) return null
  designsModulePromise ??= optionalImport(() => import('../../../modules/platform/services/designs.js'))
  return designsModulePromise
}
function optionalProductsCatalogModule(disabled = false) {
  if (disabled) return null
  productsCatalogModulePromise ??= optionalImport(() => import('../../../modules/discovery/services/catalog.js'))
  return productsCatalogModulePromise
}
function optionalDiscoveryMatchModule(disabled = false) {
  if (disabled) return null
  discoveryMatchModulePromise ??= optionalImport(() => import('../../../modules/discovery/services/match.js'))
  return discoveryMatchModulePromise
}
function optionalDiscoveryReverseModule(disabled = false) {
  if (disabled) return null
  discoveryReverseModulePromise ??= optionalImport(() => import('../../../modules/discovery/services/reverse.js'))
  return discoveryReverseModulePromise
}
function optionalDiscoveryLibraryModule(disabled = false) {
  if (disabled) return null
  discoveryLibraryModulePromise ??= optionalImport(() => import('../../../modules/discovery/services/library.js'))
  return discoveryLibraryModulePromise
}
function optionalForecastModule(disabled = false) {
  if (disabled) return null
  forecastModulePromise ??= optionalImport(() => import('../../../modules/climate/services/forecast.js'))
  return forecastModulePromise
}
function optionalWeatherModule(disabled = false) {
  if (disabled) return null
  weatherModulePromise ??= optionalImport(() => import('../../../services/data/weather.js'))
  return weatherModulePromise
}
function optionalInspectionsModule(disabled = false) {
  if (disabled) return null
  inspectionsModulePromise ??= optionalImport(() => import('../../../modules/forensics/services/inspections.js'))
  return inspectionsModulePromise
}

function dbCollection(name) {
  const database = mongoose.connection.db
  if (!database) return null
  return database.collection(name)
}

function ownerIdVariants(ownerId) {
  const variants = [ownerId]
  if (/^[0-9a-f]{24}$/i.test(ownerId)) variants.push(new mongoose.Types.ObjectId(ownerId))
  return variants
}

function clockFromPorts(ports) {
  if (typeof ports?.now === 'function') return () => new Date(ports.now())
  if (ports?.now instanceof Date) return () => new Date(ports.now.getTime())
  if (typeof ports?.clock === 'function') return () => new Date(ports.clock())
  return () => new Date()
}

function resolveInjectedPort(ports, name) {
  if (!ports || typeof ports !== 'object') return null
  const candidate = ports[name]
  if (typeof candidate === 'function') return candidate
  if (candidate && typeof candidate.execute === 'function') return candidate.execute.bind(candidate)
  return null
}

async function runInjectedPort(port, args, ctx) {
  try {
    return await port(args, ctx)
  } catch (error) {
    if (isUnavailableError(error)) throw error
    throw error
  }
}

function isDataMetaEnvelope(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false
  const keys = Object.keys(raw)
  return Object.hasOwn(raw, 'data') && keys.every(key => key === 'data' || key === 'meta')
}

function asPortEnvelope(raw) {
  if (isDataMetaEnvelope(raw)) return raw
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  if (raw.status !== 'ok' || !Object.hasOwn(raw, 'data')) return null
  const keys = Object.keys(raw)
  if (!keys.every(key => key === 'status' || key === 'data' || key === 'meta')) return null
  return { data: raw.data, ...(raw.meta !== undefined ? { meta: raw.meta } : {}) }
}

function wrapPortData(name, raw, entities, owner, limit) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw) &&
      (raw.status === 'FEATURE_NOT_AVAILABLE' || raw.status === 'FEATURE_UNAVAILABLE')) {
    return unavailable(name, raw.owner ?? owner, raw.reason)
  }
  const envelope = asPortEnvelope(raw)
  const payload = envelope ? envelope.data : raw
  const data = sanitizeValue(payload, 0)
  const bounded = limit && Array.isArray(data) ? data.slice(0, limit) : data
  return {
    status: 'ok',
    tool: name,
    data: bounded,
    ...(envelope && envelope.meta !== undefined ? { meta: boundedMeta(envelope.meta) } : {}),
    dataOnly: true,
    untrusted: true,
    entities,
  }
}

async function listOwnedDesignsFromDb(args, ctx, ports, disableDynamicImports = false) {
  const ownerId = String(requireOwner(ctx))
  const injected = resolveInjectedPort(ports, 'listOwnedDesigns')
  if (injected) return runInjectedPort(injected, args, ctx)
  const collection = dbCollection('designs')
  if (!collection) return []
  const filter = { ownerId: { $in: ownerIdVariants(ownerId) }, deletedAt: null }
  if (args.kind) filter.kind = args.kind
  const docs = await collection.find(filter, {
    projection: { _id: 1, kind: 1, name: 1, version: 1, updatedAt: 1 },
  }).sort({ updatedAt: -1, _id: 1 }).limit(args.limit).toArray()
  if (docs.length === 0) {
    const mod = await optionalDesignsModule(disableDynamicImports)
    if (mod && typeof mod.listDesigns === 'function') {
      try {
        const result = await mod.listDesigns({ limit: args.limit, kind: args.kind }, ctx)
        const items = Array.isArray(result) ? result : result?.data ?? result?.items ?? []
        if (Array.isArray(items) && items.length > 0) return items.map(item => ({
          id: String(item.id ?? item._id ?? ''),
          kind: item.kind ?? null,
          name: item.name ?? 'Untitled design',
          version: item.version ?? null,
          updatedAt: item.updatedAt ?? null,
        })).filter(item => item.id)
      } catch (error) {
        if (!isUnavailableError(error)) throw error
      }
    }
  }
  return docs.map(doc => ({
    id: String(doc._id),
    _id: String(doc._id),
    kind: doc.kind ?? null,
    name: doc.name ?? 'Untitled design',
    version: doc.version ?? null,
    updatedAt: doc.updatedAt instanceof Date ? doc.updatedAt.toISOString() : doc.updatedAt ?? null,
  }))
}

async function searchProductsPort(args, ctx, ports, disableDynamicImports = false) {
  const injected = resolveInjectedPort(ports, 'searchProducts')
  if (injected) return runInjectedPort(injected, args, ctx)
  const mod = await optionalProductsCatalogModule(disableDynamicImports)
  const fn = mod?.readProducts ?? mod?.searchProducts ?? mod?.listProducts ?? mod?.search
  if (typeof fn !== 'function') return unavailable('searchProducts', PORT_OWNERS.searchProducts)
  try {
    return await fn({
      ...(args.q !== undefined ? { q: args.q } : {}),
      ...(args.market !== undefined ? { market: args.market } : {}),
      ...(args.category !== undefined ? { category: args.category } : {}),
      page: 1,
      limit: args.limit,
    }, ctx)
  } catch (error) {
    if (isUnavailableError(error)) return unavailable('searchProducts', PORT_OWNERS.searchProducts, error.message)
    throw error
  }
}

async function matchFabricPort(args, ctx, ports, disableDynamicImports = false) {
  const injected = resolveInjectedPort(ports, 'matchFabric')
  if (injected) return runInjectedPort(injected, args, ctx)
  const mod = await optionalDiscoveryMatchModule(disableDynamicImports)
  const fn = mod?.matchMaterial ?? mod?.matchFabric ?? mod?.match
  if (typeof fn !== 'function') return unavailable('matchFabric', PORT_OWNERS.matchFabric)
  try {
    return await fn({
      ...(args.spec !== undefined ? { spec: args.spec } : {}),
      ...(args.market !== undefined ? { market: args.market } : { market: 'TR' }),
      ...(args.filters !== undefined ? { filters: args.filters } : {}),
    }, ctx)
  } catch (error) {
    if (isUnavailableError(error)) return unavailable('matchFabric', PORT_OWNERS.matchFabric, error.message)
    throw error
  }
}

async function reverseProductPort(args, ctx, ports, disableDynamicImports = false) {
  const injected = resolveInjectedPort(ports, 'reverseProduct')
  if (injected) return runInjectedPort(injected, args, ctx)
  const mod = await optionalDiscoveryReverseModule(disableDynamicImports)
  const fn = mod?.reverseProduct ?? mod?.reverseSearch ?? mod?.searchByImage ?? mod?.lookupProduct
  if (typeof fn !== 'function') return unavailable('reverseProduct', PORT_OWNERS.reverseProduct)
  try {
    return await fn(args, ctx)
  } catch (error) {
    if (isUnavailableError(error)) return unavailable('reverseProduct', PORT_OWNERS.reverseProduct, error.message)
    throw error
  }
}

async function getFiberPort(args, ctx, ports, disableDynamicImports = false) {
  const injected = resolveInjectedPort(ports, 'getFiber')
  if (injected) return runInjectedPort(injected, args, ctx)
  const mod = await optionalDiscoveryLibraryModule(disableDynamicImports)
  if (!mod) return unavailable('getFiber', PORT_OWNERS.getFiber)
  const direct = mod.getFiber ?? mod.readFiber ?? mod.searchFibers
  try {
    if (typeof direct === 'function') return await direct(args, ctx)
    const library = mod.getLibrary ?? mod.readLibrary
    if (typeof library !== 'function') return unavailable('getFiber', PORT_OWNERS.getFiber)
    return await readFiberFromLibrary(library, args)
  } catch (error) {
    if (isUnavailableError(error)) return unavailable('getFiber', PORT_OWNERS.getFiber, error.message)
    throw error
  }
}

export async function readFiberFromLibrary(library, args) {
  const result = await library()
  const fibers = Array.isArray(result?.fibers) ? result.fibers : Array.isArray(result?.data) ? result.data : []
  const needle = (args.q ?? '').toLowerCase()
  const filtered = fibers.filter(fiber => {
    if (args.id && fiber.id !== args.id) return false
    if (!needle) return true
    return String(fiber.name ?? '').toLowerCase().includes(needle) ||
      String(fiber.id ?? '').toLowerCase().includes(needle) ||
      (Array.isArray(fiber.synonyms) &&
        fiber.synonyms.some(synonym => String(synonym).toLowerCase().includes(needle)))
  }).slice(0, args.limit)
  return { items: filtered }
}

function forecastNeedsCity(args) {
  const hasCoordinates = args.latitude !== undefined && args.longitude !== undefined
  return !args.city && !hasCoordinates
}

function needsCityForecastResult() {
  return {
    status: 'ok',
    data: {
      needsCity: true,
      message: 'Please specify a city or coordinates to check the weather forecast.',
    },
  }
}

async function getForecastPort(args, ctx, ports, disableDynamicImports = false) {
  const injected = resolveInjectedPort(ports, 'getForecast')
  if (injected) {
    if (forecastNeedsCity(args)) return needsCityForecastResult()
    return runInjectedPort(injected, args, ctx)
  }
  let mod = await optionalForecastModule(disableDynamicImports)
  let fn = mod?.getForecast ?? mod?.forecast ?? mod?.getWeather
  if (typeof fn !== 'function') {
    mod = await optionalWeatherModule(disableDynamicImports)
    fn = mod?.getForecast ?? mod?.getWeather ?? mod?.forecast
  }
  if (typeof fn !== 'function') return unavailable('getForecast', PORT_OWNERS.getForecast)
  if (forecastNeedsCity(args)) return needsCityForecastResult()
  try {
    return await fn(args, ctx)
  } catch (error) {
    if (isUnavailableError(error)) return unavailable('getForecast', PORT_OWNERS.getForecast, error.message)
    throw error
  }
}

export async function callForensicsModule(mod, toolName, args, ctx) {
  const isInspection = toolName === 'getOwnedInspection'
  const getFn = isInspection
    ? mod.getInspection ?? mod.getOwnedInspection ?? mod.readInspection
    : mod.getCutPlan ?? mod.getOwnedCuttingPlan ?? mod.readCutPlan ?? mod.getCuttingPlan
  const listFn = isInspection
    ? mod.listInspections ?? mod.listOwnedInspections
    : mod.listCutPlans ?? mod.listCuttingPlans ?? mod.listOwnedCuttingPlans
  if (args.id) {
    if (typeof getFn !== 'function') {
      throw new ApiError(503, 'FEATURE_NOT_AVAILABLE', `${toolName} is not available in this integration.`)
    }
    return getFn(args.id, ctx)
  }
  if (typeof listFn !== 'function') {
    throw new ApiError(503, 'FEATURE_NOT_AVAILABLE', `${toolName} is not available in this integration.`)
  }
  return listFn({ limit: args.limit }, ctx)
}

async function getOwnedForensicsPort(toolName, loader, injectedPort, args, ctx, disableDynamicImports = false) {
  if (injectedPort) return runInjectedPort(injectedPort, args, ctx)
  const mod = await loader(disableDynamicImports)
  if (!mod) return unavailable(toolName, PORT_OWNERS[toolName])
  try {
    const result = await callForensicsModule(mod, toolName, args, ctx)
    if (result && typeof result === 'object' && !Array.isArray(result) &&
        typeof result.ownerId === 'string' && result.ownerId !== String(ctx?.userId)) {
      throw new ApiError(403, 'FORBIDDEN', 'You cannot access this record.')
    }
    const ownerId = ctx?.userId === undefined ? null : String(ctx.userId)
    if (Array.isArray(result)) {
      return result.filter(item => !item?.ownerId || String(item.ownerId) === ownerId)
    }
    if (result && typeof result === 'object' && Array.isArray(result.data)) {
      const filtered = result.data.filter(item => !item?.ownerId || String(item.ownerId) === ownerId)
      if (filtered.length !== result.data.length) return { ...result, data: filtered }
    }
    return result
  } catch (error) {
    if (isUnavailableError(error)) return unavailable(toolName, PORT_OWNERS[toolName], error.message)
    throw error
  }
}

function proposalSummary(patch) {
  const parts = []
  if (Array.isArray(patch.favoriteNotes)) parts.push(`favorite notes: ${patch.favoriteNotes.join(', ') || 'none'}`)
  if (Array.isArray(patch.avoidedNotes)) parts.push(`avoided notes: ${patch.avoidedNotes.join(', ') || 'none'}`)
  if (Array.isArray(patch.favoriteHouses)) parts.push(`favorite houses: ${patch.favoriteHouses.join(', ') || 'none'}`)
  if (patch.styleContext !== undefined) parts.push(`style context: ${patch.styleContext ?? 'none'}`)
  const detail = parts.length ? parts.join('; ') : 'no preference fields'
  return `Update Signature DNA preferences (${detail}).`
}

function proposalDto(doc) {
  return {
    id: String(doc._id),
    proposalId: String(doc._id),
    kind: doc.kind ?? 'preferenceUpdate',
    toolName: doc.toolName ?? 'proposePreferenceUpdate',
    status: doc.status,
    summary: doc.summary ?? 'Update Signature DNA preferences.',
    preferences: doc.preferences ?? doc.patch ?? {},
    createdAt: doc.createdAt instanceof Date ? doc.createdAt.toISOString() : doc.createdAt ?? null,
    updatedAt: doc.updatedAt instanceof Date ? doc.updatedAt.toISOString() : doc.updatedAt ?? null,
    expiresAt: doc.expiresAt instanceof Date ? doc.expiresAt.toISOString() : doc.expiresAt ?? null,
    resolvedAt: doc.resolvedAt instanceof Date
      ? doc.resolvedAt.toISOString()
      : doc.resolvedAt ?? null,
  }
}

async function proposePreferenceUpdate(args, ctx, clock) {
  const ownerId = String(requireOwner(ctx))
  const collection = dbCollection(PROPOSALS_COLLECTION)
  if (!collection) throw new ApiError(503, 'DB_UNAVAILABLE', 'The database is not reachable.')
  const now = clock()
  const preferences = {}
  if (args.favoriteNotes !== undefined) preferences.favoriteNotes = [...args.favoriteNotes]
  if (args.avoidedNotes !== undefined) preferences.avoidedNotes = [...args.avoidedNotes]
  if (args.favoriteHouses !== undefined) preferences.favoriteHouses = [...args.favoriteHouses]
  if (args.styleContext !== undefined) preferences.styleContext = args.styleContext
  const proposalId = randomUUID()
  const summary = proposalSummary(preferences)
  const doc = {
    _id: proposalId,
    ownerId,
    kind: 'preferenceUpdate',
    toolName: 'proposePreferenceUpdate',
    status: 'pending',
    summary,
    preferences,
    patch: preferences,
    createdAt: now,
    updatedAt: now,
    expiresAt: new Date(now.getTime() + 30 * 60_000),
    resolvedAt: null,
  }
  await collection.insertOne(doc)
  const dto = proposalDto(doc)
  return {
    status: 'ok',
    tool: 'proposePreferenceUpdate',
    data: dto,
    proposal: dto,
    pendingProposal: dto,
    dataOnly: true,
    untrusted: true,
    entities: emptyEntities(),
  }
}

function boundedMeta(meta) {
  if (!meta || typeof meta !== 'object') return undefined
  return sanitizeValue(meta)
}

export function createToolRegistry({ ports = {}, disableDynamicImports = false } = {}) {
  const clock = clockFromPorts(ports)
  const toolNames = Object.keys(TOOL_SCHEMAS)
  const definitions = toolNames.map(name => ({
    name,
    description: TOOL_DESCRIPTIONS[name],
    parametersJsonSchema: (() => {
      try {
        const schema = { ...z.toJSONSchema(TOOL_SCHEMAS[name], { unrepresentable: 'any' }) }
        delete schema.$schema
        return schema
      } catch {
        return { type: 'object', properties: {} }
      }
    })(),
  }))

  async function executePort(name, args, ctx) {
    const injected = resolveInjectedPort(ports, name)
    if (injected) {
      if (name === 'getForecast' && forecastNeedsCity(args)) {
        return needsCityForecastResult()
      }
      try {
        const raw = await runInjectedPort(injected, args, ctx)
        return raw
      } catch (error) {
        if (isUnavailableError(error)) {
          return unavailable(name, PORT_OWNERS[name], error.message)
        }
        throw error
      }
    }
    switch (name) {
      case 'searchProducts': return searchProductsPort(args, ctx, ports, disableDynamicImports)
      case 'matchFabric': return matchFabricPort(args, ctx, ports, disableDynamicImports)
      case 'reverseProduct': return reverseProductPort(args, ctx, ports, disableDynamicImports)
      case 'getFiber': return getFiberPort(args, ctx, ports, disableDynamicImports)
      case 'getForecast': return getForecastPort(args, ctx, ports, disableDynamicImports)
      case 'getOwnedInspection':
        return getOwnedForensicsPort(name, optionalInspectionsModule,
          resolveInjectedPort(ports, name), args, ctx, disableDynamicImports)
      case 'getOwnedCuttingPlan':
        return getOwnedForensicsPort(name, optionalInspectionsModule,
          resolveInjectedPort(ports, name), args, ctx, disableDynamicImports)
      default:
        return unavailable(name, PORT_OWNERS[name] ?? 'Berra')
    }
  }

  async function executeToolCall(name, rawArgs, ctx) {
    if (typeof name !== 'string' || !Object.hasOwn(TOOL_SCHEMAS, name)) {
      throw new ApiError(422, 'UNKNOWN_TOOL', `Unknown tool "${String(name ?? '')}".`)
    }
    const args = parseToolArgs(name, rawArgs)
    const entities = emptyEntities()

    if (name === 'searchNotes') {
      const result = await readNotes({
        ...(args.q !== undefined ? { q: args.q } : {}),
        ...(args.family !== undefined ? { family: args.family } : {}),
        page: 1,
        limit: args.limit,
      }, ctx)
      const data = sanitizeValue(result.data ?? [])
      addNoteEntities(entities, data)
      return {
        status: 'ok',
        tool: name,
        data,
        meta: boundedMeta(result.meta),
        dataOnly: true,
        untrusted: true,
        entities,
      }
    }

    if (name === 'searchPerfumes') {
      const result = await readPerfumes({
        ...(args.q !== undefined ? { q: args.q } : {}),
        ...(args.house !== undefined ? { house: args.house } : {}),
        ...(args.noteId !== undefined ? { noteId: args.noteId } : {}),
        page: 1,
        limit: args.limit,
      }, ctx)
      const data = sanitizeValue(result.data ?? [])
      addPerfumeEntities(entities, data)
      return {
        status: 'ok',
        tool: name,
        data,
        meta: boundedMeta(result.meta),
        dataOnly: true,
        untrusted: true,
        entities,
      }
    }

    if (name === 'getPerfume') {
      const perfume = await readPerfume(args.id, ctx)
      const data = sanitizeValue(perfume)
      addPerfumeEntities(entities, [data])
      return {
        status: 'ok',
        tool: name,
        data,
        dataOnly: true,
        untrusted: true,
        entities,
      }
    }

    if (name === 'matchFragrance') {
      const result = await matchFragrance({
        spec: args.spec,
        filters: args.filters ?? {},
        page: 1,
        limit: args.limit,
      }, ctx)
      const data = sanitizeValue(result)
      addPerfumeEntities(entities, (data.items ?? []).map(item => item.perfume))
      return {
        status: 'ok',
        tool: name,
        data,
        meta: boundedMeta(result.meta),
        dataOnly: true,
        untrusted: true,
        entities,
      }
    }

    if (name === 'getNoteGraph') {
      const result = await getNoteRelations({
        layer: args.layer,
        ...(args.family !== undefined ? { family: args.family } : {}),
        ...(args.q !== undefined ? { q: args.q } : {}),
        ...(args.focus !== undefined ? { focus: args.focus } : {}),
        minSupport: args.minSupport,
        maxNodes: args.maxNodes,
        maxEdges: args.maxEdges,
      }, ctx)
      const data = sanitizeValue({ nodes: result.nodes, edges: result.edges, meta: result.meta })
      addNoteEntities(entities, data.nodes)
      return {
        status: 'ok',
        tool: name,
        data,
        meta: boundedMeta(result.meta),
        dataOnly: true,
        untrusted: true,
        entities,
      }
    }

    if (name === 'getSignatureDna') {
      const ownerId = String(requireOwner(ctx))
      const result = await computeSignatureDna({ action: 'compute', limit: args.limit }, { ...ctx, userId: ownerId })
      const data = sanitizeValue(result)
      addNoteEntities(entities, (data.notes ?? []).map(note => ({
        id: note.noteId ?? note.id,
        name: note.name ?? note.noteId,
        family: note.family ?? null,
      })))
      addDesignEntities(entities, data.designs)
      addPerfumeEntities(entities, (data.recommendations ?? []).map(item => item.perfume))
      return {
        status: 'ok',
        tool: name,
        data,
        dataOnly: true,
        untrusted: true,
        entities,
      }
    }

    if (name === 'listOwnedDesigns') {
      let raw
      try {
        raw = await listOwnedDesignsFromDb(args, ctx, ports, disableDynamicImports)
      } catch (error) {
        if (isUnavailableError(error)) {
          return unavailable(name, 'Berra', error.message)
        }
        throw error
      }
      if (raw && typeof raw === 'object' && !Array.isArray(raw) &&
          (raw.status === 'FEATURE_NOT_AVAILABLE' || raw.status === 'FEATURE_UNAVAILABLE')) {
        return raw.status === 'FEATURE_NOT_AVAILABLE'
          ? raw
          : unavailable(name, raw.owner ?? 'Berra', raw.reason)
      }
      const data = sanitizeValue(Array.isArray(raw) ? raw : raw?.data ?? raw?.items ?? raw)
      addDesignEntities(entities, Array.isArray(data) ? data : [])
      return {
        status: 'ok',
        tool: name,
        data: Array.isArray(data) ? data.slice(0, args.limit) : data,
        dataOnly: true,
        untrusted: true,
        entities,
      }
    }

    if (name === 'proposePreferenceUpdate') {
      return proposePreferenceUpdate(args, ctx, clock)
    }

    if (name === 'extractStyle') {
      return extractStyleResult(args)
    }

    const raw = await executePort(name, args, ctx)
    if (raw && typeof raw === 'object' && raw.status === 'FEATURE_NOT_AVAILABLE') return raw
    if (raw && typeof raw === 'object' && raw.status === 'FEATURE_UNAVAILABLE') {
      return unavailable(name, raw.owner ?? PORT_OWNERS[name], raw.reason)
    }
    const limit = args.limit
    const wrapped = wrapPortData(name, raw, entities, PORT_OWNERS[name], limit)
    if (wrapped.status !== 'ok') return wrapped
    const maybeList = Array.isArray(wrapped.data)
      ? wrapped.data
      : wrapped.data?.items ?? wrapped.data?.matches ?? wrapped.data?.data ??
        wrapped.data?.products ?? wrapped.data?.fibers
    if (name === 'searchProducts' || name === 'reverseProduct') addProductEntities(entities, maybeList)
    return wrapped
  }

  return {
    definitions,
    toolNames,
    schemas: TOOL_SCHEMAS,
    listTools: () => definitions,
    executeToolCall,
  }
}

export default createToolRegistry
