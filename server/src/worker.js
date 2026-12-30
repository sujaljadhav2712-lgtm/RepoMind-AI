import { connectDatabase, disconnectDatabase } from './config/db.js';
import { assertProductionSecurityConfig, env } from './config/env.js';
import { logger } from './config/logger.js';
import { connectRedis, disconnectRedis } from './config/redis.js';
import { createWorker } from './queues/queueFactory.js';
import { QUEUE_NAMES } from './queues/queueNames.js';
import { processRepoAnalysisJob } from './workers/analysisWorker.js';
import { processRepoIndexingJob } from './workers/indexingWorker.js';
import { processRepoSyncJob } from './workers/syncWorker.js';

async function bootstrapWorker() {
  assertProductionSecurityConfig(env);

  logger.info('Starting RepoMind BullMQ worker process', {
    environment: env.nodeEnv,
  });

  const [, redisClient] = await Promise.all([connectDatabase(), connectRedis()]);

  if (!redisClient) {
    logger.error('Worker cannot start: Redis connection is unavailable');
    await disconnectDatabase();
    process.exit(1);
  }

  const systemWorker = createWorker(QUEUE_NAMES.SYSTEM, async (job) => {
    logger.info('Processing system job', { jobId: job.id, name: job.name });
    return {
      processedAt: new Date().toISOString(),
      jobName: job.name,
    };
  });

  const repoSyncWorker = createWorker(QUEUE_NAMES.REPO_SYNC, async (job) => {
    return processRepoSyncJob(job);
  });

  const repoIndexingWorker = createWorker(
    QUEUE_NAMES.REPO_INDEXING,
    async (job) => processRepoIndexingJob(job),
    { concurrency: 1 }
  );

  const repoAnalysisWorker = createWorker(
    QUEUE_NAMES.REPO_ANALYSIS,
    async (job) => processRepoAnalysisJob(job),
    { concurrency: 2 }
  );

  logger.info('RepoMind BullMQ worker ready and listening', {
    queues: [
      QUEUE_NAMES.SYSTEM,
      QUEUE_NAMES.REPO_SYNC,
      QUEUE_NAMES.REPO_INDEXING,
      QUEUE_NAMES.REPO_ANALYSIS,
    ],
  });

  const shutdown = async (signal) => {
    logger.info(`Received ${signal}, shutting down BullMQ worker gracefully`);
    await Promise.allSettled([
      systemWorker.close(),
      repoSyncWorker.close(),
      repoIndexingWorker.close(),
      repoAnalysisWorker.close(),
    ]);
    await Promise.allSettled([disconnectRedis(), disconnectDatabase()]);
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

bootstrapWorker().catch((error) => {
  logger.error('Failed to start RepoMind worker', { error: error.message, stack: error.stack });
  process.exit(1);
});
