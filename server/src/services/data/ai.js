import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { Id } from '@waldorf/contracts'
import { ApiError } from '../../utils/http.js'
import { requestJson } from './http.js'
import { allowOutbound, digest, enabled, integer } from './policy.js'
import { observeBudget, reserveBudget } from './budget.js'
import { AICache, AIRun } from './models.js'

const key = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/)
const jsonRecord = z.record(z.string(), z.json())
const image = z.strictObject({
  mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp']),
  data: z.string().max(2_800_000).regex(/^[A-Za-z0-9+/]+={0,2}$/),
})
const call = z.strictObject({ name: key, args: jsonRecord, id: z.string().max(120).optional() })
const reply = z.strictObject({ name: key, response: jsonRecord, id: z.string().max(120).optional() })
const partSchema = z.strictObject({
  text: z.string().max(16000).optional(), inlineData: image.optional(), functionCall: call.optional(),
  functionResponse: reply.optional(), thoughtSignature: z.string().max(16000).optional(),
}).refine(part => [part.text, part.inlineData, part.functionCall, part.functionResponse].filter(value =>
  value !== undefined).length === 1)
const content = z.strictObject({ role: z.enum(['model', 'user']), parts: z.array(partSchema).min(1).max(12) })
const tools = z.array(z.strictObject({ name: key, description: z.string().min(1).max(400),
  parametersJsonSchema: jsonRecord })).max(12)
const aiInput = z.strictObject({
  purpose: z.enum(['dorota', 'mirror', 'readonly']),
  model: z.string().max(100).optional(), promptVersion: z.string().min(1).max(80).default('1'),
  input: z.union([z.string().trim().min(1).max(16000), z.array(content).min(1).max(16)]),
  consent: z.boolean().default(false), privacy: z.enum(['private', 'public-reviewable']).default('private'),
  cacheEligible: z.boolean().default(false), tools: tools.optional(),
  resultSchema: jsonRecord.optional(), systemInstruction: z.string().max(8000).optional(),
  limits: z.strictObject({ inputTokens: z.int().min(1).max(64000).optional(),
    outputTokens: z.int().min(1).max(8000).optional(), turn: z.int().min(1).max(4).default(1) }).prefault({}),
  callId: z.string().min(1).max(120).optional(),
})
const usage = z.object({
  promptTokenCount: z.int().nonnegative().default(0), candidatesTokenCount: z.int().nonnegative().default(0),
  totalTokenCount: z.int().nonnegative(),
})
const candidate = z.object({
  finishReason: z.string().optional(), content: z.object({ parts: z.array(z.object({
    text: z.string().max(32000).optional(), functionCall: call.optional(), thought: z.boolean().optional(),
    thoughtSignature: z.string().max(16000).optional(),
  })).max(16) }),
})
const response = z.object({ candidates: z.array(candidate).length(1), usageMetadata: usage,
  modelVersion: z.string().max(120).optional() })
const invalidOutput = () => new ApiError(503, 'AI_INVALID_OUTPUT', 'The provider output could not be validated.')
const base = 'https://generativelanguage.googleapis.com/v1beta/models/'

function verifyImage(value) {
  const bytes = Buffer.from(value.data, 'base64')
  if (bytes.length > 2_000_000 || bytes.toString('base64').replace(/=+$/, '') !== value.data.replace(/=+$/, '')) return false
  if (value.mimeType === 'image/png') return bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))
  if (value.mimeType === 'image/jpeg') return bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))
  return bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP'
}

function parseOutput(text, validate) {
  let value
  try { value = JSON.parse(text) } catch { throw invalidOutput() }
  const result = validate.safeParse(value)
  if (!result.success) throw invalidOutput()
  return result.data
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical)
  return value && typeof value === 'object' ?
    Object.fromEntries(Object.keys(value).sort().map(name => [name, canonical(value[name])])) : value
}

function fallback(purpose) {
  return { mode: 'manual', label: 'Manual editor', action: purpose === 'mirror' ? 'OPEN_MANUAL_PALETTE' : 'OPEN_MANUAL_EDITOR' }
}

