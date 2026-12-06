import { Router } from 'express'
import { disabled } from '../../utils/http.js'

const router = Router()
router.all(["/notes","/notes/relations","/perfumes","/perfumes/:id","/matches/fragrance","/signature/suggest","/dorota","/dorota/approve","/dorota/cancel"], () => { throw disabled() })
export default router
