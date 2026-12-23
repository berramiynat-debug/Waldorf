const base = (import.meta.env.VITE_API_BASE_URL || '/api/v1').replace(/\/$/, '')
const sessionKey = 'waldorf.session.v1'

export function readSession() {
  try { return JSON.parse(sessionStorage.getItem(sessionKey)) }
  catch { return null }
}

export function writeSession(session) {
  if (session) sessionStorage.setItem(sessionKey, JSON.stringify(session))
  else sessionStorage.removeItem(sessionKey)
}

export class ApiError extends Error {
  constructor(status, body) {
    super(body?.message || 'The service is unavailable. Please try again.')
    this.status = status
    this.code = body?.code || 'REQUEST_FAILED'
    this.details = body?.details
    this.requestId = body?.requestId
  }
}

export async function apiEnvelope(path, { method = 'GET', body, signal, token = readSession()?.token } = {}) {
  if (!path.startsWith('/') || path.startsWith('//') || path.includes('\\')) throw new TypeError('Use an API-relative path.')
  const headers = { accept: 'application/json' }
  if (token) headers.authorization = 'Bearer ' + token
  if (body !== undefined) headers['content-type'] = 'application/json'
  const importing = method.toUpperCase() === 'POST' && /^\/catalog\/import\/?(?:[?#]|$)/.test(path)
  // One AI turn makes several provider calls, each with its own server deadline.
  const assisting = method.toUpperCase() === 'POST' && /^\/dorota\/?(?:[?#]|$)/.test(path)
  const deadline = AbortSignal.timeout(importing ? 120_000 : assisting ? 90_000 : 15_000)
  const combined = signal ? AbortSignal.any([signal, deadline]) : deadline
  try {
    const response = await fetch(base + path, {
      method, headers, signal: combined, body: body === undefined ? undefined : JSON.stringify(body),
    })
    const payload = response.status === 204 ? {} : await response.json().catch(error => {
      if (combined.aborted) throw error
      return null
    })
    if (!response.ok || !payload) throw new ApiError(response.status, payload?.error)
    return payload
  } catch (error) {
    if (signal?.aborted) throw error
    if (deadline.aborted) throw new ApiError(408, { code: 'REQUEST_TIMEOUT', message: 'The request timed out. Please try again.' })
    if (error instanceof ApiError) throw error
    throw new ApiError(0)
  }
}

export async function api(path, options) {
  return (await apiEnvelope(path, options)).data
}
