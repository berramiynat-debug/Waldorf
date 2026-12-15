import { createHash, randomUUID } from 'node:crypto'
import mongoose from 'mongoose'
import { ApiError } from '../../../utils/http.js'
import { requireOwner } from '../../../middleware/session.js'

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models/'
const PROVIDER = 'gemini'
const BUDGET_MESSAGE = 'AI quota budget exhausted.'
const TOOL_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/

let berraModulePromise

function berraModule() {
  if (!berraModulePromise) {
    berraModulePromise = import('../../../services/data/ai.js').catch(() => null)
  }
  return berraModulePromise
}

function quotaError() {
  return new ApiError(429, 'PROVIDER_BUDGET', BUDGET_MESSAGE)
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

function digest(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]))
  }
  return value
}

function db() {
  const database = mongoose.connection.db
  if (!database) throw new ApiError(503, 'DB_UNAVAILABLE', 'The database is not reachable.')
  return database
}

function collection(name) {
  return db().collection(name)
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

function windowKey(now) {
  return now.toISOString().slice(0, 10)
}

function counterDocument(unit, scope, window, limit, units, now, userId) {
  const provider = PROVIDER
  const key = [provider, unit, scope, 'day', window].join('|')
  return {
    key,
    provider,
    unit,
    scope,
    window,
    limit,
    units,
    userId,
    expiresAt: new Date(now.getTime() + 2 * 86_400_000),
  }
}

async function reserveOne(counter) {
  const providerUsage = collection('providerUsage')
  const filter = { _id: counter.key, reserved: { $lte: counter.limit - counter.units } }
  const update = {
    $inc: { reserved: counter.units },
    $set: {
      provider: counter.provider,
      unit: counter.unit,
      scope: counter.scope,
      window: counter.window,
      limit: counter.limit,
      expiresAt: counter.expiresAt,
    },
    $setOnInsert: { observed: 0 },
  }
  try {
    const updated = await providerUsage.findOneAndUpdate(filter, update, {
      upsert: true,
      returnDocument: 'after',
    })
    if (!updated) throw quotaError()
  } catch (error) {
    if (error instanceof ApiError) throw error
    if (error?.code !== 11000) throw error
    const retried = await providerUsage.findOneAndUpdate(filter, {
      $inc: { reserved: counter.units },
      $set: update.$set,
    }, { upsert: false, returnDocument: 'after' })
    if (!retried) throw quotaError()
  }
}

async function releaseCounters(counters) {
  if (!counters.length) return
  const providerUsage = collection('providerUsage')
  await Promise.all(counters.map(counter => providerUsage.updateOne(
    { _id: counter.key },
    { $inc: { reserved: -counter.units } },
  ).catch(() => null)))
}

async function reserveBudget({ env, userId, now, units, estimatedTokens }) {
  const window = windowKey(now)
  const runCounters = [
    counterDocument('requests', 'global', window, integerEnv(env, 'AI_DAILY_RUNS', 100, 0, 1_000_000),
      units, now, userId),
    counterDocument('requests', `user:${userId}`, window,
      integerEnv(env, 'AI_USER_DAILY_RUNS', 20, 0, 1_000_000), units, now, userId),
  ]
  const tokenCounters = [
    counterDocument('tokens', 'global', window, integerEnv(env, 'AI_DAILY_TOKENS', 50_000, 0, 1_000_000_000),
      estimatedTokens, now, userId),
    counterDocument('tokens', `user:${userId}`, window,
      integerEnv(env, 'AI_USER_DAILY_TOKENS', 10_000, 0, 1_000_000_000), estimatedTokens, now, userId),
  ]
  const reservedRuns = []
  const reservedTokens = []
  try {
    for (const counter of [...runCounters].sort((a, b) => a.key.localeCompare(b.key))) {
      if (counter.units > counter.limit) throw quotaError()
      await reserveOne(counter)
      reservedRuns.push(counter)
    }
  } catch (error) {
    await releaseCounters(reservedRuns)
    if (error instanceof ApiError && error.code === 'PROVIDER_BUDGET') throw error
    if (error?.code === 11000 || error instanceof ApiError) throw quotaError()
    throw error
  }
  try {
    for (const counter of [...tokenCounters].sort((a, b) => a.key.localeCompare(b.key))) {
      if (counter.units > counter.limit) throw quotaError()
      await reserveOne(counter)
      reservedTokens.push(counter)
    }
  } catch (error) {
    await releaseCounters(reservedRuns)
    await releaseCounters(reservedTokens)
    if (error instanceof ApiError && error.code === 'PROVIDER_BUDGET') throw error
    if (error?.code === 11000 || error instanceof ApiError) throw quotaError()
    throw error
  }
  return { reservedRuns, reservedTokens }
}

async function reconcileTokens(reservations, actualTokens) {
  if (!reservations.length || !Number.isSafeInteger(actualTokens) || actualTokens < 0) return
  const reservedTotal = reservations.reduce((sum, item) => sum + item.units, 0)
  const delta = reservedTotal - actualTokens
  const providerUsage = collection('providerUsage')
  const ids = reservations.map(item => item.key)
  if (delta > 0) {
    await providerUsage.updateMany({ _id: { $in: ids } }, { $inc: { reserved: -delta } }).catch(() => null)
  } else if (delta < 0) {
    await providerUsage.updateMany({ _id: { $in: ids } }, { $inc: { reserved: -delta } }).catch(() => null)
  }
}

function estimateTokens(payload) {
  return Math.max(1, Math.ceil(Buffer.byteLength(JSON.stringify(payload), 'utf8') / 4))
}

function buildCachePayload(request) {
  return {
    purpose: request.purpose,
    systemInstruction: request.systemInstruction,
    contents: request.contents,
    tools: request.tools,
    maxOutputTokens: request.maxOutputTokens,
  }
}

function cacheKey({ userId, request, model }) {
  const normalizedInput = canonical(buildCachePayload(request))
  return digest([userId, request.purpose, model, request.dataVersion, normalizedInput])
}

function parseRetryAfter(header, now) {
  if (header === null || header === undefined) return { raw: null, seconds: null }
  const value = String(header).trim()
  if (/^\d+$/.test(value)) return { raw: value, seconds: Number(value) }
  const date = Date.parse(value)
  if (Number.isFinite(date)) {
    return { raw: value, seconds: Math.max(0, Math.ceil((date - now.getTime()) / 1000)) }
  }
  return { raw: value, seconds: null }
}

function upstreamError(status, response, now) {
  if (status === 429) {
    const header = response?.headers?.get?.('retry-after') ?? response?.headers?.['retry-after'] ?? null
    const retryAfter = parseRetryAfter(header, now)
    const error = new ApiError(429, 'PROVIDER_BUDGET', BUDGET_MESSAGE, {
      retryAfter: retryAfter.seconds ?? retryAfter.raw,
      retryAfterSeconds: retryAfter.seconds,
      retryAfterHeader: retryAfter.raw,
      upstreamStatus: 429,
    })
    error.retryAfter = retryAfter.seconds ?? retryAfter.raw
    return error
  }
  return new ApiError(502, 'AI_PROVIDER_ERROR', 'The AI provider request failed.', {
    upstreamStatus: status || null,
  })
}

function invalidOutput() {
  return new ApiError(503, 'AI_INVALID_OUTPUT', 'The provider output could not be validated.')
}

function cancelledError() {
  return new ApiError(499, 'REQUEST_CANCELLED', 'The request was cancelled.')
}

function parseUpstreamResponse(raw, fallbackModel) {
  if (!isPlainObject(raw)) throw invalidOutput()
  const candidate = Array.isArray(raw.candidates) ? raw.candidates[0] : null
  if (!isPlainObject(candidate) || !isPlainObject(candidate.content) ||
      !Array.isArray(candidate.content.parts)) throw invalidOutput()
  const parts = candidate.content.parts.filter(part => isPlainObject(part) && part.thought !== true)
  const text = parts
    .filter(part => typeof part.text === 'string')
    .map(part => part.text)
    .join('')
    .slice(0, 32000)
  const toolCalls = []
  for (const part of parts) {
    if (!isPlainObject(part.functionCall)) continue
    const name = part.functionCall.name
    if (typeof name !== 'string' || !name) continue
    const args = isPlainObject(part.functionCall.args) ? cloneJson(part.functionCall.args) : {}
    toolCalls.push({
      name,
      args,
      ...(typeof part.functionCall.id === 'string' ? { id: part.functionCall.id.slice(0, 120) } : {}),
    })
  }
  if (!text && toolCalls.length === 0) throw invalidOutput()
  const usageRaw = isPlainObject(raw.usageMetadata) ? raw.usageMetadata : {}
  const promptTokenCount = Number.isSafeInteger(usageRaw.promptTokenCount) && usageRaw.promptTokenCount >= 0
    ? usageRaw.promptTokenCount
    : 0
  const candidatesTokenCount = Number.isSafeInteger(usageRaw.candidatesTokenCount) && usageRaw.candidatesTokenCount >= 0
    ? usageRaw.candidatesTokenCount
    : 0
  const totalTokenCount = Number.isSafeInteger(usageRaw.totalTokenCount) && usageRaw.totalTokenCount >= 0
    ? usageRaw.totalTokenCount
    : promptTokenCount + candidatesTokenCount
  return {
    text,
    toolCalls: toolCalls.slice(0, 32),
    usage: { promptTokenCount, candidatesTokenCount, totalTokenCount },
    model: typeof raw.modelVersion === 'string' && raw.modelVersion
      ? raw.modelVersion.slice(0, 120)
      : fallbackModel,
  }
}

async function delegateToBerra({ mod, env, fetcher, request, ctx, signal }) {
  if (!mod) return null
  let service = null
  if (typeof mod.createAIService === 'function') {
    service = mod.createAIService({ env, fetcher: fetcher ?? globalThis.fetch })
  } else if (typeof mod === 'function') {
    service = { runAI: mod }
  } else if (typeof mod.runAI === 'function') {
    service = mod
  }
  if (!service || typeof service.runAI !== 'function') return null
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
  const berraRequest = {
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
  const result = await service.runAI(berraRequest, ctx, { signal })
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

export function createAiGateway({ env = process.env, fetcher, now, berraGateway } = {}) {
  const clock = () => {
    if (typeof now === 'function') return new Date(now())
    if (now instanceof Date) return new Date(now.getTime())
    return new Date()
  }

  async function resolveBerraModule() {
    if (berraGateway === null) return null
    if (berraGateway === undefined) return berraModule()
    if (typeof berraGateway === 'function') return { runAI: berraGateway }
    return berraGateway
  }

  async function runAI(rawInput, ctx, options = {}) {
    const userId = String(requireOwner(ctx))
    const resolvedEnv = env ?? process.env
    assertAiConfigured(resolvedEnv)
    const request = normalizeRequest(rawInput, resolvedEnv)
    const model = resolvedEnv.GEMINI_MODEL
    const signal = options?.signal
    const nowDate = clock()

    const mod = await resolveBerraModule()
    if (mod) {
      const delegated = await delegateToBerra({
        mod,
        env: resolvedEnv,
        fetcher,
        request,
        ctx,
        signal,
      })
      if (!delegated) {
        throw new ApiError(503, 'AI_PROVIDER_UNAVAILABLE', 'The AI gateway is unavailable.')
      }
      return delegated
    }

    assertExternalRequestsEnabled(resolvedEnv)
    if (signal?.aborted) throw cancelledError()

    const estimatedInput = estimateTokens({
      systemInstruction: request.systemInstruction,
      contents: request.contents,
      tools: request.tools,
    })
    const reserveTokens = estimatedInput + request.maxOutputTokens
    const reservations = await reserveBudget({
      env: resolvedEnv,
      userId,
      now: nowDate,
      units: 1,
      estimatedTokens: reserveTokens,
    })

    const key = cacheKey({ userId, request, model })
    if (request.cacheEligible) {
      const cached = await collection('aiCache').findOne({
        _id: key,
        ownerId: userId,
        expiresAt: { $gt: nowDate },
      })
      if (cached && isPlainObject(cached.data) &&
          (typeof cached.data.text === 'string' || Array.isArray(cached.data.toolCalls))) {
        await releaseCounters(reservations.reservedTokens)
        const cachedText = typeof cached.data.text === 'string' ? cached.data.text : ''
        const cachedCalls = Array.isArray(cached.data.toolCalls) ? cached.data.toolCalls : []
        const cachedUsage = isPlainObject(cached.data.usage) ? cached.data.usage : {}
        return {
          status: 'ok',
          text: cachedText,
          data: cachedText || null,
          toolCalls: cachedCalls,
          model: cached.model ?? model,
          usage: {
            promptTokenCount: Number.isSafeInteger(cachedUsage.promptTokenCount) ? cachedUsage.promptTokenCount : 0,
            candidatesTokenCount: Number.isSafeInteger(cachedUsage.candidatesTokenCount)
              ? cachedUsage.candidatesTokenCount
              : 0,
            totalTokenCount: Number.isSafeInteger(cachedUsage.totalTokenCount) ? cachedUsage.totalTokenCount : 0,
          },
          cacheHit: true,
          fetchedAt: cached.createdAt instanceof Date
            ? cached.createdAt.toISOString()
            : new Date(nowDate).toISOString(),
          runId: null,
        }
      }
    }

    if (signal?.aborted) {
      await releaseCounters([...reservations.reservedRuns, ...reservations.reservedTokens])
      throw cancelledError()
    }

    const runId = randomUUID()
    const aiRuns = collection('aiRuns')
    await aiRuns.insertOne({
      _id: runId,
      ownerId: userId,
      purpose: request.purpose,
      model,
      status: 'started',
      createdAt: nowDate,
      updatedAt: nowDate,
      expiresAt: new Date(nowDate.getTime() + 14 * 86_400_000),
    })

    const body = {
      contents: request.contents,
      generationConfig: {
        maxOutputTokens: request.maxOutputTokens,
        candidateCount: 1,
      },
    }
    if (request.systemInstruction) {
      body.systemInstruction = { parts: [{ text: request.systemInstruction }] }
    }
    if (request.tools.length) {
      body.tools = [{ functionDeclarations: request.tools }]
    }

    const timeoutMs = clamp(integerEnv(resolvedEnv, 'AI_TIMEOUT_MS', 12_000, 1000, 30_000), 1000, 30_000)
    const controller = new AbortController()
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      controller.abort(new Error('AI_TIMEOUT'))
    }, timeoutMs)
    timer.unref?.()
    const abortHandler = () => controller.abort(signal?.reason)
    if (signal) {
      if (signal.aborted) controller.abort(signal.reason)
      else signal.addEventListener('abort', abortHandler, { once: true })
    }

    try {
      if (controller.signal.aborted) {
        if (signal?.aborted) throw cancelledError()
        throw new ApiError(504, 'AI_TIMEOUT', 'The AI provider timed out.')
      }
      const fetchImpl = fetcher ?? globalThis.fetch
      if (typeof fetchImpl !== 'function') {
        throw new ApiError(503, 'AI_PROVIDER_UNAVAILABLE', 'The AI provider is unavailable.')
      }
      const url = GEMINI_BASE + encodeURIComponent(model) + ':generateContent'
      let response
      try {
        const fetchPromise = Promise.resolve().then(() => fetchImpl(url, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-goog-api-key': resolvedEnv.GEMINI_API_KEY,
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        }))
        const abortPromise = new Promise((_, reject) => {
          const rejectAborted = () => {
            reject(timedOut
              ? new ApiError(504, 'AI_TIMEOUT', 'The AI provider timed out.')
              : cancelledError())
          }
          if (controller.signal.aborted) rejectAborted()
          else controller.signal.addEventListener('abort', rejectAborted, { once: true })
        })
        response = await Promise.race([fetchPromise, abortPromise])
      } catch (error) {
        if (error instanceof ApiError) throw error
        if (timedOut) throw new ApiError(504, 'AI_TIMEOUT', 'The AI provider timed out.')
        if (signal?.aborted || error?.name === 'AbortError') throw cancelledError()
        throw new ApiError(503, 'AI_PROVIDER_UNAVAILABLE', 'The AI provider is unavailable.')
      }
      const status = Number.isInteger(response?.status) ? response.status : response?.ok ? 200 : 0
      const okResponse = response?.ok === true || (status >= 200 && status < 300)
      if (!okResponse) throw upstreamError(status, response, nowDate)
      let parsedJson
      try {
        parsedJson = await response.json()
      } catch {
        throw invalidOutput()
      }
      const parsed = parseUpstreamResponse(parsedJson, model)
      await aiRuns.updateOne(
        { _id: runId },
        {
          $set: {
            status: 'completed',
            inputTokens: parsed.usage.promptTokenCount,
            outputTokens: parsed.usage.candidatesTokenCount,
            totalTokens: parsed.usage.totalTokenCount,
            updatedAt: clock(),
          },
        },
      )
      await reconcileTokens(reservations.reservedTokens, parsed.usage.totalTokenCount)
      if (request.cacheEligible) {
        const ttlSeconds = clamp(integerEnv(resolvedEnv, 'AI_CACHE_SECONDS', 300, 0, 86_400), 0, 86_400)
        if (ttlSeconds > 0) {
          await collection('aiCache').updateOne(
            { _id: key },
            {
              $set: {
                ownerId: userId,
                provider: PROVIDER,
                data: {
                  text: parsed.text,
                  toolCalls: parsed.toolCalls,
                  usage: parsed.usage,
                },
                model,
                createdAt: nowDate,
                expiresAt: new Date(nowDate.getTime() + ttlSeconds * 1000),
              },
            },
            { upsert: true },
          )
        }
      }
      return {
        status: 'ok',
        text: parsed.text,
        data: parsed.text || null,
        toolCalls: parsed.toolCalls,
        model: parsed.model ?? model,
        usage: parsed.usage,
        cacheHit: false,
        fetchedAt: nowDate.toISOString(),
        runId,
      }
    } catch (error) {
      await aiRuns.updateOne(
        { _id: runId },
        {
          $set: {
            status: 'failed',
            failureCode: error instanceof ApiError ? error.code : 'AI_FAILED',
            updatedAt: clock(),
          },
        },
      ).catch(() => null)
      await releaseCounters(reservations.reservedTokens)
      throw error
    } finally {
      clearTimeout(timer)
      if (signal) signal.removeEventListener('abort', abortHandler)
    }
  }

  return { runAI }
}

export function runAI(input, ctx, options) {
  return createAiGateway({ env: process.env }).runAI(input, ctx, options)
}

export default runAI
