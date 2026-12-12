import { z } from 'zod'
import { ok } from '../../../utils/http.js'
import * as designs from '../services/designs.js'
import { collections, looks } from '../services/looks.js'

const archiveList = service => async (req, res) => {
  const { data, meta } = await service(req.query, req.context)
  ok(res, data, 200, meta)
}

export function collectionRoutes(router, path, service) {
  router.get(path, archiveList(service.list))
  router.post(path, async (req, res) => ok(res, await service.create(req.body, req.context), 201))
  router.get(path + '/:id', async (req, res) => ok(res, await service.get(req.params.id, req.context)))
  router.patch(path + '/:id', async (req, res) => ok(res, await service.patch(req.params.id, req.body, req.context)))
  router.delete(path + '/:id', async (req, res) => {
    await service.remove(req.params.id, req.context)
    res.status(204).end()
  })
}

export function installArchive(router) {
  router.get('/designs', archiveList(designs.listDesigns))
  router.post('/designs', async (req, res) => ok(res, await designs.createDesign(req.body, req.context), 201))
  router.get('/designs/:id', async (req, res) => ok(res, await designs.getDesign(req.params.id, req.context)))
  router.patch('/designs/:id', async (req, res) => ok(res, await designs.updateDesign(req.params.id, req.body, req.context)))
  router.delete('/designs/:id', async (req, res) => {
    const { expectedVersion } = z.strictObject({ expectedVersion: z.coerce.number().int().min(1) }).parse(req.query)
    await designs.deleteDesign(req.params.id, expectedVersion, req.context)
    res.status(204).end()
  })
  router.get('/designs/:id/revisions', async (req, res) => {
    const { data, meta } = await designs.listRevisions(req.params.id, req.query, req.context)
    ok(res, data, 200, meta)
  })
  router.post('/designs/:id/restore', async (req, res) =>
    ok(res, await designs.restoreDesign(req.params.id, req.body, req.context)))
  router.get('/revisions/:id', async (req, res) => ok(res, await designs.getRevision(req.params.id, req.context)))
  collectionRoutes(router, '/looks', looks)
  collectionRoutes(router, '/collections', collections)
}
