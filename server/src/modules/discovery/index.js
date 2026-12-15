import { json, Router } from 'express'
import { requireDatabase } from '../../config/db.js'
import { capped } from '../../middleware/rates.js'
import { requireAdmin, requireAuth } from '../../middleware/session.js'
import { ok } from '../../utils/http.js'
import { catalogueReleaseReport, catalogueStatus, getProductDetails, importCatalog, importHistory,
  readCatalogMarkets, readLibrary, readProducts, readPublicTechnicalSamples, storageUsage, withdrawProduct } from '../../services/data/index.js'
import { matchMaterial } from './services/match.js'

const router = Router()
router.use(['/library', '/products', '/matches/material'], requireDatabase)
router.get('/library', async (req, res) => ok(res, await readLibrary(req.query, req.context)))
router.get('/library/technical-samples', async (req, res) => {
  const { data, meta } = await readPublicTechnicalSamples(req.query)
  ok(res, data, 200, meta)
})
router.get('/products', async (req, res) => {
  const { data, meta } = await readProducts(req.query, req.context)
  ok(res, data, 200, meta)
})
router.get('/products/markets', async (_req, res) => ok(res, await readCatalogMarkets()))
router.get('/products/:id', async (req, res) => {
  const { data, meta } = await getProductDetails(req.params.id)
  ok(res, data, 200, meta)
})
router.post('/matches/material', capped(45), async (req, res) => {
  const result = await matchMaterial(req.body, req.context)
  const { page, limit } = req.body
  const meta = page === undefined && limit === undefined ? undefined :
    { page: page ?? 1, limit: limit ?? 20, total: result.totalCandidates }
  ok(res, result, 200, meta)
})
// Mounted before the default JSON parser so only admins can consume the larger body budget.
export const catalogImport = Router()
catalogImport.post('/catalog/import', requireAuth, requireAdmin, capped(3, 3600000), json({ limit: '3mb' }), async (req, res) => {
  const controller = new AbortController()
  const cancel = () => { if (!res.writableEnded) controller.abort() }
  res.once('close', cancel)
  try {
    ok(res, await importCatalog(req.body, req.context, { signal: controller.signal }))
  } finally {
    res.off('close', cancel)
  }
})
router.get('/catalog/imports', requireAuth, requireAdmin, async (req, res) => {
  const { data, meta } = await importHistory(req.query, req.context)
  ok(res, data, 200, meta)
})
router.get('/catalog/status', requireAuth, requireAdmin, async (req, res) => ok(res, await catalogueStatus(req.context)))
router.get('/catalog/storage', requireAuth, requireAdmin, async (req, res) => ok(res, await storageUsage(req.context)))
router.get('/catalog/release', requireAuth, requireAdmin, capped(10), async (req, res) => ok(res, await catalogueReleaseReport(req.context)))
router.post('/catalog/products/:id/withdraw', requireAuth, requireAdmin, async (req, res) => {
  await withdrawProduct(req.params.id, req.context)
  res.status(204).end()
})
export default router
