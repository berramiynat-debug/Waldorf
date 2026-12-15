// Climate wire schemas. Module-local until Berra reviews promotion into packages/contracts/src/climate.js
// (proposal: docs/team/requests/berkan.md). Shared primitives are imported, never redefined.
import { z } from 'zod'
import { Composition, FabricSpec, Id, Market, Name, Structures } from '@waldorf/contracts'
import { isValidTimeZone } from './domain/time.js'
import { MAX_LIMIT } from './domain/capsule.js'

export const CLIMATE_SCHEMA_VERSION = 'climate-api-v1'
export const MAX_TRIP_DAYS = 21
export const MAX_RANGE_DAYS = 16

const IsoDay = z.iso.date()
export const TimeZone = z.string().trim().min(1).max(64).refine(isValidTimeZone, 'Use a supported IANA timezone.')
export const Coordinates = z.strictObject({
  latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180),
})
export const Location = z.strictObject({
  city: z.string().trim().min(2).max(100).optional(),
  coordinates: Coordinates.optional(),
  timezone: TimeZone.optional(),
  label: z.string().trim().min(1).max(160).optional(),
  geolocated: z.boolean().optional(),
}).refine(value => Boolean(value.city) !== Boolean(value.coordinates), { message: 'Provide either a city or coordinates.' })

const daySpan = (start, end) => Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000)

export const ForecastQuery = z.strictObject({
  city: z.string().trim().min(2).max(100).optional(),
  latitude: z.coerce.number().min(-90).max(90).optional(),
  longitude: z.coerce.number().min(-180).max(180).optional(),
  timezone: TimeZone.optional(),
  startDate: IsoDay,
  endDate: IsoDay.optional(),
}).refine(query => (query.latitude === undefined) === (query.longitude === undefined), { message: 'Provide both coordinates.' })
  .refine(query => Boolean(query.city) !== (query.latitude !== undefined), { message: 'Provide either a city or coordinates.' })
  .refine(query => !query.endDate || daySpan(query.startDate, query.endDate) >= 0, { path: ['endDate'], message: 'The end date precedes the start date.' })
  .refine(query => !query.endDate || daySpan(query.startDate, query.endDate) < MAX_RANGE_DAYS, { path: ['endDate'], message: `Use at most ${MAX_RANGE_DAYS} days.` })

export const Preferences = z.strictObject({
  comfortLowerC: z.number().min(-30).max(40).optional(),
  comfortUpperC: z.number().min(-25).max(45).optional(),
  sensitivity: z.enum(['neutral', 'runs-cold', 'runs-warm']).optional(),
  activity: z.enum(['rest', 'walking', 'active']).optional(),
  exposure: z.enum(['outdoor', 'indoor']).optional(),
}).refine(value => value.comfortLowerC === undefined || value.comfortUpperC === undefined || value.comfortUpperC > value.comfortLowerC,
  { path: ['comfortUpperC'], message: 'The upper limit must exceed the lower limit.' })

const nullableMeasure = (min, max) => z.number().min(min).max(max).nullable().optional()
export const ManualConditions = z.strictObject({
  temperatureMinC: z.number().min(-60).max(60),
  temperatureMaxC: z.number().min(-60).max(60),
  humidityMeanPct: nullableMeasure(0, 100),
  windMaxKmh: nullableMeasure(0, 300),
  precipitationTotalMm: nullableMeasure(0, 1000),
}).refine(value => value.temperatureMaxC >= value.temperatureMinC, { path: ['temperatureMaxC'], message: 'Maximum must not be below minimum.' })

export const Context = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('forecast'), location: Location, date: IsoDay }),
  z.strictObject({ kind: z.literal('manual'), conditions: ManualConditions }),
])

export const FabricRef = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('design'), designId: Id }),
  z.strictObject({ type: z.literal('product'), productId: Id }),
  z.strictObject({ type: z.literal('spec'), name: Name, spec: FabricSpec }),
  z.strictObject({ type: z.literal('composition'), name: Name, composition: Composition,
    structure: Structures.nullable().default(null), gsm: z.number().positive().max(6000).nullable().default(null) }),
])

export const CompatibilityInput = z.strictObject({
  context: Context, fabrics: z.array(FabricRef).min(1).max(6), preferences: Preferences.default({}),
})

export const CategorySlug = z.string().trim().toLowerCase().pipe(z.string().regex(/^[a-z][a-z_]{1,39}$/))
export const RecommendInput = z.strictObject({
  context: Context, source: z.enum(['catalog', 'wardrobe']).default('catalog'), market: Market.default('TR'),
  category: CategorySlug.optional(), page: z.int().min(1).max(20).default(1), limit: z.int().min(1).max(50).default(12),
  preferences: Preferences.default({}),
})

const unique = items => new Set(items).size === items.length
export const ManualAssumption = z.strictObject({ date: IsoDay, conditions: ManualConditions })
export const CapsuleInput = z.strictObject({
  destination: Location,
  startDate: IsoDay,
  endDate: IsoDay,
  limit: z.int().min(0).max(MAX_LIMIT),
  preferences: Preferences.default({}),
  includeCatalog: z.boolean().default(false),
  market: Market.default('TR'),
  catalogCategories: z.array(CategorySlug).max(6).refine(unique).optional(),
  locked: z.array(Id).max(MAX_LIMIT).refine(unique).default([]),
  excluded: z.array(Id).max(100).refine(unique).default([]),
  manualAssumptions: z.array(ManualAssumption).max(MAX_TRIP_DAYS).refine(rows => unique(rows.map(row => row.date)),
    { message: 'Use one assumption per date.' }).default([]),
}).refine(value => daySpan(value.startDate, value.endDate) >= 0, { path: ['endDate'], message: 'The end date precedes the start date.' })
  .refine(value => daySpan(value.startDate, value.endDate) < MAX_TRIP_DAYS, { path: ['endDate'], message: `Plan at most ${MAX_TRIP_DAYS} days.` })

export const PlanCreate = z.strictObject({ name: Name, input: CapsuleInput })
export const PlanUpdate = z.strictObject({
  expectedVersion: z.int().min(1), name: Name.optional(), input: CapsuleInput.optional(), refresh: z.literal(true).optional(),
}).refine(body => body.name !== undefined || body.input !== undefined || body.refresh !== undefined, { message: 'Supply a change.' })
export const PlanRestore = z.strictObject({ revisionId: Id, expectedVersion: z.int().min(1) })
export const PlanListQuery = z.strictObject({
  page: z.coerce.number().int().min(1).max(1000).default(1), limit: z.coerce.number().int().min(1).max(50).default(20),
})

// DOROTA tool arguments (Deniz's registry schema for getForecast).
export const DorotaForecastArgs = z.strictObject({
  city: Name.optional(), date: z.string().trim().max(40).optional(),
  latitude: z.coerce.number().min(-90).max(90).optional(), longitude: z.coerce.number().min(-180).max(180).optional(),
})
