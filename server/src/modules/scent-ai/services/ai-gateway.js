import { ApiError } from '../../../utils/http.js'
import { requireOwner } from '../../../middleware/session.js'

const TOOL_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/

let sharedGatewayPromise

function sharedGatewayModule() {
  if (!sharedGatewayPromise) {
    sharedGatewayPromise = import('../../../services/data/index.js').catch(() => null)
  }
  return sharedGatewayPromise
}

function integerEnv(env, name, fallback, min = 0, max = Number.MAX_SAFE_INTEGER) {
  const raw = env?.[name]
  if (raw === undefined || raw === null || raw === '') return fallback
  const value = Number(raw)
  if (!Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.trunc(value)))
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

function assertAiConfigured(env) {
  if (env?.AI_ENABLED !== 'true') {
    throw new ApiError(
      503,
      'AI_DISABLED',
      'Live AI is disabled. Use deterministic mode or direct catalog tools.',
    )
  }
  if (
    env?.PROVIDER_PAID_ENABLED === 'true' ||
    !env?.GEMINI_API_KEY ||
    !env?.GEMINI_MODEL ||
    env?.GEMINI_FREE_TIER_MODEL !== env?.GEMINI_MODEL
  ) {
    throw new ApiError(
      503,
      'AI_FREE_TIER_REQUIRED',
      'Live AI requires a verified free-tier model and API key.',
    )
  }
}

function assertExternalRequestsEnabled(env) {
  if (env?.EXTERNAL_REQUESTS_ENABLED !== 'true') {
    throw new ApiError(503, 'EXTERNAL_REQUESTS_DISABLED', 'Outbound external requests are disabled.')
  }
}

function gatewayUnavailableError() {
  return new ApiError(
    503,
    'AI_GATEWAY_UNAVAILABLE',
    'The shared AI gateway is unavailable in this build.',
  )
}

