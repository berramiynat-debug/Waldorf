import { ApiError } from '../../../utils/http.js'
import { requestJson } from '../../../services/data/http.js'
import { allowOutbound, integer } from '../../../services/data/policy.js'
import { reserveBudget } from '../../../services/data/budget.js'
import { hosts } from './normalize.js'

const actor = 'sian.agency~inditex-product-scraper'
const apifyApi = 'https://api.apify.com/v2/actors/' + actor
const reefApi = 'https://api.reefapi.com/zara/v1'
const blocked = message => new ApiError(503, 'CATALOG_DISABLED', message)
const upstream = () => new ApiError(503, 'CATALOG_UPSTREAM', 'The catalog provider is temporarily unavailable.')
export function providerJson(url, options = {}, fetcher = fetch) {
  const { token, reef = false, ...rest } = options
  const headers = token ? { [reef ? 'x-api-key' : 'authorization']: reef ? token : 'Bearer ' + token } : undefined
  return requestJson(url, { ...rest, headers, fetcher, code: 'CATALOG' })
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

function apifyProvider({ env, market, brand, limit, signal, ctx }) {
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
    const units = Math.ceil(cost * 1_000_000)
    await reserveBudget({ provider: 'apify', units, unit: 'micro-usd',
      limit: integer(env, 'APIFY_DAILY_BUDGET_MICRO_USD', 0, 100_000_000, 0),
      monthlyLimit: integer(env, 'APIFY_MONTHLY_BUDGET_MICRO_USD', 0, 500_000_000, 0),
    }, ctx)
    return providerJson(apifyApi + '/run-sync-get-dataset-items?' + params, { token, body: input, timeout: 70000, signal })
  }
}
function reefProvider({ env, market, brand, limit, signal, ctx }) {
  const token = env.REEF_API_KEY
  const query = env.CATALOG_REEF_QUERY?.trim()
  const cap = Number(env.CATALOG_REEF_MAX_CALLS)
  if (!token || !query || query.length > 80 || brand !== 'zara' || !Number.isInteger(cap) || cap < limit + 1 || cap > 21) {
    throw blocked('The Reef account, search term or approved call cap is missing.')
  }
  const credits = integer(env, 'CATALOG_REEF_MAX_CREDITS', 0, 500, 0)
  const creditsPerRequest = integer(env, 'CATALOG_REEF_CREDITS_PER_CALL_CAP', 0, 50, 0)
  if (!creditsPerRequest || creditsPerRequest * (limit + 1) > credits) throw blocked('Review the Reef credit ceiling.')
  const totalTimeout = AbortSignal.timeout(90000)
  const options = { token, reef: true, signal: signal ? AbortSignal.any([signal, totalTimeout]) : totalTimeout, timeout: 12000 }
  return async () => {
    await reserveBudget({ provider: 'reef', unit: 'credits', units: creditsPerRequest * (limit + 1),
      limit: integer(env, 'REEF_DAILY_CREDITS', 0, 5000, 0),
      monthlyLimit: integer(env, 'REEF_MONTHLY_CREDITS', 0, 50000, 0),
    }, ctx)
    const listed = await providerJson(reefApi + '/search', { ...options, body: { query, market: market.toLowerCase(), max_results: limit } })
    const rows = Array.isArray(listed?.data) ? listed.data : listed?.data?.products
    if (!Array.isArray(rows)) throw upstream()
    const candidates = rows.filter(row => /^\d{1,18}$/.test(String(row?.product_id ?? ''))).slice(0, limit)
    const output = []
    for (const row of candidates) {
      const result = await providerJson(reefApi + '/product_detail', { ...options,
        body: { product_id: String(row.product_id), market: market.toLowerCase(), include_composition: true, find_market: false } })
      output.push({ ...row, ...result.data })
    }
    return output
  }
}


export function prepareCatalogProvider(provider, options) {
  const { env, brand, market } = options
  allowOutbound(env, true)
  if (market !== 'TR' || !Object.hasOwn(hosts, brand) || (brand !== 'zara' && brand !== env.CATALOG_APPROVED_SECOND_BRAND)) {
    throw new ApiError(422, 'CATALOG_SCOPE', 'The verified pilot scope is Zara in Türkiye.')
  }
  if (provider === 'apify') return apifyProvider(options)
  if (provider === 'reef') return reefProvider(options)
  throw blocked('No approved live ingestion adapter is configured.')
}
