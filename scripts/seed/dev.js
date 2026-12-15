import mongoose from 'mongoose'
import { config } from '../../server/src/config/env.js'
import { connectDb } from '../../server/src/config/db.js'
import { seedLibrary } from '../../server/src/modules/discovery/services/library.js'

const settings = config()
if (settings.production || !/\/waldorf_dev(?:\?|$)/.test(settings.mongoUri)) throw new Error('Requires waldorf_dev.')
try {
  await connectDb(settings.mongoUri)
  console.log(JSON.stringify(await seedLibrary()))
} finally {
  await mongoose.disconnect()
}
