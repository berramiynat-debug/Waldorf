import { existsSync } from 'node:fs'
import mongoose from 'mongoose'
import { createApp } from '../../server/src/app.js'
import { connectDb } from '../../server/src/config/db.js'
import { SessionModel, UserModel } from '../../server/src/modules/platform/models/auth.js'
import { archiveModels } from '../../server/src/modules/platform/models/archive.js'
import { ProductModel } from '../../server/src/modules/discovery/models/product.js'
import { seedLibrary } from '../../server/src/modules/discovery/services/library.js'
import { startReplicaSet } from './repl.js'
import { productData, productEvidence } from './specs.js'

// This disposable database may hold travel plans, so the passport link can be tested end to end.
process.env.CLIMATE_PLAN_STORAGE = 'enabled'
const repl = await startReplicaSet()
await connectDb(repl.getUri('waldorf_browser_test'))
await Promise.all([UserModel, SessionModel, ProductModel, ...archiveModels].map(model => model.init()))
const fixture = productData()
const knittingDoi = '10.17632/vs2vjzkw5h.1'
const ribId = 'knitting-sample-v1:' + '1'.repeat(64)
await Promise.all([
  seedLibrary(),
  ProductModel.create({ ...fixture, ...productEvidence(fixture.externalId) }),
  ProductModel.create({ ...fixture, ...productEvidence('gb-fixture'), externalId: 'gb-fixture', market: 'GB',
    name: 'Test-only UK jacket', source: { ...fixture.source, externalId: 'gb-fixture' } }),
  mongoose.connection.db.collection('knitting_samples_normalized_v1').insertMany([
    { _id: ribId, sourceDoi: knittingDoi, construction: 'rib', constructionLabel: 'Rib', gsm: 180, fiberIds: ['cotton'] },
    { _id: 'knitting-sample-v1:' + '2'.repeat(64), sourceDoi: knittingDoi,
      construction: 'mesh', constructionLabel: 'Mesh', gsm: 230, fiberIds: ['polyester'] },
  ]),
  mongoose.connection.db.collection('knitting_compositions_mendeley_v1').insertOne({
    _id: ribId, sourceDoi: knittingDoi, compositionPercentages: [{ fiberId: 'cotton', pct: 100 }],
  }),
])
// Load the owner fixture only into the disposable browser database.
const profileFixture = new URL('../../server/src/modules/forensics/tests/profile.fixture.js', import.meta.url)
if (existsSync(profileFixture)) {
  const { IGNOU_PROFILE } = await import(profileFixture.href)
  await mongoose.connection.db.collection('sourceManifests').insertOne({ inspectionProfile: IGNOU_PROFILE })
}
const listener = createApp().listen(3000, '127.0.0.1')
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => listener.close(async () => {
    await mongoose.disconnect()
    await repl.stop()
  }))
}
