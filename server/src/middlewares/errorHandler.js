import { ZodError } from 'zod';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { AppError } from '../utils/AppError.js';

/**
 * Centralized Express error-handling middleware.
 */
export function errorHandler(err, req, res, _next) {
  let normalizedError = err;

  if (err instanceof ZodError) {
    const details = err.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    }));
    normalizedError = new AppError('Validation failed', 400, 'VALIDATION_ERROR', details);
  } else if (err?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
    normalizedError = new AppError('Invalid JSON payload', 400, 'INVALID_JSON');
  } else if (err?.name === 'CastError') {
    normalizedError = new AppError(`Invalid ${err.path}: ${err.value}`, 400, 'INVALID_IDENTIFIER');
  } else if (err?.name === 'ValidationError') {
    const details = Object.values(err.errors || {}).map((e) => ({
      path: e.path,
      message: e.message,
    }));
    normalizedError = new AppError('Database validation failed', 400, 'DB_VALIDATION_ERROR', details);
  } else if (!(err instanceof AppError)) {
    const statusCode = Number.isInteger(err?.statusCode) ? err.statusCode : 500;
    const message = statusCode >= 500 && env.isProduction
      ? 'Internal server error'
      : err?.message || 'Internal server error';
    normalizedError = new AppError(message, statusCode, err?.code || 'INTERNAL_ERROR');
  }

  const logMeta = {
    method: req.method,
    path: req.originalUrl,
    statusCode: normalizedError.statusCode,
    code: normalizedError.code,
  };

  if (normalizedError.statusCode >= 500) {
    logger.error(normalizedError.message, { ...logMeta, stack: err?.stack });
  } else {
    logger.warn(normalizedError.message, logMeta);
  }

  const payload = {
    success: false,
    error: {
      code: normalizedError.code,
      message: normalizedError.message,
      ...(normalizedError.details !== undefined ? { details: normalizedError.details } : {}),
      ...(!env.isProduction && normalizedError.statusCode >= 500 && err?.stack
        ? { stack: err.stack }
        : {}),
    },
  };

  res.status(normalizedError.statusCode).json(payload);
}
