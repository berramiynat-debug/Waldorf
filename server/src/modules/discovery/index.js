import { Router } from 'express'
import { capped } from '../../middleware/rates.js'
import { requireAdmin, requireAuth } from '../../middleware/session.js'
import { ok } from '../../utils/http.js'
import { getLibrary } from './services/library.js'
import { getProduct, listProducts } from './services/catalog.js'
import { matchMaterial } from './services/match.js'
import { importCatalog } from './services/providers.js'

const router = Router()
router.get('/library', async (_req, res) => ok(res, await getLibrary()))
router.get('/products', async (req, res) => {
  const { data, meta } = await listProducts(req.query)
  ok(res, data, 200, meta)
})
router.get('/products/:id', async (req, res) => ok(res, await getProduct(req.params.id)))
router.post('/matches/material', capped(45), async (req, res) => ok(res, await matchMaterial(req.body, req.context)))
router.post('/catalog/import', requireAuth, requireAdmin, capped(3, 3600000), async (req, res) => {
  const controller = new AbortController()
  const cancel = () => { if (!res.writableEnded) controller.abort() }
  res.once('close', cancel)
  try {
    ok(res, await importCatalog(req.body, { signal: controller.signal }))
  } finally {
    res.off('close', cancel)
  }
})
export default router
