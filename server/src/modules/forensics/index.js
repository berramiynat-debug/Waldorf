import { Router } from 'express'
import { disabled } from '../../utils/http.js'

const router = Router()
router.all(["/inspections","/inspections/:id","/inspections/:id/score","/cut-plans","/cut-plans/:id"], () => { throw disabled() })
export default router
