import mongoose from 'mongoose'

const { Schema } = mongoose
const user = new Schema({
  email: { type: String, unique: true, required: true },
  passwordHash: { type: String, required: true, select: false },
  archiveEpoch: { type: Number, default: 0 },
  role: { type: String, enum: ['user', 'admin'], default: 'user' },
}, { timestamps: true, versionKey: false })

const session = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  tokenHash: { type: String, unique: true, required: true },
  expiresAt: { type: Date, expires: 0, required: true },
}, { versionKey: false })

export const UserModel = mongoose.model('User', user)
export const SessionModel = mongoose.model('Session', session)
