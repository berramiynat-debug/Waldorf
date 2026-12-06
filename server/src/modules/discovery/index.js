import { Router } from 'express'
import { disabled } from '../../utils/http.js'

const router = Router()
router.all(["/library","/products","/products/:id","/matches/material","/catalog/import"], () => { throw disabled() })
export default router
