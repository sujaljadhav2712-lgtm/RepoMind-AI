import { Queue, Worker } from 'bullmq';
import { getRedisClient } from '../config/redis.js';
import { logger } from '../config/logger.js';

/**
 * Returns the shared Redis connection for BullMQ queues/workers.
 */
function requireRedisConnection() {
  const connection = getRedisClient();
  if (!connection) {
    throw new Error('Cannot initialize BullMQ without an active Redis connection');
  }
  return connection;
}

export function createQueue(name, defaultJobOptions = {}) {
  const connection = requireRedisConnection();
  return new Queue(name, {
    connection,
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: 'exponential', delay: 2000 },
      removeOnComplete: { count: 100 },
      removeOnFail: { count: 200 },
      ...defaultJobOptions,
    },
  });
}

export function createWorker(name, processor, options = {}) {
  const connection = requireRedisConnection();
  const worker = new Worker(name, processor, {
    connection,
    concurrency: options.concurrency ?? 2,
    ...options,
  });

  worker.on('completed', (job) => {
    logger.info('BullMQ job completed', { queue: name, jobId: job.id, jobName: job.name });
  });

  worker.on('failed', (job, error) => {
    logger.error('BullMQ job failed', {
      queue: name,
      jobId: job?.id,
      jobName: job?.name,
      error: error.message,
    });
  });

  worker.on('error', (error) => {
    logger.error('BullMQ worker error', { queue: name, error: error.message });
  });

  return worker;
}
