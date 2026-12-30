export function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error)

  if (error?.type === 'entity.too.large') {
    return res.status(413).json({
      error: { code: 'PAYLOAD_TOO_LARGE', message: 'The request body exceeds the allowed size.', details: [], requestId: req.requestId },
    })
  }

  if (error instanceof SyntaxError && error.status === 400 && 'body' in error) {
    return res.status(400).json({
      error: { code: 'INVALID_JSON', message: 'The request body contains invalid JSON.', details: [], requestId: req.requestId },
    })
  }

console.error('[api] Unhandled request error.', {
  name: error?.name,
  code: error?.code,
  constraint: error?.constraint,
})
  return res.status(500).json({
    error: { code: 'INTERNAL_ERROR', message: 'An unexpected server error occurred.', details: [], requestId: req.requestId },
  })
}
