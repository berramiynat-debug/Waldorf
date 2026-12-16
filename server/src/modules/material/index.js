import { Router } from 'express'
import { z } from 'zod'
import { FabricSpec } from '@waldorf/contracts'
import { requireAuth } from '../../middleware/session.js'
import { capped } from '../../middleware/rates.js'
import { ApiError, ok } from '../../utils/http.js'
import { buildProfile } from './profile.js'

const studioSpec = z.strictObject({ spec: FabricSpec }).superRefine(({ spec }, context) => {
  const issue = (path, message) => context.addIssue({ code: 'custom', path: ['spec', ...path], message })
  if (spec.composition.some(row => row.pct <= 0)) issue(['composition'], 'Use strictly positive fiber percentages.')
  if (spec.pattern.scale < 0.25 || spec.pattern.scale > 4) issue(['pattern', 'scale'], 'Use a scale between 0.25 and 4.')
  if (spec.pattern.repeat > 16) issue(['pattern', 'repeat'], 'Use at most 16 repeats.')
  if (spec.targetGsm !== null && spec.targetGsm > 6000) issue(['targetGsm'], 'Use at most 6000 g/m².')
})

const libraryModule = new URL('../discovery/services/library.js', import.meta.url).href
async function readStudioLibrary() {
  const { getLibrary } = await import(libraryModule).catch(error => {
    if (error.code === 'ERR_MODULE_NOT_FOUND' && error.url === libraryModule) {
      throw new ApiError(503, 'FEATURE_UNAVAILABLE', 'The Textile Library is pending platform integration.')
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
      const { spec } = studioSpec.parse(req.body)
      const library = await readLibrary()
      const permitted = new Set(library.fibers
        .filter(row => row.sources.some(source => source.rights === 'allowed')).map(row => row.id))
      const missing = spec.composition.filter(row => !permitted.has(row.fiberId)).map(row => row.fiberId)
      if (missing.length) throw new ApiError(422, 'FIBER_UNAVAILABLE', 'A fiber is absent from the permitted Textile Library.', { fiberIds: missing })
      ok(res, project(spec, library))
    }
  }
  router.post('/material/validate', authorize, limited, service(spec => ({ spec })))
  router.post('/material/profile', authorize, limited, service(buildProfile))
  return router
}

export default makeMaterialRouter()
