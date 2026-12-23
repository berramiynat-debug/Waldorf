// Upstream ports owned by other modules. Each resolves lazily from the real owner module so this branch
// works on the reviewed baseline and binds to the real implementation after the owner's PR merges.
// Missing owners surface an explicit 503 FEATURE_UNAVAILABLE with `pending_integration`, never fake data.
import { fileURLToPath } from 'node:url'
import { ApiError } from '../../utils/http.js'

const modules = {
  weather: new URL('../../services/data/weather.js', import.meta.url).href,
  catalog: new URL('../../services/data/index.js', import.meta.url).href,
  designs: new URL('../platform/services/designs.js', import.meta.url).href,
  looks: new URL('../platform/services/looks.js', import.meta.url).href,
}

export const PORT_OWNERS = Object.freeze({
  getWeather: 'Berra', readProducts: 'Berra', getProduct: 'Berra', listDesigns: 'Berra', getDesign: 'Berra', listLooks: 'Berra',
})
const labels = {
  getWeather: 'The shared weather gateway', readProducts: 'The catalogue read service', getProduct: 'The catalogue read service',
  listDesigns: 'Saved designs', getDesign: 'Saved designs', listLooks: 'The Wardrobe look list',
}

const plural = new Set(['listDesigns', 'getDesign'])

export function pendingIntegration(port) {
  return new ApiError(503, 'FEATURE_UNAVAILABLE', `${labels[port]} ${plural.has(port) ? 'are' : 'is'} not available right now.`,
    { port, owner: PORT_OWNERS[port], status: 'pending_integration' })
}

/** True only when the owner's module file itself is absent (Node sets `url`; Vitest names it in the message). */
export function isMissingModule(error, url) {
  if (error?.code !== 'ERR_MODULE_NOT_FOUND') return false
  if (error.url) return error.url === url
  const message = String(error.message ?? '')
  const path = fileURLToPath(url)
  const quoted = message.match(/Cannot find module '([^']+)'/)?.[1]
  return quoted !== undefined && [url, path, path.replaceAll('\\', '/')].includes(quoted)
}

const cache = new Map()
function load(key) {
  if (!cache.has(key)) {
    const url = modules[key]
    cache.set(key, import(url).catch(error => {
      // Only a missing owner file means "pending". Any other failure is a real defect and propagates.
      if (isMissingModule(error, url)) return null
      throw error
    }))
  }
  return cache.get(key)
}

const resolvers = {
  getWeather: async () => (await load('weather'))?.getWeather,
  readProducts: async () => (await load('catalog'))?.readProducts,
  getProduct: async () => (await load('catalog'))?.getProduct,
  listDesigns: async () => (await load('designs'))?.listDesigns,
  getDesign: async () => (await load('designs'))?.getDesign,
  listLooks: async () => {
    const mod = await load('looks')
    return typeof mod?.looks?.list === 'function' ? mod.looks.list.bind(mod.looks) : undefined
  },
}

let overrides = null
/**
 * Test-only injection point (synthetic fixture ports in tests and the isolated browser harness).
 * Production startup never calls it.
 */
export function configureClimatePorts(next) {
  overrides = next ? { ...next } : null
}

export async function resolvePort(name) {
  if (overrides && Object.hasOwn(overrides, name)) {
    const fn = overrides[name]
    if (typeof fn !== 'function') throw pendingIntegration(name)
    return fn
  }
  const fn = await resolvers[name]()
  if (typeof fn !== 'function') throw pendingIntegration(name)
  return fn
}

export async function portStatus() {
  const entries = await Promise.all(Object.keys(resolvers).map(async name => {
    try {
      await resolvePort(name)
      return [name, { status: 'available', owner: PORT_OWNERS[name] }]
    } catch (error) {
      if (error.code !== 'FEATURE_UNAVAILABLE') throw error
      return [name, { status: 'pending_integration', owner: PORT_OWNERS[name] }]
    }
  }))
  return Object.fromEntries(entries)
}
