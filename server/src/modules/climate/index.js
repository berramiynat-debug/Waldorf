import { Router } from 'express'
import { disabled } from '../../utils/http.js'

const router = Router()
router.all(["/climate"], () => { throw disabled() })
export default router
