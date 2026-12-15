import { parseArgs } from 'node:util'
import mongoose from 'mongoose'
import { config } from '../../server/src/config/env.js'
import { connectDb } from '../../server/src/config/db.js'
import { initializeGateway } from '../../server/src/services/data/index.js'

const { values } = parseArgs({ options: { 'retire-legacy-index': { type: 'boolean' } } })
try {
  await connectDb(config().mongoUri, { autoIndex: false, autoCreate: false })
  console.log(JSON.stringify(await initializeGateway({ retireLegacy: values['retire-legacy-index'] === true })))
} finally {
  await mongoose.disconnect()
}
