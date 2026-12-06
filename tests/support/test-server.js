import mongoose from 'mongoose'
import { createApp } from '../../server/src/app.js'
import { connectDb } from '../../server/src/config/db.js'
import { SessionModel, UserModel } from '../../server/src/modules/platform/models/auth.js'
import { startReplicaSet } from './repl.js'

const repl = await startReplicaSet()
await connectDb(repl.getUri('waldorf_browser_test'))
await Promise.all([UserModel.init(), SessionModel.init()])
const listener = createApp().listen(3000, '127.0.0.1')
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => listener.close(async () => {
    await mongoose.disconnect()
    await repl.stop()
  }))
}
