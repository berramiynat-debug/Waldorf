import { Router } from 'express'
import { requireAuth } from '../../middleware/session.js'
import { capped } from '../../middleware/rates.js'
import { ok } from '../../utils/http.js'
import { readNotes, readPerfumes, readPerfume } from './services/catalog.js'
import { matchFragrance } from './services/match.js'
import { getNoteRelations } from './services/constellation.js'
import { getSignatureDna } from './services/signature.js'
import {
  approveDorotaProposal,
  cancelDorotaProposal,
  chatWithDorota,
} from './services/dorota.js'

const router = Router()

router.get('/notes', capped(120), async (req, res) => {
  const result = await readNotes(req.query, req.context)
  ok(res, result.data, 200, result.meta)
})

router.get('/notes/relations', capped(60), async (req, res) => {
  const result = await getNoteRelations(req.query, req.context)
  ok(res, { nodes: result.nodes, edges: result.edges }, 200, result.meta)
})

router.get('/perfumes', capped(120), async (req, res) => {
  const result = await readPerfumes(req.query, req.context)
  ok(res, result.data, 200, result.meta)
})

router.get('/perfumes/:id', capped(120), async (req, res) => {
  const perfume = await readPerfume(req.params.id, req.context)
  ok(res, perfume, 200)
})

router.post('/matches/fragrance', capped(60), async (req, res) => {
  const result = await matchFragrance(req.body, req.context)
  ok(res, result, 200, result.meta)
})

router.post('/signature/suggest', requireAuth, capped(60), async (req, res) => {
  const result = await getSignatureDna(req.body, req.context)
  ok(res, result, 200)
})

router.post('/dorota', requireAuth, capped(30), async (req, res) => {
  const controller = new AbortController()
  const cancel = () => {
    if (!res.writableEnded) controller.abort()
  }
  res.once('close', cancel)
  if (req.aborted) controller.abort()
  try {
    const result = await chatWithDorota(req.body, req.context, { signal: controller.signal })
    ok(res, result, 200)
  } finally {
    res.off('close', cancel)
  }
})

router.post('/dorota/approve', requireAuth, capped(30), async (req, res) => {
  const result = await approveDorotaProposal(req.body, req.context)
  ok(res, result, 200)
})

router.post('/dorota/cancel', requireAuth, capped(30), async (req, res) => {
  const result = await cancelDorotaProposal(req.body, req.context)
  ok(res, result, 200)
})

export default router
