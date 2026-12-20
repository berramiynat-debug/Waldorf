// LOOMTRACE / Ghost Cut REST routes (owner: Çağlar). Mounted by the app under /api/v1.
import { Router } from 'express'
import { requireAuth } from '../../middleware/session.js'
import { capped } from '../../middleware/rates.js'
import { ok } from '../../utils/http.js'
import * as service from './services/inspections.js'
import { loadInspectionProfile } from './services/profile.js'

const router = Router()
router.use(['/inspections', '/cut-plans'], requireAuth)
// Scoring and layout recomputation are bounded per client.
const scoring = capped(30)
router.post(['/inspections/:id/score', '/cut-plans'], scoring)

const list = load => async (req, res) => {
  const { data, meta } = await load(req.query, req.context)
  ok(res, data, 200, meta)
}

// Public provenance: the scoring profile contains no private data. Detection works without it.
router.get('/inspection-profiles/:id', async (req, res) => ok(res, await loadInspectionProfile(req.params.id)))

router.get('/inspections', list(service.listInspections))
router.post('/inspections', async (req, res) => ok(res, await service.createInspection(req.body, req.context), 201))
router.get('/inspections/:id', async (req, res) => ok(res, await service.getInspection(req.params.id, req.context)))
router.patch('/inspections/:id', async (req, res) =>
  ok(res, await service.updateInspection(req.params.id, req.body, req.context, req.query.revision, req.query.updatedAt)))
router.delete('/inspections/:id', async (req, res) => {
  await service.deleteInspection(req.params.id, req.context)
  res.status(204).end()
})
router.post('/inspections/:id/score', async (req, res) =>
  ok(res, await service.scoreStoredInspection(req.params.id, req.body, req.context)))

router.get('/cut-plans', list(service.listCutPlans))
router.post('/cut-plans', async (req, res) => ok(res, await service.createCutPlan(req.body, req.context), 201))
router.get('/cut-plans/:id', async (req, res) => ok(res, await service.getCutPlan(req.params.id, req.context)))
router.delete('/cut-plans/:id', async (req, res) => {
  await service.deleteCutPlan(req.params.id, req.context)
  res.status(204).end()
})

export default router
