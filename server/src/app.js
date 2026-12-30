import compression from 'compression';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { errorHandler } from './middlewares/errorHandler.js';
import { notFoundHandler } from './middlewares/notFound.js';
import { createApiRateLimiter } from './middlewares/rateLimiter.js';
import { requestLogger } from './middlewares/requestLogger.js';
import { sanitizeNoSql } from './middlewares/sanitizeNoSql.js';
import { createApiRouter } from './routes/index.js';

/**
 * Builds and configures the Express application instance.
 * Separated from server.js so Supertest can test routes without binding a port.
 */
export function createApp(deps = {}) {
  const app = express();

  app.set('trust proxy', 1);

  app.use(helmet());
  app.use(
    cors({
      origin: env.clientOrigin,
      credentials: true,
    })
  );
  app.use(compression());
  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  app.use(sanitizeNoSql);
  app.use(requestLogger);

  app.use('/api/v1', createApiRateLimiter(), createApiRouter(deps));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
