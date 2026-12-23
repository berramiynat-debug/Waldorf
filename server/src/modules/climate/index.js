import { Router } from 'express'
import { ClimateQuery, MAX_TRIP_DAYS } from '@waldorf/contracts'
import { requireAuth } from '../../middleware/session.js'
import { capped } from '../../middleware/rates.js'
import { notFound, ok } from '../../utils/http.js'
import { DEFAULT_POLICY, FIBER_TRAIT_BASIS } from './domain/comfort.js'
import { CATEGORY_SLOTS, EXCLUDED_CATEGORIES } from './domain/garments.js'
import { CAPSULE_VERSION, NEED_WEIGHTS } from './domain/capsule.js'
import { CLIMATE_SCHEMA_VERSION } from './contracts.js'
import { portStatus, resolvePort } from './ports.js'
import { forecastFromQuery, horizonDays } from './services/forecast.js'
import { compareFabrics, computeCapsule, fiberTraitTable, recommend } from './services/climate.js'
import {
  createPlan, deletePlan, getPlan, getPlanRevisionForPassport, listPlanRevisions, listPlans, planStorageEnabled, restorePlan, updatePlan,
} from './services/plans.js'

/** Per-IP requests per minute for weather-touching and write routes (default 30, bounded 1–600). */
export function climateRateLimit(env = process.env) {
  const value = Number(env.CLIMATE_RATE_LIMIT_PER_MINUTE ?? 30)
  return Number.isInteger(value) && value >= 1 && value <= 600 ? value : 30
}

export function makeClimateRouter({ authorize = requireAuth } = {}) {
  const router = Router()
  // express-rate-limit accepts a function, so the limit is read per request rather than frozen at import.
  const weatherLimited = capped(() => climateRateLimit())
  const writeLimited = capped(() => climateRateLimit())

  // Registered contract route (docs/api/openapi.yaml): single-day forecast by city or coordinates.
  router.get('/climate', weatherLimited, async (req, res) => {
    await resolvePort('getWeather') // 503 FEATURE_UNAVAILABLE when the weather gateway is absent.
    const query = ClimateQuery.parse(req.query)
    const params = query.city ? { city: query.city } : { latitude: query.latitude, longitude: query.longitude }
    ok(res, await forecastFromQuery({ ...params, startDate: query.date }, req.context))
  })

  router.get('/climate/status', authorize, async (_req, res) => {
    ok(res, { schemaVersion: CLIMATE_SCHEMA_VERSION, ports: await portStatus(), horizonDays: horizonDays(), maxTripDays: MAX_TRIP_DAYS,
      planStorage: planStorageEnabled() ? 'enabled' : 'disabled' })
  })

  router.get('/climate/policy', async (_req, res) => {
    ok(res, { policy: DEFAULT_POLICY, fiberTraits: fiberTraitTable(), fiberTraitBasis: FIBER_TRAIT_BASIS,
      categorySlots: CATEGORY_SLOTS, excludedCategories: EXCLUDED_CATEGORIES, capsule: { version: CAPSULE_VERSION, needWeights: NEED_WEIGHTS } })
  })

  router.get('/climate/forecast', authorize, weatherLimited, async (req, res) => {
    ok(res, await forecastFromQuery(req.query, req.context))
  })
  router.post('/climate/compatibility', authorize, weatherLimited, async (req, res) => {
    ok(res, await compareFabrics(req.body, req.context))
  })
  router.post('/climate/recommend', authorize, weatherLimited, async (req, res) => {
    ok(res, await recommend(req.body, req.context))
  })
  router.post('/climate/capsule', authorize, weatherLimited, async (req, res) => {
    ok(res, await computeCapsule(req.body, req.context))
  })

  router.get('/climate/plans', authorize, async (req, res) => {
    const { data, meta } = await listPlans(req.query, req.context)
    ok(res, data, 200, meta)
  })
  router.post('/climate/plans', authorize, writeLimited, async (req, res) => {
    ok(res, await createPlan(req.body, req.context), 201)
  })
  router.get('/climate/plans/:id', authorize, async (req, res) => {
    ok(res, await getPlan(req.params.id, req.context))
  })
  router.patch('/climate/plans/:id', authorize, writeLimited, async (req, res) => {
    ok(res, await updatePlan(req.params.id, req.body, req.context))
  })
  router.delete('/climate/plans/:id', authorize, writeLimited, async (req, res) => {
    await deletePlan(req.params.id, req.context)
    res.status(204).end()
  })
  router.get('/climate/plans/:id/revisions', authorize, async (req, res) => {
    const { data, meta } = await listPlanRevisions(req.params.id, req.query, req.context)
    ok(res, data, 200, meta)
  })
  router.get('/climate/plans/:id/revisions/:revisionId/passport', authorize, async (req, res) => {
    const facts = await getPlanRevisionForPassport(req.params.id, req.params.revisionId, req.context)
    if (!facts) throw notFound()
    ok(res, facts)
  })
  router.post('/climate/plans/:id/restore', authorize, writeLimited, async (req, res) => {
    ok(res, await restorePlan(req.params.id, req.body, req.context))
  })
  return router
}

export default makeClimateRouter()
