import mongoose from 'mongoose'
import { CatalogImport } from '@waldorf/contracts'
import { ApiError } from '../../../utils/http.js'
import { saveCatalog } from '../models/product.js'
import { hosts, normalizeProduct } from './normalize.js'

const actor = 'sian.agency~inditex-product-scraper'
const apifyApi = 'https://api.apify.com/v2/actors/' + actor
const reefApi = 'https://api.reefapi.com/zara/v1'
const blocked = message => new ApiError(503, 'CATALOG_DISABLED', message)
const upstream = () => new ApiError(503, 'CATALOG_UPSTREAM', 'The catalog provider is temporarily unavailable.')
const quota = () => new ApiError(429, 'CATALOG_QUOTA', 'Catalog quota reached. Review the provider account before another import.')
const attemptSchema = new mongoose.Schema({ _id: String, expiresAt: { type: Date, expires: 0 } }, { versionKey: false })
export const CatalogAttempt = mongoose.model('CatalogAttempt', attemptSchema)

async function boundedJson(response) {
  const limit = 5 * 1024 * 1024
  if (!response.body || Number(response.headers.get('content-length')) > limit) throw upstream()
  const reader = response.body.getReader()
  const chunks = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.length
      if (size > limit) throw upstream()
      chunks.push(value)
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } finally {
    await reader.cancel().catch(() => {})
  }
}

export async function providerJson(url, options = {}, fetcher = fetch) {
  const { signal, token, body, timeout = 8000, reef = false } = options
  const headers = { accept: 'application/json' }
  if (token) headers[reef ? 'x-api-key' : 'authorization'] = reef ? token : 'Bearer ' + token
  if (body) headers['content-type'] = 'application/json'
  for (let attempt = 0; attempt < (body ? 1 : 2); attempt += 1) {
    try {
      const timeoutSignal = AbortSignal.timeout(timeout)
      const response = await fetcher(url, { headers, method: body ? 'POST' : 'GET', redirect: 'error',
        body: body ? JSON.stringify(body) : undefined, signal: signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal })
      if (response.status === 429 || response.status === 402) throw quota()
      if (!response.ok) {
        await response.body?.cancel().catch(() => {})
        if (response.status >= 500 && !body && attempt === 0) continue
        throw upstream()
      }
      return await boundedJson(response)
    } catch (error) {
      if (error instanceof ApiError || signal?.aborted || body || attempt > 0) {
        if (error instanceof ApiError) throw error
        throw upstream()
      }
    }
  }
  throw upstream()
}

export function approvedInput(build, pinned, input) {
  const model = build?.actorDefinition?.input
  if (build?.buildNumber !== pinned || !model || model.type !== 'object') return false
  const props = model.properties ?? {}
  return Object.keys(input).every(key => {
    const rule = props[key]
    const value = input[key]
    if (!rule) return false
    if (typeof value === 'string') return rule.type === 'string' && (!rule.enum || rule.enum.includes(value))
    if (typeof value === 'boolean') return rule.type === 'boolean'
    if (Array.isArray(value)) return rule.type === 'array' && value.every(item => typeof item === 'string' &&
      (!rule.items?.enum || rule.items.enum.includes(item)))
    return rule.type === 'integer' && Number.isInteger(value) && value >= (rule.minimum ?? 0) && value <= (rule.maximum ?? 20)
  }) && (model.required ?? []).every(key => Object.hasOwn(input, key))
}

