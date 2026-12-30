import http from 'node:http';
import { Server as SocketIOServer } from 'socket.io';
import { createApp } from './app.js';
import { connectDatabase, disconnectDatabase } from './config/db.js';
import { assertProductionSecurityConfig, env } from './config/env.js';
import { logger } from './config/logger.js';
import { connectRedis, disconnectRedis } from './config/redis.js';
import { closeRepoAnalysisQueue } from './queues/analysisQueue.js';
import { closeRepoIndexingQueue } from './queues/indexingQueue.js';
import { closeRepoSyncQueue } from './queues/syncQueue.js';
import { attachSocketServer } from './sockets/eventBus.js';

async function bootstrap() {
  assertProductionSecurityConfig(env);

  const app = createApp();
  const httpServer = http.createServer(app);

  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: env.clientOrigin,
      credentials: true,
    },
  });

  await Promise.allSettled([connectDatabase(), connectRedis()]);
  const closeSocketBridge = await attachSocketServer(io);

  httpServer.listen(env.port, () => {
    logger.info('RepoMind API server listening', {
      port: env.port,
      environment: env.nodeEnv,
      aiProvider: env.ai.provider,
    });
  });

  const shutdown = async (signal) => {
    logger.info(`Received ${signal}, shutting down API server gracefully`);
    await closeSocketBridge();
    io.close();
    httpServer.close(async () => {
      await Promise.allSettled([
        closeRepoSyncQueue(),
        closeRepoIndexingQueue(),
        closeRepoAnalysisQueue(),
      ]);
      await Promise.allSettled([disconnectDatabase(), disconnectRedis()]);
      process.exit(0);
    });

    setTimeout(() => {
      logger.error('Forced API shutdown after timeout');
      process.exit(1);
    }, 10000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

bootstrap().catch((error) => {
  logger.error('Failed to start RepoMind API server', { error: error.message, stack: error.stack });
  process.exit(1);
});
