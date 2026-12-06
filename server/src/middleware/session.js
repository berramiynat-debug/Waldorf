import { SessionToken } from '@waldorf/contracts'
import { SessionModel, UserModel } from '../modules/platform/models/auth.js'
import { tokenHash, unauthorized, userDto } from '../modules/platform/services/auth.js'
import { ApiError } from '../utils/http.js'

export async function requireAuth(req, res, next) {
  const match = /^Bearer (\S+)$/i.exec(req.get('authorization') ?? '')
  const sessionToken = SessionToken.safeParse(match?.[1])
  if (!sessionToken.success) throw unauthorized()
  const hash = tokenHash(sessionToken.data)
  const session = await SessionModel.findOne({ tokenHash: hash, expiresAt: { $gt: new Date() } }).lean()
  if (!session) throw unauthorized()
  const user = await UserModel.findById(session.userId).lean()
  if (!user) throw unauthorized()
  req.context = { ...req.context, userId: String(user._id), role: user.role }
  res.locals.user = userDto(user)
  res.locals.sessionHash = hash
  next()
}

export function requireAdmin(req, _res, next) {
  if (req.context.role !== 'admin') throw new ApiError(403, 'FORBIDDEN', 'Administrator access is required.')
  next()
}

export function requireOwner(ctx) {
  if (!ctx?.userId) throw unauthorized()
  return ctx.userId
}
