import { z } from 'zod'
import { Name } from './base.js'

export const ClimateQuery = z.strictObject({
  city: Name.optional(), date: z.iso.date(),
  latitude: z.coerce.number().min(-90).max(90).optional(),
  longitude: z.coerce.number().min(-180).max(180).optional(),
}).refine(query => (query.latitude === undefined) === (query.longitude === undefined) &&
  (query.city || query.latitude !== undefined), { message: 'Provide a city or a coordinate pair.' })
