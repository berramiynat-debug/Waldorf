import { AsyncLocalStorage } from 'node:async_hooks'
import { ApiError } from '../../utils/http.js'

const requests = new AsyncLocalStorage()

export async function measureProviderRequests(run) {
  const counts = {}
  const data = await requests.run(counts, run)
  return { data, providerRequests: Object.values(counts).reduce((total, value) => total + value, 0), counts }
}

const providerHosts = new Set(['api.apify.com', 'api.reefapi.com', 'api.open-meteo.com',
  'geocoding-api.open-meteo.com', 'generativelanguage.googleapis.com'])

async function boundedJson(response, limit, unavailable) {
  if (!response.body || Number(response.headers.get('content-length')) > limit) throw unavailable()
  const reader = response.body.getReader()
  const chunks = []
  let bytes = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      bytes += value.length
      if (bytes > limit) throw unavailable()
      chunks.push(value)
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } finally {
    await reader.cancel().catch(() => {})
  }
}

export async function requestJson(input, options = {}) {
  const { body, headers, signal, timeout = 8000, beforeAttempt, fetcher = fetch,
    code = 'PROVIDER', limit = 5 * 1024 * 1024, retries = body === undefined ? 1 : 0 } = options
  const url = new URL(input)
  if (url.protocol !== 'https:' || url.port || url.username || url.password || !providerHosts.has(url.hostname)) {
    throw new ApiError(422, 'PROVIDER_URL', 'The provider endpoint is unsupported.')
  }
  const unavailable = () => new ApiError(503, code + '_UPSTREAM', 'The external provider is unavailable.')
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    if (signal?.aborted) throw unavailable()
    await beforeAttempt?.()
    try {
      const deadline = AbortSignal.timeout(timeout)
      const counts = requests.getStore()
      if (counts) counts[url.hostname] = (counts[url.hostname] ?? 0) + 1
      const response = await fetcher(url.href, {
        redirect: 'error', method: body === undefined ? 'GET' : 'POST',
        headers: { accept: 'application/json', ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
      })
      if (response.ok) return await boundedJson(response, limit, unavailable)
      await response.body?.cancel().catch(() => {})
      if (response.status === 429 || response.status === 402) {
        throw new ApiError(429, code + '_QUOTA', 'The external provider quota is exhausted.')
      }
      if (response.status < 500 || attempt === retries) throw unavailable()
    } catch (error) {
      if (error instanceof ApiError) throw error
      if (signal?.aborted || attempt === retries) throw unavailable()
    }
  }
  throw unavailable()
}
