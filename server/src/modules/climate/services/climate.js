import { CapsuleInput } from '@waldorf/contracts'
import { ApiError } from '../../../utils/http.js'
import { assessConditions, DEFAULT_POLICY, FIBER_TRAITS, layerSuggestions, scoreFabric } from '../domain/comfort.js'
import { productFabric, productSummary, rankProducts, specFabric } from '../domain/garments.js'
import { buildCapsule, CapsuleInputError } from '../domain/capsule.js'
import { dateRange } from '../domain/time.js'
import { CLIMATE_SCHEMA_VERSION, CompatibilityInput, RecommendInput } from '../contracts.js'
import { resolvePort } from '../ports.js'
import { conditionsByDate, forecastSnapshot, readForecastRange } from './forecast.js'
import { loadCapsuleCatalog, loadCatalogProducts, loadWardrobeProducts } from './candidates.js'

/** Resolves a forecast or manual context into conditions plus a ClimateProfile envelope. */
export async function resolveContext(context, ctx, options) {
  if (context.kind === 'manual') {
    return { conditions: { ...context.conditions, source: 'manual' }, profile: {
      kind: 'manual', label: 'User-entered planning assumption (not a weather forecast)', date: null, location: null,
      conditions: context.conditions, fetchedAt: null, stale: null, provider: null } }
  }
  const range = await readForecastRange({ location: context.location, startDate: context.date, endDate: context.date }, ctx, options)
  if (range.kind === 'disambiguation') {
    throw new ApiError(409, 'LOCATION_AMBIGUOUS', 'Choose one of the matching locations.', { locations: range.locations })
  }
  if (range.kind !== 'forecast' || !conditionsByDate(range.forecast).has(context.date)) {
    throw new ApiError(422, 'FORECAST_OUT_OF_RANGE', 'No forecast is available for this date. Enter a planning assumption instead.',
      { horizon: range.horizon, past: range.past, beyond: range.beyond })
  }
  const day = conditionsByDate(range.forecast).get(context.date)
  const { forecast } = range
  return { conditions: { ...day, source: 'forecast' }, profile: {
    kind: 'forecast', date: context.date, location: forecast.location, timezone: forecast.timezone, units: forecast.units,
    conditions: day, fetchedAt: forecast.fetchedAt, freshUntil: forecast.freshUntil, stale: forecast.stale,
    provider: forecast.source?.provider ?? null, attribution: forecast.attribution, dayComplete: day.complete } }
}

async function resolveFabric(ref, ctx) {
  if (ref.type === 'design') {
    const getDesign = await resolvePort('getDesign')
    const design = await getDesign(ref.designId, ctx) // Owner-scoped by the platform service: foreign IDs are 404.
    if (design.kind !== 'fabric') throw new ApiError(422, 'NOT_A_FABRIC', 'Choose a fabric design.')
    return { ref: { type: 'design', id: design.id, revisionId: design.revisionId, version: design.version }, name: design.name,
      fabric: specFabric(design.spec), evidence: 'Saved fabric design (composition user-entered or catalogue-derived).' }
  }
  if (ref.type === 'product') {
    const getProduct = await resolvePort('getProduct')
    const product = await getProduct(ref.productId)
    return { ref: { type: 'product', id: product.id }, name: product.name, fabric: productFabric(product),
      product: productSummary(product, 'catalog'), evidence: 'Archived catalogue shell composition.' }
  }
  if (ref.type === 'spec') {
    return { ref: { type: 'spec' }, name: ref.name, fabric: specFabric(ref.spec), evidence: 'Unsaved FabricSpec draft (user-entered).' }
  }
  return { ref: { type: 'composition' }, name: ref.name,
    fabric: { composition: ref.composition, structure: ref.structure, gsm: ref.gsm, gsmStatus: ref.gsm === null ? 'unavailable' : 'user_entered',
      waterResistance: null, windResistance: null }, evidence: 'Manually entered composition (user-entered).' }
}

export async function compareFabrics(input, ctx, options) {
  const parsed = CompatibilityInput.parse(input)
  const { conditions, profile } = await resolveContext(parsed.context, ctx, options)
  const assessment = assessConditions(conditions, parsed.preferences)
  const fabrics = []
  for (const ref of parsed.fabrics) fabrics.push(await resolveFabric(ref, ctx))
  const results = fabrics.map(item => ({ ...item, result: scoreFabric(item.fabric, assessment) }))
  return {
    schemaVersion: CLIMATE_SCHEMA_VERSION, policyVersion: DEFAULT_POLICY.version, climateProfile: profile,
    assessment, layers: layerSuggestions(assessment), results,
    disclaimer: 'Educational comfort heuristic. Not medical, safety or performance advice.',
  }
}

