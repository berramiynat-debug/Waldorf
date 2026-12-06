import mongoose from 'mongoose'
import { createApp } from './app.js'
import { config } from './config/env.js'
import { connectDb } from './config/db.js'
import { UserModel, SessionModel } from './modules/platform/models/auth.js'
import { archiveModels } from './modules/platform/models/archive.js'
import { ProductModel } from './modules/discovery/models/product.js'
import { CatalogAttempt } from './modules/discovery/services/providers.js'

try {
  const settings = config()
  await connectDb(settings.mongoUri)
  await Promise.all([UserModel, SessionModel, ProductModel, CatalogAttempt, ...archiveModels].map(model => model.init()))
  const server = createApp(settings).listen(settings.port, () => console.log('Waldorf API listening on', settings.port))
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => server.close(() => { void mongoose.disconnect() }))
  }
} catch (error) {
  console.error('Startup failed. Check Mongo replica set and server configuration.', error.name)
  await mongoose.disconnect()
  process.exitCode = 1
}
