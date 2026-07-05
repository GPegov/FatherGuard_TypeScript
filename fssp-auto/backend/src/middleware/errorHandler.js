import { logger } from '../services/logger.js'

export class AppError extends Error {
  constructor(message, status = 500, details = null) {
    super(message)
    this.status = status
    this.details = details
  }
}

export function errorHandler(err, req, res, _next) {
  if (err instanceof AppError) {
    logger.warn(`[${req.method}] ${req.path} → ${err.status}: ${err.message}`, {
      details: err.details,
      query: req.query,
    })
    return res.status(err.status).json({
      error: err.message,
      ...(err.details ? { details: err.details } : {}),
    })
  }

  logger.error(`[${req.method}] ${req.path} → 500: ${err.message}`, {
    stack: err.stack,
    body: sanitizeBody(req.body),
  })

  res.status(500).json({
    error: 'Внутренняя ошибка сервера',
    ...(process.env.NODE_ENV === 'development' ? { message: err.message } : {}),
  })
}

function sanitizeBody(body) {
  if (!body) return body
  const safe = { ...body }
  if (safe.text) safe.text = safe.text.slice(0, 200) + '...'
  return safe
}

export function notFound(req, res) {
  res.status(404).json({ error: `Маршрут ${req.method} ${req.path} не найден` })
}
