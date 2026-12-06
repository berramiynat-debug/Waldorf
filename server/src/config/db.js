import mongoose from 'mongoose'

export async function connectDb(uri, options = {}) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 7000, ...options })
  try {
    const { setName } = await mongoose.connection.db.admin().command({ hello: 1 })
    if (!setName) throw new Error('Waldorf requires a MongoDB replica set.')
    return mongoose.connection
  } catch (error) {
    await mongoose.disconnect()
    throw error
  }
}