export function createAIService({ env = process.env, fetcher = fetch } = {}) {
  async function runAI(request, ctx, { validate, signal } = {}) {
    if (!ctx?.userId) throw new ApiError(401, 'UNAUTHORIZED', 'An authenticated AI requester is required.')
    const userId = Id.parse(ctx.userId)
    const input = aiInput.parse(request)
    const model = env.GEMINI_MODEL
    const imageParts = typeof input.input === 'string' ? [] :
      input.input.flatMap(message => message.parts.map(part => part.inlineData).filter(Boolean))
    if (imageParts.length && !input.consent) throw new ApiError(422, 'AI_CONSENT_REQUIRED', 'Image processing requires explicit consent.')
    if (imageParts.length > 1 || imageParts.some(part => !verifyImage(part))) {
      throw new ApiError(422, 'AI_IMAGE_INVALID', 'The supplied image is invalid or too large.')
    }
    if (input.resultSchema && !validate?.safeParse) throw new Error('A local Zod response validator is required.')
    if (input.tools?.length && input.resultSchema) throw new ApiError(422, 'AI_MODE', 'Use structured output and tool proposals in separate turns.')
    if (input.tools && new Set(input.tools.map(tool => tool.name)).size !== input.tools.length) {
      throw new ApiError(422, 'AI_MODE', 'Tool declarations must have distinct names.')
    }
    const contents = typeof input.input === 'string' ? [{ role: 'user', parts: [{ text: input.input }] }] : input.input
    const inputBytes = Buffer.byteLength(JSON.stringify({ ...input, input: contents }))
    if (inputBytes > (imageParts.length ? 2_850_000 : 65_536)) {
      throw new ApiError(422, 'AI_INPUT_LIMIT', 'The model context exceeds the byte limit.')
    }

    try {
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]{1,95}$/.test(model ?? '') || (input.model && input.model !== model) ||
          !env.GEMINI_API_KEY || (env.AI_PROVIDER || 'gemini') !== 'gemini') {
        throw new ApiError(503, 'AI_DISABLED', 'No approved Gemini model and credential are configured.')
      }
      const outputLimit = Math.min(input.limits.outputTokens ?? 1024, integer(env, 'AI_MAX_OUTPUT_TOKENS', 1024, 8000))
      const inputLimit = Math.min(input.limits.inputTokens ?? 8192, integer(env, 'AI_MAX_INPUT_TOKENS', 8192, 64000))
      const thoughts = integer(env, 'AI_THINKING_TOKEN_RESERVE', 8192, 65536, 0)
      const body = { contents, generationConfig: { maxOutputTokens: outputLimit, candidateCount: 1 } }
      if (input.systemInstruction) body.systemInstruction = { parts: [{ text: input.systemInstruction }] }
      if (input.tools?.length) body.tools = [{ functionDeclarations: input.tools }]
      if (input.resultSchema) {
        body.generationConfig.responseMimeType = 'application/json'
        body.generationConfig.responseJsonSchema = input.resultSchema
      }

      const eligible = enabled(env, 'AI_CACHE_ENABLED') && enabled(env, 'AI_CACHE_RIGHTS_CONFIRMED') &&
        Boolean(env.GEMINI_MODEL_REVISION) && input.cacheEligible && input.purpose === 'readonly' && input.privacy === 'public-reviewable' &&
        !input.tools?.length && typeof input.input === 'string' && Boolean(input.resultSchema)
      const cacheKey = eligible ? digest(JSON.stringify(canonical([
        'gemini', model, env.GEMINI_MODEL_REVISION || model, input.promptVersion, userId, body,
      ]))) : null
      if (cacheKey) {
        const cached = await AICache.findOne({ _id: cacheKey, ownerId: userId, expiresAt: { $gt: new Date() } }).lean()
        const rechecked = cached && validate.safeParse(cached.data)
        if (rechecked?.success) return {
          status: 'ok', data: rechecked.data, toolCalls: [], replayable: false, cacheHit: true, model,
          fetchedAt: cached.createdAt.toISOString(),
        }
      }

      allowOutbound(env, false)
      if (!enabled(env, 'AI_ENABLED')) throw new ApiError(503, 'AI_DISABLED', 'Live AI is disabled.')
      if (env.GEMINI_FREE_TIER_MODEL !== model || enabled(env, 'PROVIDER_PAID_ENABLED')) {
        throw new ApiError(503, 'AI_FREE_TIER_REQUIRED', 'Live AI requires an approved free-tier project and model.')
      }
      const runId = digest(JSON.stringify([userId, input.purpose, input.callId ?? ctx.requestId ?? randomUUID(), input.limits.turn]))
      try {
        await AIRun.create({ _id: runId, ownerId: userId, purpose: input.purpose, model, status: 'started',
          expiresAt: new Date(Date.now() + 14 * 86400000) })
      } catch (error) {
        if (error.code !== 11000) throw error
        throw new ApiError(409, 'AI_RUN_ALREADY_STARTED', 'This inference turn was already started.')
      }

      const url = base + model
      const options = { fetcher, signal, retries: 0, timeout: integer(env, 'AI_TIMEOUT_MS', 12000, 30000),
        headers: { 'x-goog-api-key': env.GEMINI_API_KEY }, code: 'AI', limit: 512000 }
      try {
        await reserveBudget({ provider: 'gemini', units: 1, limit: integer(env, 'AI_DAILY_RUNS', 100, 10000),
          userLimit: integer(env, 'AI_USER_DAILY_RUNS', 10, 1000), monthlyLimit: integer(env, 'AI_MONTHLY_RUNS', 1000, 200000),
        }, ctx)
        const tokenLimits = {
          limit: integer(env, 'AI_DAILY_TOKENS', 0, 100000000, 0),
          userLimit: integer(env, 'AI_USER_DAILY_TOKENS', 0, 10000000, 0),
          monthlyLimit: integer(env, 'AI_MONTHLY_TOKENS', 0, 500000000, 0),
        }
        if (Math.min(...Object.values(tokenLimits)) <= outputLimit + thoughts) {
          throw new ApiError(429, 'PROVIDER_BUDGET', 'The configured AI token budget is insufficient.')
        }
        const counted = await requestJson(url + ':countTokens', { ...options,
          body: { generateContentRequest: { ...body, model: 'models/' + model } } })
        if (!Number.isSafeInteger(counted.totalTokens) || counted.totalTokens < 1) throw invalidOutput()
        if (counted.totalTokens > inputLimit) throw new ApiError(422, 'AI_INPUT_TOKENS', 'The model input is too long.')
        const receipt = await reserveBudget({ provider: 'gemini', unit: 'tokens', units: counted.totalTokens + outputLimit + thoughts,
          ...tokenLimits,
        }, ctx)
        const raw = await requestJson(url + ':generateContent', { ...options, body })
        const measured = usage.safeParse(raw?.usageMetadata)
        if (measured.success) await observeBudget(receipt, measured.data.totalTokenCount)
        const parsed = response.safeParse(raw)
        if (!parsed.success) throw invalidOutput()
        const generated = parsed.data.candidates[0]
        if (generated.finishReason && generated.finishReason !== 'STOP') throw invalidOutput()
        const used = parsed.data.usageMetadata
        const parts = generated.content.parts.filter(part => !part.thought)
        const toolCalls = parts.flatMap(part => part.functionCall ? [{ ...part.functionCall,
          ...(part.thoughtSignature ? { thoughtSignature: part.thoughtSignature } : {}) }] : [])
        if (toolCalls.some(proposal => !input.tools?.some(tool => tool.name === proposal.name))) throw invalidOutput()
        const text = parts.map(part => part.text ?? '').join('')
        if (!text && !toolCalls.length) throw invalidOutput()
        const data = input.resultSchema ? parseOutput(text, validate) : (text || null)
        const fetchedAt = new Date()
        await AIRun.updateOne({ _id: runId }, { $set: { status: 'completed', inputTokens: used.promptTokenCount,
          outputTokens: used.candidatesTokenCount, totalTokens: used.totalTokenCount } })
        if (cacheKey && parsed.data.modelVersion === env.GEMINI_MODEL_REVISION && !toolCalls.length) {
          const ttl = integer(env, 'AI_CACHE_SECONDS', 300, 86400)
          await AICache.updateOne({ _id: cacheKey, ownerId: userId }, { $set: { data, model, provider: 'gemini',
            createdAt: fetchedAt, expiresAt: new Date(fetchedAt.getTime() + ttl * 1000) } }, { upsert: true })
        }
        return { status: 'ok', data, toolCalls, replayable: false, cacheHit: false, model,
          fetchedAt: fetchedAt.toISOString(), usage: used, runId }
      } catch (error) {
        await AIRun.updateOne({ _id: runId }, { $set: { status: 'failed', failureCode: error.code ?? 'AI_FAILED' } })
        throw error
      }
    } catch (error) {
      if (error instanceof ApiError && [429, 503].includes(error.status)) {
        throw new ApiError(error.status, error.code, error.message, { fallback: fallback(input.purpose) })
      }
      throw error
    }
  }
  return { runAI }
}

export const { runAI } = createAIService()
