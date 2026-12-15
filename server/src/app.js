import { randomUUID } from 'node:crypto'
import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import mongoose from 'mongoose'
import { config } from './config/env.js'
import { capped } from './middleware/rates.js'
import { apiError, ApiError, notFound, ok } from './utils/http.js'
import platform from './modules/platform/index.js'
import material from './modules/material/index.js'
import discovery, { catalogImport } from './modules/discovery/index.js'
import scent from './modules/scent-ai/index.js'
import forensics from './modules/forensics/index.js'
import climate from './modules/climate/index.js'

export function createApp(settings = config()) {
  const app = express()
  app.disable('x-powered-by')
  app.set('trust proxy', settings.trustProxy)
  app.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  })
  app.use((req, res, next) => {
    req.context = { requestId: randomUUID() }
    res.set('X-Request-Id', req.context.requestId)
    next()
  })
  app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'none'"] } },
    strictTransportSecurity: settings.production ? undefined : false }))
  app.use(cors({
    origin(origin, callback) {
      if (!origin || settings.origins.includes(origin)) return callback(null, Boolean(origin))
      callback(new ApiError(403, 'ORIGIN_FORBIDDEN', 'This origin is not allowed.'))
    },
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    exposedHeaders: ['X-Request-Id', 'Retry-After'],
  }))
  app.use('/api/v1', capped(240))
  app.use((req, _res, next) => {
    if (['POST', 'PATCH'].includes(req.method) && req.headers['content-length'] !== '0' &&
        (req.headers['content-length'] || req.headers['transfer-encoding']) && !req.is('application/json')) {
      throw new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Send application/json.')
    }
    next()
  })
  app.use('/api/v1', catalogImport)
  app.use('/api/v1/dorota', express.json({ limit: '3mb' }))
  app.use('/api/v1', express.json({ limit: '256kb' }))
  app.get('/api/v1/health', async (_req, res) => {
    try {
      if (mongoose.connection.readyState !== 1) throw new Error('Disconnected')
      await mongoose.connection.db.command({ ping: 1 }, { timeoutMS: 1500 })
    } catch {
      throw new ApiError(503, 'DB_UNAVAILABLE', 'The database is not reachable.')
    }
    ok(res, { status: 'ok', db: 'up' })
  })
  app.use('/api/v1', platform, material, discovery, scent, forensics, climate)
  app.use(() => { throw notFound() })
  app.use(apiError)
  return app
}
