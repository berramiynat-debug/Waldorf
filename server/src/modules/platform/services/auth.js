import { createHash, randomBytes } from 'node:crypto'
import bcrypt from 'bcryptjs'
import { AuthResult, Credentials, User } from '@waldorf/contracts'
import { SessionModel, UserModel } from '../models/auth.js'
import { ApiError } from '../../../utils/http.js'

const rounds = 12
const missingAccountHash = bcrypt.hash(randomBytes(32).toString('hex'), rounds)
export const unauthorized = () => new ApiError(401, 'UNAUTHORIZED', 'A valid session is required.')
export const tokenHash = token => createHash('sha256').update(token).digest('hex')
export const userDto = user => User.parse({ id: String(user._id), email: user.email, role: user.role })

async function issueSession(user) {
  const token = randomBytes(32).toString('hex')
  const expiresAt = new Date(Date.now() + 8 * 60 * 60 * 1000)
  await SessionModel.create({ userId: user._id, tokenHash: tokenHash(token), expiresAt })
  return AuthResult.parse({ user: userDto(user), token, expiresAt: expiresAt.toISOString() })
}

export async function register(input) {
  const { email, password } = Credentials.parse(input)
  const passwordHash = await bcrypt.hash(password, rounds)
  let user
  try {
    user = await UserModel.create({ email, passwordHash })
  } catch (error) {
    if (error.code === 11000) throw new ApiError(409, 'EMAIL_EXISTS', 'An account already uses this email.')
    throw error
  }
  return issueSession(user)
}

export async function login(input) {
  const { email, password } = Credentials.parse(input)
  const user = await UserModel.findOne({ email }).select('+passwordHash').lean()
  const valid = await bcrypt.compare(password, user?.passwordHash ?? await missingAccountHash)
  if (!user || !valid) throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.')
  return issueSession(user)
}
