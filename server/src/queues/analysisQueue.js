import { getRedisClient } from '../config/redis.js';
import { AppError } from '../utils/AppError.js';
import { createQueue } from './queueFactory.js';
import { QUEUE_NAMES } from './queueNames.js';

let analysisQueue = null;

export function getRepoAnalysisQueue() {
  const redis = getRedisClient();
  if (!redis || redis.status !== 'ready') {
    return null;
  }
  if (!analysisQueue) {
    analysisQueue = createQueue(QUEUE_NAMES.REPO_ANALYSIS, {
      attempts: 2,
      backoff: { type: 'exponential', delay: 3000 },
    });
  }
  return analysisQueue;
}

export async function closeRepoAnalysisQueue() {
  if (analysisQueue) {
    await analysisQueue.close();
    analysisQueue = null;
  }
}

export async function enqueueRepoAnalysisJob({
  jobType,
  repositoryId,
  workspaceId,
  userId,
  branch,
  options = {},
}) {
  const queue = getRepoAnalysisQueue();
  if (!queue) {
    throw new AppError(
      'Background job queue (Redis) is unavailable. Start Redis to queue analysis jobs.',
      503,
      'QUEUE_UNAVAILABLE'
    );
  }

  const job = await queue.add(
    jobType,
    {
      jobType,
      repositoryId: repositoryId.toString(),
      workspaceId: workspaceId.toString(),
      userId: userId ? userId.toString() : null,
      branch,
      options,
    },
    {
      jobId: `repo-analysis-${jobType}-${repositoryId.toString()}-${Date.now()}`,
    }
  );

  return {
    jobId: job.id,
    queue: QUEUE_NAMES.REPO_ANALYSIS,
    jobType,
  };
}
