import { z } from 'zod'
import { Id, Name } from './base.js'
import { Market } from './discovery.js'

export const ClimateQuery = z.strictObject({
  city: Name.optional(), date: z.iso.date(),
  latitude: z.coerce.number().min(-90).max(90).optional(),
  longitude: z.coerce.number().min(-180).max(180).optional(),
}).refine(query => (query.latitude === undefined) === (query.longitude === undefined) &&
  (query.city || query.latitude !== undefined), { message: 'Provide a city or a coordinate pair.' })

// Travel Capsule inputs and saved plans.
export const MAX_TRIP_DAYS = 21
export const MAX_CAPSULE_ITEMS = 40

export function isValidTimeZone(value) {
  if (typeof value !== 'string' || !value || value.length > 64) return false
  try {
    new Intl.DateTimeFormat('en', { timeZone: value })
    return true
  } catch {
    return false
  }
}

const IsoDay = z.iso.date()
const unique = items => new Set(items).size === items.length
const daySpan = (start, end) => Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000)
const nullableMeasure = (min, max) => z.number().min(min).max(max).nullable().optional()

export const TimeZone = z.string().trim().min(1).max(64).refine(isValidTimeZone, 'Use a supported IANA timezone.')
export const ClimateCoordinates = z.strictObject({
  latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180),
})
export const ClimateLocation = z.strictObject({
  city: z.string().trim().min(2).max(100).optional(),
  coordinates: ClimateCoordinates.optional(),
  timezone: TimeZone.optional(),
  label: z.string().trim().min(1).max(160).optional(),
  geolocated: z.boolean().optional(),
}).refine(value => Boolean(value.city) !== Boolean(value.coordinates), { message: 'Provide either a city or coordinates.' })

export const ClimatePreferences = z.strictObject({
  comfortLowerC: z.number().min(-30).max(40).optional(),
  comfortUpperC: z.number().min(-25).max(45).optional(),
  sensitivity: z.enum(['neutral', 'runs-cold', 'runs-warm']).optional(),
  activity: z.enum(['rest', 'walking', 'active']).optional(),
  exposure: z.enum(['outdoor', 'indoor']).optional(),
}).refine(value => value.comfortLowerC === undefined || value.comfortUpperC === undefined || value.comfortUpperC > value.comfortLowerC,
  { path: ['comfortUpperC'], message: 'The upper limit must exceed the lower limit.' })

export const ManualConditions = z.strictObject({
  temperatureMinC: z.number().min(-60).max(60),
  temperatureMaxC: z.number().min(-60).max(60),
  humidityMeanPct: nullableMeasure(0, 100),
  windMaxKmh: nullableMeasure(0, 300),
  precipitationTotalMm: nullableMeasure(0, 1000),
}).refine(value => value.temperatureMaxC >= value.temperatureMinC, { path: ['temperatureMaxC'], message: 'Maximum must not be below minimum.' })
export const ManualAssumption = z.strictObject({ date: IsoDay, conditions: ManualConditions })
export const ClimateCategory = z.string().trim().toLowerCase().pipe(z.string().regex(/^[a-z][a-z_]{1,39}$/))

export const CapsuleInput = z.strictObject({
  destination: ClimateLocation,
  startDate: IsoDay,
  endDate: IsoDay,
  limit: z.int().min(0).max(MAX_CAPSULE_ITEMS),
  preferences: ClimatePreferences.default({}),
  includeCatalog: z.boolean().default(false),
  market: Market.default('TR'),
  catalogCategories: z.array(ClimateCategory).max(6).refine(unique).optional(),
  locked: z.array(Id).max(MAX_CAPSULE_ITEMS).refine(unique).default([]),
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
