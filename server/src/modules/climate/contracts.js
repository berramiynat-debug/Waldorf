// Climate request schemas used only by this module. Travel plan and capsule schemas live in packages/contracts/src/climate.js.
import { z } from 'zod'
import {
  ClimateCategory, ClimateLocation, ClimatePreferences, Composition, FabricSpec, Id, ManualConditions, Market, Name, Structures, TimeZone,
} from '@waldorf/contracts'

export const CLIMATE_SCHEMA_VERSION = 'climate-api-v1'
export const MAX_RANGE_DAYS = 16

const IsoDay = z.iso.date()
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

export const Context = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('forecast'), location: ClimateLocation, date: IsoDay }),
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
  context: Context, fabrics: z.array(FabricRef).min(1).max(6), preferences: ClimatePreferences.default({}),
})

export const RecommendInput = z.strictObject({
  context: Context, source: z.enum(['catalog', 'wardrobe']).default('catalog'), market: Market.default('TR'),
  category: ClimateCategory.optional(), page: z.int().min(1).max(20).default(1), limit: z.int().min(1).max(50).default(12),
  preferences: ClimatePreferences.default({}),
})

// DOROTA tool arguments (Deniz's registry schema for getForecast).
export const DorotaForecastArgs = z.strictObject({
  city: Name.optional(), date: z.string().trim().max(40).optional(),
  latitude: z.coerce.number().min(-90).max(90).optional(), longitude: z.coerce.number().min(-180).max(180).optional(),
})
