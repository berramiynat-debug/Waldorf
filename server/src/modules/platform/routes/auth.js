import { Router } from 'express'
import { requireAuth } from '../../../middleware/session.js'
import { capped } from '../../../middleware/rates.js'
import { ok } from '../../../utils/http.js'
import { SessionModel } from '../models/auth.js'
import { login, register } from '../services/auth.js'

const router = Router()
const authRate = capped(20, 15 * 60_000)
router.post('/auth/register', authRate, async (req, res) => ok(res, await register(req.body), 201))
router.post('/auth/login', authRate, async (req, res) => ok(res, await login(req.body)))
router.get('/auth/me', requireAuth, (_req, res) => ok(res, res.locals.user))
router.post('/auth/logout', requireAuth, async (_req, res) => {
  await SessionModel.deleteOne({ tokenHash: res.locals.sessionHash })
  res.status(204).end()
})
export default router