export async function recommend(input, ctx, options) {
  const parsed = RecommendInput.parse(input)
  const { conditions, profile } = await resolveContext(parsed.context, ctx, options)
  const loaded = parsed.source === 'wardrobe' ? await loadWardrobeProducts(ctx)
    : await loadCatalogProducts({ market: parsed.market, category: parsed.category }, ctx)
  let candidates = loaded.products
  if (parsed.source === 'wardrobe' && parsed.category) candidates = candidates.filter(row => row.category === parsed.category)
  const ranking = rankProducts(candidates, conditions, parsed.preferences, { origin: parsed.source })
  const start = (parsed.page - 1) * parsed.limit
  return {
    schemaVersion: CLIMATE_SCHEMA_VERSION, policyVersion: DEFAULT_POLICY.version, rankingVersion: ranking.rankingVersion,
    climateProfile: profile, assessment: ranking.assessment, layers: layerSuggestions(ranking.assessment),
    items: ranking.ranked.slice(start, start + parsed.limit), unrankable: ranking.unrankable.slice(0, 20),
    page: { page: parsed.page, limit: parsed.limit, total: ranking.ranked.length, unrankableTotal: ranking.unrankable.length },
    candidateScope: loaded.scope,
    disclaimer: 'Archived catalogue records. Prices, stock and availability are not current.',
  }
}

/** Computes a capsule. Forecast for covered dates, manual assumptions only for uncovered ones. */
export async function computeCapsule(input, ctx, options = {}) {
  const parsed = CapsuleInput.parse(input)
  const dates = dateRange(parsed.startDate, parsed.endDate)
  let range
  try {
    range = await readForecastRange({ location: parsed.destination, startDate: parsed.startDate, endDate: parsed.endDate }, ctx, options)
  } catch (error) {
    // Provider failure must not hide manual planning: surface it and continue with assumptions only.
    // Covers WEATHER_UPSTREAM, WEATHER_DISABLED, PROVIDER_DISABLED, PROVIDER_CONFIGURATION, quota 429 and pending ports.
    if (![503, 429].includes(error.status) && error.code !== 'DATE_OUT_OF_RANGE') throw error
    range = { kind: 'error', error: { code: error.code, message: error.message }, requestedDates: dates, past: [], beyond: [] }
  }
  if (range.kind === 'disambiguation') {
    throw new ApiError(409, 'LOCATION_AMBIGUOUS', 'Choose one of the matching locations.', { locations: range.locations })
  }
  const forecastDays = range.kind === 'forecast' ? conditionsByDate(range.forecast) : new Map()
  const manual = new Map(parsed.manualAssumptions.map(row => [row.date, row.conditions]))
  const ignoredAssumptions = []
  const days = dates.map(date => {
    if (forecastDays.has(date)) {
      if (manual.has(date)) ignoredAssumptions.push(date)
      return { date, conditions: forecastDays.get(date), source: 'forecast' }
    }
    if (manual.has(date)) return { date, conditions: manual.get(date), source: 'manual' }
    return { date, conditions: null, source: 'unknown' }
  })

  const sources = []
  let wardrobeError = null
  try {
    sources.push(await loadWardrobeProducts(ctx))
  } catch (error) {
    if (error.code !== 'FEATURE_UNAVAILABLE') throw error
    wardrobeError = { code: error.code, message: error.message, details: error.details }
  }
  if (parsed.includeCatalog) sources.push(await loadCapsuleCatalog({ market: parsed.market, categories: parsed.catalogCategories }, ctx))
  // Owned items first so a duplicate catalogue copy never replaces the owned flag.
  const candidates = sources.flatMap(source => source.products)

  let result
  try {
    result = buildCapsule({ days, candidates, limit: parsed.limit, locked: parsed.locked, excluded: parsed.excluded,
      preferences: parsed.preferences })
  } catch (error) {
    if (error instanceof CapsuleInputError) throw new ApiError(422, error.code, error.message, error.details)
    throw error
  }
  return {
    schemaVersion: CLIMATE_SCHEMA_VERSION, ...result,
    weather: {
      status: range.kind, error: range.error ?? null,
      coveredDates: days.filter(day => day.source === 'forecast').map(day => day.date),
      manualDates: days.filter(day => day.source === 'manual').map(day => day.date),
      unknownDates: days.filter(day => day.source === 'unknown').map(day => day.date),
      pastDates: range.past ?? [], beyondHorizonDates: range.beyond ?? [], ignoredAssumptions,
      horizon: range.horizon ?? null,
    },
    forecastSnapshot: forecastSnapshot(range),
    candidateScope: { wardrobe: sources.find(row => row.scope.source === 'wardrobe')?.scope ?? null, wardrobeError,
      catalog: sources.find(row => row.scope.source === 'catalog')?.scope ?? null },
  }
}

export const fiberTraitTable = () => Object.entries(FIBER_TRAITS).map(([fiberId, traits]) => ({ fiberId, ...traits }))
