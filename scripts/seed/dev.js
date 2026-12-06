import mongoose from 'mongoose'
import { config } from '../../server/src/config/env.js'
import { connectDb } from '../../server/src/config/db.js'

const settings = config()
if (settings.production || !/\/waldorf_dev(?:\?|$)/.test(settings.mongoUri)) throw new Error('Requires waldorf_dev.')
try {
  await connectDb(settings.mongoUri)
  console.log('Development replica set ready. The foundation has no data to seed.')
} finally {
  await mongoose.disconnect()
}
