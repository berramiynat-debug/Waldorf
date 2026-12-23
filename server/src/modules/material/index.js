import { Router } from 'express'
import { FabricWriteInput, unavailableFabricFiberIds } from '@waldorf/contracts'
import { requireAuth } from '../../middleware/session.js'
import { capped } from '../../middleware/rates.js'
import { ApiError, ok } from '../../utils/http.js'
import { buildProfile } from './profile.js'

const libraryModule = new URL('../discovery/services/library.js', import.meta.url).href
async function readStudioLibrary() {
  const { getLibrary } = await import(libraryModule).catch(error => {
    if (error.code === 'ERR_MODULE_NOT_FOUND' && error.url === libraryModule) {
      throw new ApiError(503, 'FEATURE_UNAVAILABLE', 'The Textile Library is not available right now.')
    }
    throw error
  })
  return getLibrary()
}

export function makeMaterialRouter({ authorize = requireAuth, readLibrary = readStudioLibrary } = {}) {
  const router = Router()
  const limited = capped(45)
  function service(project) {
    return async (req, res) => {
      const { spec } = FabricWriteInput.parse(req.body)
      const library = await readLibrary()
      const missing = unavailableFabricFiberIds(spec, library)
      if (missing.length) throw new ApiError(422, 'FIBER_UNAVAILABLE', 'A fiber is absent from the permitted Textile Library.', { fiberIds: missing })
      ok(res, project(spec, library))
    }
  }
  router.post('/material/validate', authorize, limited, service(spec => ({ spec })))
  router.post('/material/profile', authorize, limited, service(buildProfile))
  return router
}

export default makeMaterialRouter()
