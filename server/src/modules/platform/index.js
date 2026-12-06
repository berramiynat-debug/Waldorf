import { Router } from 'express'
import auth from './routes/auth.js'
import { disabled } from '../../utils/http.js'

const router = Router()
router.use(auth)
router.all(['/designs', '/designs/:id', '/designs/:id/revisions', '/designs/:id/restore', '/revisions/:id',
  '/looks', '/looks/:id', '/collections', '/collections/:id'], () => { throw disabled() })
export default router