function apifyProvider({ env, market, brand, limit, signal }) {
  const token = env.APIFY_TOKEN
  const pinned = env.CATALOG_APIFY_BUILD
  const cost = Number(env.CATALOG_MAX_TOTAL_CHARGE_USD)
  if (!token || !/^\d+\.\d+\.\d+$/.test(pinned ?? '') || !Number.isFinite(cost) || cost <= 0 || cost > 5) {
    throw blocked('The Apify account, pinned build or approved charge cap is missing.')
  }
  return async () => {
    const input = { brands: [brand], mode: 'overview', country: market, allCategories: true,
      maxItems: limit, fromSitemap: false, withSizes: true }
    const { data } = await providerJson(apifyApi + '/builds/default', { signal })
    if (!approvedInput(data, pinned, input)) throw blocked('The current Apify input schema or build needs review.')
    const params = new URLSearchParams({ build: pinned, timeout: '60', maxTotalChargeUsd: String(cost), maxItems: String(limit) })
    return providerJson(apifyApi + '/run-sync-get-dataset-items?' + params, { token, body: input, timeout: 70000, signal })
  }
}
function reefProvider({ env, market, brand, limit, signal }) {
  const token = env.REEF_API_KEY
  const query = env.CATALOG_REEF_QUERY?.trim()
  const cap = Number(env.CATALOG_REEF_MAX_CALLS)
  if (!token || !query || query.length > 80 || brand !== 'zara' || !Number.isInteger(cap) || cap < limit + 1 || cap > 21) {
    throw blocked('The Reef account, search term or approved call cap is missing.')
  }
  const options = { token, reef: true, signal, timeout: 12000 }
  return async () => {
    const listed = await providerJson(reefApi + '/search', { ...options, body: { query, market: market.toLowerCase(), max_results: limit } })
    const rows = Array.isArray(listed?.data) ? listed.data : listed?.data?.products
    if (!Array.isArray(rows)) throw upstream()
    const candidates = rows.filter(row => /^\d{1,18}$/.test(String(row.product_id ?? ''))).slice(0, limit)
    const output = []
    for (const row of candidates) {
      const result = await providerJson(reefApi + '/product_detail', { ...options,
        body: { product_id: String(row.product_id), market: market.toLowerCase(), include_composition: true, find_market: false } })
      output.push({ ...row, ...result.data })
    }
    return output
  }
}

export async function importCatalog(input, { signal, env = process.env } = {}) {
  const { market, limit, brand: requestedBrand } = CatalogImport.parse(input)
  const brand = requestedBrand.toLowerCase()
  if (market !== 'TR' || !Object.hasOwn(hosts, brand) || (brand !== 'zara' && brand !== env.CATALOG_APPROVED_SECOND_BRAND)) {
    throw new ApiError(422, 'CATALOG_SCOPE', 'The verified pilot scope is Zara in Türkiye.')
  }
  const provider = env.CATALOG_PROVIDER
  const rightsReference = env.CATALOG_RIGHTS_REFERENCE?.trim()
  const hours = Number(env.CATALOG_RETENTION_HOURS)
  if (!['apify', 'reef'].includes(provider) || !rightsReference || rightsReference.length > 120 ||
      !Number.isInteger(hours) || hours < 1 || hours > 2160) throw blocked('Verified catalog rights or provider access are missing.')
  const options = { env, market, brand, limit, signal }
  const fetchProducts = provider === 'apify' ? apifyProvider(options) : reefProvider(options)
  const date = new Date().toISOString().slice(0, 10)
  try {
    await CatalogAttempt.create({ _id: 'catalog:' + date, expiresAt: new Date(Date.now() + 48 * 3600000) })
  } catch (error) {
    if (error.code === 11000) throw quota()
    throw error
  }
  const inputRows = await fetchProducts()
  if (!Array.isArray(inputRows)) throw upstream()
  const context = { provider, brand, market, rightsReference, fetchedAt: new Date().toISOString() }
  const rows = inputRows.slice(0, limit).map(row => normalizeProduct(row, context)).filter(Boolean)
  const imported = await saveCatalog(rows, hours)
  if (!imported) throw new ApiError(503, 'CATALOG_EMPTY', 'The provider returned no records that met the catalog contract.')
  return { imported, received: Math.min(inputRows.length, limit), normalized: rows.length, provider, fetchedAt: context.fetchedAt }
}
