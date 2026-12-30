import { getRedisClient } from '../config/redis.js';
import { AppError } from '../utils/AppError.js';
import { createQueue } from './queueFactory.js';
import { QUEUE_NAMES } from './queueNames.js';

let repoSyncQueue = null;

export function getRepoSyncQueue() {
  const redis = getRedisClient();
  if (!redis || redis.status !== 'ready') {
    return null;
  }
  if (!repoSyncQueue) {
    repoSyncQueue = createQueue(QUEUE_NAMES.REPO_SYNC);
  }
  return repoSyncQueue;
}

export async function closeRepoSyncQueue() {
  if (repoSyncQueue) {
    await repoSyncQueue.close();
    repoSyncQueue = null;
  }
}

export async function enqueueRepoSyncJob({ repositoryId, workspaceId, userId, branch }) {
  const queue = getRepoSyncQueue();
  if (!queue) {
    throw new AppError(
      'Background job queue (Redis) is unavailable. Start Redis to queue repository sync jobs.',
      503,
      'QUEUE_UNAVAILABLE'
    );
  }

  const job = await queue.add(
    'sync-repository',
    {
      repositoryId: repositoryId.toString(),
      workspaceId: workspaceId.toString(),
      userId: userId.toString(),
      branch,
    },
    {
      jobId: `repo-sync-${repositoryId.toString()}-${Date.now()}`,
    }
  );

  return {
    jobId: job.id,
    queue: QUEUE_NAMES.REPO_SYNC,
  };
}
