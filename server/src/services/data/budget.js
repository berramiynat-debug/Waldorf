import mongoose from 'mongoose'
import { ProviderUsage } from './models.js'
import { ApiError } from '../../utils/http.js'

const allowedProviders = new Set(['apify', 'reef', 'open-meteo', 'gemini'])
const allowedUnits = new Set(['requests', 'tokens', 'micro-usd', 'credits'])
const quota = () => new ApiError(429, 'PROVIDER_BUDGET', 'The configured provider budget is exhausted.')

function windowKey(mode, now) {
  const date = now.toISOString()
  if (mode === 'month') return date.slice(0, 7)
  if (mode === 'day') return date.slice(0, 10)
  if (mode === 'hour') return date.slice(0, 13)
  if (mode === 'minute') return date.slice(0, 16)
  throw new Error('Invalid provider budget window.')
}

export async function reserveBudget({ provider, units, window = 'day', unit = 'requests', limit,
  userLimit, monthlyLimit, now = new Date(), additionalWindows = [] }, ctx = {}) {
  if (!allowedProviders.has(provider) || !allowedUnits.has(unit) ||
      !Number.isSafeInteger(units) || units < 1) throw new Error('Invalid provider budget reservation.')
  if (userLimit !== undefined && !ctx.userId) throw new ApiError(401, 'UNAUTHORIZED', 'An authenticated requester is required.')
  const rules = [{ window, limit, scope: 'global' }]
  if (userLimit !== undefined) rules.push({ window, limit: userLimit, scope: 'user:' + ctx.userId })
  if (monthlyLimit !== undefined) rules.push({ window: 'month', limit: monthlyLimit, scope: 'global' })
  for (const rule of additionalWindows) rules.push({ ...rule, scope: 'global' })
  const counters = rules.map(rule => ({
    ...rule, window: windowKey(rule.window, now),
    _id: [provider, unit, rule.scope, rule.window, windowKey(rule.window, now)].join('|'),
  })).sort((a, b) => a._id.localeCompare(b._id))
  if (new Set(counters.map(item => item._id)).size !== counters.length) throw new Error('Duplicate budget rules.')
  if (counters.some(item => !Number.isSafeInteger(item.limit) || item.limit < units)) throw quota()
  const expiresAt = new Date(now.getTime() + 62 * 86400000)
  await ProviderUsage.bulkWrite(counters.map(item => ({
    updateOne: { filter: { _id: item._id }, upsert: true, update: { $setOnInsert: {
      provider, unit, scope: item.scope, window: item.window, expiresAt, reserved: 0, observed: 0,
    } } },
  })), { ordered: false }).catch(error => { if (error.code !== 11000) throw error })
  await mongoose.connection.transaction(async session => {
    for (const item of counters) {
      const result = await ProviderUsage.updateOne({ _id: item._id, reserved: { $lte: item.limit - units } },
        { $inc: { reserved: units }, $set: { limit: item.limit } }, { session })
      if (result.matchedCount !== 1) throw quota()
    }
  })
  return { allowed: true, units, keys: counters.map(item => item._id) }
}

export async function observeBudget(receipt, actual) {
  if (!Number.isSafeInteger(actual) || actual < 0) return
  const excess = Math.max(0, actual - receipt.units)
  await ProviderUsage.updateMany({ _id: { $in: receipt.keys } }, { $inc: { observed: actual, reserved: excess } })
}
