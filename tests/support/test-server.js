import mongoose from 'mongoose'
import { createApp } from '../../server/src/app.js'
import { connectDb } from '../../server/src/config/db.js'
import { SessionModel, UserModel } from '../../server/src/modules/platform/models/auth.js'
import { archiveModels } from '../../server/src/modules/platform/models/archive.js'
import { ProductModel, saveCatalog } from '../../server/src/modules/discovery/models/product.js'
import { seedLibrary } from '../../server/src/modules/discovery/services/library.js'
import { startReplicaSet } from './repl.js'
import { productData } from './specs.js'

const repl = await startReplicaSet()
await connectDb(repl.getUri('waldorf_browser_test'))
await Promise.all([UserModel, SessionModel, ProductModel, ...archiveModels].map(model => model.init()))
await Promise.all([seedLibrary(), saveCatalog([productData()], 1)])
const listener = createApp().listen(3000, '127.0.0.1')
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => listener.close(async () => {
    await mongoose.disconnect()
    await repl.stop()
  }))
}
