import { getRedisClient } from '../config/redis.js';
import { AppError } from '../utils/AppError.js';
import { createQueue } from './queueFactory.js';
import { QUEUE_NAMES } from './queueNames.js';

let indexingQueue = null;

export function getRepoIndexingQueue() {
  const redis = getRedisClient();
  if (!redis || redis.status !== 'ready') {
    return null;
  }
  if (!indexingQueue) {
    indexingQueue = createQueue(QUEUE_NAMES.REPO_INDEXING, {
      attempts: 3,
      backoff: { type: 'exponential', delay: 3000 },
    });
  }
  return indexingQueue;
}

export async function closeRepoIndexingQueue() {
  if (indexingQueue) {
    await indexingQueue.close();
    indexingQueue = null;
  }
}

export async function enqueueRepoIndexingJob({
  indexingJobId,
  repositoryId,
  workspaceId,
  userId,
  branch,
  mode,
}) {
  const queue = getRepoIndexingQueue();
  if (!queue) {
    throw new AppError(
      'Background job queue (Redis) is unavailable. Start Redis to queue indexing jobs.',
      503,
      'QUEUE_UNAVAILABLE'
    );
  }

  const job = await queue.add(
    'index-repository',
    {
      indexingJobId: indexingJobId.toString(),
      repositoryId: repositoryId.toString(),
      workspaceId: workspaceId.toString(),
      userId: userId.toString(),
      branch,
      mode,
    },
    {
      jobId: `repo-index-${indexingJobId.toString()}`,
    }
  );

  return {
    jobId: job.id,
    queue: QUEUE_NAMES.REPO_INDEXING,
  };
}

export async function cancelQueuedIndexingJob(bullmqJobId) {
  const queue = getRepoIndexingQueue();
  if (!queue || !bullmqJobId) {
    return false;
  }
  try {
    const job = await queue.getJob(bullmqJobId);
    if (!job) return false;
    const state = await job.getState();
    if (state === 'waiting' || state === 'delayed') {
      await job.remove();
      return true;
    }
    return false;
  } catch {
    return false;
  }
}
