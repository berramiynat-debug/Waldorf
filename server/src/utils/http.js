export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message)
    Object.assign(this, { status, code, details })
  }
}

export const disabled = () => new ApiError(503, 'FEATURE_UNAVAILABLE', 'This room is not available right now.')
export const notFound = () => new ApiError(404, 'NOT_FOUND', 'Record not found.')
export const failValidation = message => new ApiError(422, 'INVALID_VALUE', message)
const unavailableDatabase = new Set(['MongoNotConnectedError', 'MongoTopologyClosedError',
  'MongoNetworkError', 'MongoNetworkTimeoutError', 'MongoServerSelectionError', 'MongooseServerSelectionError'])
export const ok = (res, data, status = 200, meta) =>
  res.status(status).json(meta === undefined ? { data } : { data, meta })

export function apiError(error, req, res, next) {
  if (res.headersSent) return next(error)
  let http = error
  if (error.name === 'ZodError') {
    http = new ApiError(400, 'INVALID_INPUT', 'Check the submitted values.',
      error.issues.map(({ code, path, message }) => ({ code, path, message })))
  } else if (error.type === 'entity.too.large') {
    http = new ApiError(413, 'PAYLOAD_TOO_LARGE', 'The request body exceeds the allowed size.')
  } else if (error.type === 'entity.parse.failed') {
    http = new ApiError(400, 'INVALID_JSON', 'Send a valid JSON document.')
  } else if (unavailableDatabase.has(error.name)) {
    http = new ApiError(503, 'DB_UNAVAILABLE', 'The database is not reachable. Try again shortly.')
  } else if (!(error instanceof ApiError) && error.status === 415) {
    http = new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Send application/json.')
  } else if (!(error instanceof ApiError) && error.status === 400) {
    // Express reports a malformed URL or an interrupted body this way.
    http = new ApiError(400, 'INVALID_INPUT', 'Check the submitted values.')
  } else if (!(error instanceof ApiError)) {
    console.error('Request failed', { requestId: req.context.requestId, name: error.name })
    http = new ApiError(500, 'INTERNAL_ERROR', 'The request could not be completed.')
  }
  return res.status(http.status).json({
    error: { code: http.code, message: http.message, details: http.details, requestId: req.context.requestId },
  })
}
