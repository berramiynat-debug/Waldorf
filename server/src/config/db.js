import mongoose from 'mongoose'
import { ApiError } from '../utils/http.js'

export function requireDatabase(_req, _res, next) {
  if (mongoose.connection.readyState !== 1) {
    throw new ApiError(503, 'DB_UNAVAILABLE', 'The database is not reachable. Try again shortly.')
  }
  next()
}

export async function connectDb(uri, options = {}) {
  await mongoose.connect(uri, { bufferCommands: false, serverSelectionTimeoutMS: 7000, ...options })
  try {
    const { setName } = await mongoose.connection.db.admin().command({ hello: 1 })
    if (!setName) throw new Error('Waldorf requires a MongoDB replica set.')
    return mongoose.connection
  } catch (error) {
    await mongoose.disconnect()
    throw error
  }
}
