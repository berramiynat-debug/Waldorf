import { createHash } from 'node:crypto'
import { ApiError } from '../../utils/http.js'

export const digest = value => createHash('sha256').update(value).digest('hex')
export const enabled = (env, name) => env[name] === 'true'
export function integer(env, name, fallback, maximum, minimum = 1) {
  const value = env[name] === undefined || env[name] === '' ? fallback : Number(env[name])
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new ApiError(503, 'PROVIDER_CONFIGURATION', 'Invalid configuration for ' + name + '.')
  }
  return value
}

export function requireAdminContext(ctx) {
  if (!ctx?.userId) throw new ApiError(401, 'UNAUTHORIZED', 'A valid operator is required.')
  if (ctx.role !== 'admin') throw new ApiError(403, 'FORBIDDEN', 'Administrator access is required.')
}

export function allowOutbound(env, paid = false) {
  if (!enabled(env, 'EXTERNAL_REQUESTS_ENABLED') || (paid && !enabled(env, 'PROVIDER_PAID_ENABLED'))) {
    throw new ApiError(503, 'PROVIDER_DISABLED', 'External requests for this provider are disabled.')
  }
}

export const maxImportRecords = env => integer(env, 'MAX_IMPORT_RECORDS', 1300, 5000)
export const catalogueDisabled = message => new ApiError(503, 'CATALOG_DISABLED', message)

export function catalogPolicy(provider, env, { preview = false } = {}) {
  const rights = env.CATALOG_RIGHTS_REFERENCE?.trim()
  const attribution = env.CATALOG_ATTRIBUTION?.trim()
  const storage = env.CATALOG_STORAGE
  const permittedProvider = env.CATALOG_LICENSED_PROVIDER || env.CATALOG_PROVIDER
  if (!preview && !enabled(env, 'CATALOG_IMPORT_ENABLED')) throw catalogueDisabled('Catalogue imports are disabled.')
  if (!rights || rights.length > 120 || !attribution || attribution.length > 300 || provider !== permittedProvider ||
      !['persistent', 'cache'].includes(storage)) {
    throw catalogueDisabled('Verify the source attribution, publication rights and retention before import.')
  }
  return {
    rights, attribution, storage,
    retentionHours: storage === 'cache' ? integer(env, 'CATALOG_RETENTION_HOURS', 0, 2160) : null,
    productHosts: exactHosts(env.CATALOG_PRODUCT_HOSTS), imageHosts: exactHosts(env.CATALOG_IMAGE_HOSTS),
    stockAllowed: enabled(env, 'CATALOG_STOCK_ALLOWED'),
  }
}

function exactHosts(value) {
  return (value ?? '').split(',').map(host => host.trim().toLowerCase()).filter(host =>
    /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(host) &&
      !host.endsWith('.local') && !host.endsWith('.internal'))
}

export function permittedUrl(value, hosts) {
  if (typeof value !== 'string' || value.length > 1500) return null
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.username || url.password || url.port || !hosts.includes(url.hostname)) return null
    url.hash = ''
    return url.href
  } catch { return null }
}