function cancelledError() {
  return new ApiError(499, 'REQUEST_CANCELLED', 'The request was cancelled.')
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function cloneJson(value, depth = 0) {
  if (depth > 12) return null
  if (value === null || value === undefined) return null
  if (typeof value === 'string') return value.slice(0, 16000)
  if (typeof value === 'number' || typeof value === 'boolean') return value
  if (Array.isArray(value)) return value.slice(0, 80).map(item => cloneJson(item, depth + 1))
  if (isPlainObject(value)) {
    const out = {}
    for (const [key, item] of Object.entries(value).slice(0, 120)) {
      if (key.startsWith('$') || key.includes('\0')) continue
      out[key] = cloneJson(item, depth + 1)
    }
    return out
  }
  return null
}

function normalizePart(part) {
  if (typeof part === 'string') return { text: part.slice(0, 16000) }
  if (!isPlainObject(part)) return null
  if (part.functionCall && typeof part.functionCall.name === 'string') {
    return {
      functionCall: {
        name: part.functionCall.name,
        args: isPlainObject(part.functionCall.args) ? cloneJson(part.functionCall.args) : {},
        ...(typeof part.functionCall.id === 'string' ? { id: part.functionCall.id.slice(0, 120) } : {}),
      },
      ...(typeof part.thoughtSignature === 'string' ? { thoughtSignature: part.thoughtSignature } : {}),
    }
  }
  if (part.functionResponse && typeof part.functionResponse.name === 'string') {
    const response = isPlainObject(part.functionResponse.response)
      ? cloneJson(part.functionResponse.response)
      : { result: cloneJson(part.functionResponse.response) }
    return {
      functionResponse: {
        name: part.functionResponse.name,
        response,
        ...(typeof part.functionResponse.id === 'string' ? { id: part.functionResponse.id.slice(0, 120) } : {}),
      },
    }
  }
  if (isPlainObject(part.inlineData)) {
    const mimeType = part.inlineData.mimeType
    const data = part.inlineData.data
    if (
      ['image/jpeg', 'image/png', 'image/webp'].includes(mimeType) &&
      typeof data === 'string' &&
      data.length <= 2_800_000 &&
      /^[A-Za-z0-9+/]+={0,2}$/.test(data)
    ) {
      return { inlineData: { mimeType, data } }
    }
    return null
  }
  if (typeof part.text === 'string') return { text: part.text.slice(0, 16000) }
  return null
}

function normalizeContents(rawContents) {
  const entries = typeof rawContents === 'string'
    ? [{ role: 'user', content: rawContents }]
    : Array.isArray(rawContents)
      ? rawContents
      : []
  const normalized = []
  for (const entry of entries.slice(-24)) {
    if (typeof entry === 'string') {
      normalized.push({ role: 'user', parts: [{ text: entry.slice(0, 16000) }] })
      continue
    }
    if (!isPlainObject(entry)) continue
    const role = entry.role === 'model' || entry.role === 'assistant' ? 'model' : 'user'
    let rawParts = []
    if (Array.isArray(entry.parts)) rawParts = entry.parts
    else if (typeof entry.content === 'string') rawParts = [{ text: entry.content }]
    else if (typeof entry.text === 'string') rawParts = [{ text: entry.text }]
    const parts = []
    for (const rawPart of rawParts.slice(0, 24)) {
      const part = normalizePart(rawPart)
      if (part) parts.push(part)
    }
    if (parts.length === 0) continue
    normalized.push({ role, parts: parts.slice(0, 16) })
  }
  return normalized
}

function normalizeTools(rawTools) {
  if (!Array.isArray(rawTools)) return []
  const tools = []
  for (const raw of rawTools.slice(0, 32)) {
    if (!isPlainObject(raw) || typeof raw.name !== 'string' || !TOOL_NAME.test(raw.name)) {
      throw new ApiError(422, 'AI_TOOL_INVALID', 'Tool declarations are invalid.')
    }
    const rawSchema = raw.parametersJsonSchema ?? raw.parameters ?? raw.inputSchema
    let schema = isPlainObject(rawSchema) ? cloneJson(rawSchema) : { type: 'object', properties: {} }
    if (isPlainObject(schema) && Object.hasOwn(schema, '$schema')) delete schema.$schema
    const description = typeof raw.description === 'string' && raw.description.trim()
      ? raw.description.trim().slice(0, 400)
      : `Allowlisted tool ${raw.name}.`
    tools.push({ name: raw.name, description, parametersJsonSchema: schema })
  }
  return tools
}

function normalizeRequest(rawInput, env) {
  const raw = isPlainObject(rawInput) ? rawInput : { input: String(rawInput ?? '') }
  if (raw.model !== undefined && raw.model !== null && raw.model !== '') {
    if (raw.model !== env.GEMINI_MODEL) {
      throw new ApiError(
        503,
        'AI_FREE_TIER_REQUIRED',
        'Live AI requires a verified free-tier model and API key.',
      )
    }
  }
  const purpose = ['dorota', 'readonly', 'mirror'].includes(raw.purpose) ? raw.purpose : 'dorota'
  const systemInstruction = typeof raw.systemInstruction === 'string'
    ? raw.systemInstruction.slice(0, 8000)
    : typeof raw.systemPrompt === 'string'
      ? raw.systemPrompt.slice(0, 8000)
      : ''
  const hasMessages = Array.isArray(raw.messages) && raw.messages.length > 0
  const rawContent = hasMessages
    ? raw.messages
    : raw.input !== undefined
      ? raw.input
      : raw.prompt !== undefined
        ? raw.prompt
        : raw.message !== undefined
          ? raw.message
          : ''
  const contents = normalizeContents(rawContent)
  if (contents.length === 0) {
    throw new ApiError(422, 'AI_INPUT_LIMIT', 'Provide a non-empty AI input.')
  }
  const hasInlineImage = contents.some(message =>
    message.parts.some(part => isPlainObject(part.inlineData)))
  const byteLength = Buffer.byteLength(JSON.stringify({ contents, systemInstruction }), 'utf8')
  if (byteLength > (hasInlineImage ? 2_850_000 : 65_536)) {
    throw new ApiError(422, 'AI_INPUT_LIMIT', 'The model context exceeds the byte limit.')
  }
  const tools = normalizeTools(raw.tools)
  const maxOutputTokens = clamp(
    integerEnv(
      { AI_MAX_OUTPUT_TOKENS: raw.maxOutputTokens ?? raw.limits?.outputTokens ?? env.AI_MAX_OUTPUT_TOKENS },
      'AI_MAX_OUTPUT_TOKENS',
      integerEnv(env, 'AI_MAX_OUTPUT_TOKENS', 600, 1, 8000),
      1,
      8000,
    ),
    1,
    8000,
  )
  const dataVersion = typeof raw.dataVersion === 'string'
    ? raw.dataVersion.slice(0, 120)
    : typeof raw.context?.dataVersion === 'string'
      ? raw.context.dataVersion.slice(0, 120)
      : null
  const callId = typeof raw.callId === 'string' && raw.callId.length > 0
    ? raw.callId.slice(0, 120)
    : null
  const cacheEligible = raw.cacheEligible !== false
  const consent = Boolean(raw.consent)
  const turn = Number.isInteger(raw.limits?.turn) ? raw.limits.turn : 1
  return {
    purpose,
    systemInstruction,
    contents,
    tools,
    maxOutputTokens,
    dataVersion,
    callId,
    cacheEligible,
    consent,
    turn,
  }
}

async function delegateToSharedGateway({ mod, env, request, ctx, signal }) {
  if (!mod) return null
  const run = typeof mod === 'function'
    ? mod
    : typeof mod.runAI === 'function'
      ? mod.runAI.bind(mod)
      : null
  if (!run) return null
  const tools = request.tools.slice(0, 12)
  const contents = request.contents.slice(-14).map(message => ({
    role: message.role,
    parts: message.parts.slice(0, 12),
  }))
  let input
  if (contents.length === 1 && contents[0].role === 'user' && contents[0].parts.length === 1 &&
      typeof contents[0].parts[0].text === 'string') {
    input = contents[0].parts[0].text
  } else {
    input = contents
  }
  const sharedRequest = {
    purpose: request.purpose,
    input,
    consent: Boolean(request.consent),
    privacy: 'private',
    cacheEligible: false,
    promptVersion: '1',
    limits: { outputTokens: request.maxOutputTokens, turn: clamp(request.turn, 1, 4) },
    ...(request.systemInstruction ? { systemInstruction: request.systemInstruction } : {}),
    ...(tools.length ? { tools } : {}),
    ...(request.callId ? { callId: request.callId } : {}),
  }
  const result = await run(sharedRequest, ctx, { signal })
  const text = typeof result?.data === 'string'
    ? result.data
    : result?.data === null || result?.data === undefined
      ? ''
      : JSON.stringify(result.data)
  const toolCalls = Array.isArray(result?.toolCalls)
    ? result.toolCalls.map(call => ({
      name: call.name,
      args: isPlainObject(call.args) ? call.args : {},
      ...(typeof call.id === 'string' ? { id: call.id } : {}),
      ...(typeof call.thoughtSignature === 'string' ? { thoughtSignature: call.thoughtSignature } : {}),
    }))
    : []
  const usage = isPlainObject(result?.usage) ? result.usage : {}
  return {
    status: 'ok',
    text,
    data: result?.data ?? (text || null),
    toolCalls,
    model: result?.model ?? env.GEMINI_MODEL,
    usage: {
      promptTokenCount: Number.isSafeInteger(usage.promptTokenCount) ? usage.promptTokenCount : 0,
      candidatesTokenCount: Number.isSafeInteger(usage.candidatesTokenCount) ? usage.candidatesTokenCount : 0,
      totalTokenCount: Number.isSafeInteger(usage.totalTokenCount) ? usage.totalTokenCount : 0,
    },
    cacheHit: Boolean(result?.cacheHit),
    fetchedAt: result?.fetchedAt ?? new Date().toISOString(),
    runId: result?.runId ?? null,
  }
}

export function createAiGateway({ env = process.env, sharedGateway, berraGateway } = {}) {
  const injectedGateway = sharedGateway !== undefined ? sharedGateway : berraGateway

  async function resolveSharedGateway() {
    if (injectedGateway === null) return null
    if (injectedGateway === undefined) return sharedGatewayModule()
    if (typeof injectedGateway === 'function') return { runAI: injectedGateway }
    return injectedGateway
  }

  async function runAI(rawInput, ctx, options = {}) {
    requireOwner(ctx)
    const resolvedEnv = env ?? process.env
    assertAiConfigured(resolvedEnv)
    assertExternalRequestsEnabled(resolvedEnv)
    const request = normalizeRequest(rawInput, resolvedEnv)
    const signal = options?.signal
    if (signal?.aborted) throw cancelledError()

    const mod = await resolveSharedGateway()
    const delegated = await delegateToSharedGateway({
      mod,
      env: resolvedEnv,
      request,
      ctx,
      signal,
    })
    if (!delegated) throw gatewayUnavailableError()
    return delegated
  }

  return { runAI }
}

export function runAI(input, ctx, options) {
  return createAiGateway({ env: process.env }).runAI(input, ctx, options)
}

export default runAI
