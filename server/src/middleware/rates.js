import { rateLimit } from 'express-rate-limit'
import { ApiError } from '../utils/http.js'

export function capped(limit, windowMs = 60_000) {
  return rateLimit({
    limit, windowMs, standardHeaders: 'draft-8', legacyHeaders: false,
    handler: (_req, _res, next) => next(new ApiError(429, 'RATE_LIMIT', 'Too many requests. Try again shortly.')),
  })
}
