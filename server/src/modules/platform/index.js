import { Router } from 'express'
import { requireAuth } from '../../middleware/session.js'
import auth from './routes/auth.js'
import { installArchive } from './controllers/archive.js'

const router = Router()
router.use(auth)
router.use(['/designs', '/revisions', '/looks', '/collections'], requireAuth)
installArchive(router)
export default router
