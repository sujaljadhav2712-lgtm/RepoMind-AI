import { INDEXING_JOB_STATUSES, IndexingJob } from '../models/IndexingJob.js';
import { INDEXING_STATUSES } from '../models/Repository.js';
import {
  cancelQueuedIndexingJob,
  enqueueRepoIndexingJob,
} from '../queues/indexingQueue.js';
import { AppError } from '../utils/AppError.js';
import { findWorkspaceRepositoryOrThrow } from './repository.service.js';

export async function startRepositoryIndexing(
  { workspaceId, repoId, userId, branch, mode = 'incremental' },
  { enqueueIndexingJob = enqueueRepoIndexingJob } = {}
) {
  const repoDoc = await findWorkspaceRepositoryOrThrow(workspaceId, repoId);

  if (
    repoDoc.indexingStatus === INDEXING_STATUSES.QUEUED ||
    repoDoc.indexingStatus === INDEXING_STATUSES.INDEXING
  ) {
    throw new AppError(
      'An indexing job is already in progress for this repository',
      409,
      'INDEXING_ALREADY_ACTIVE'
    );
  }

  const targetBranch = branch?.trim() || repoDoc.selectedBranch || repoDoc.defaultBranch;

  const jobDoc = await IndexingJob.create({
    workspaceId: repoDoc.workspaceId,
    repositoryId: repoDoc._id,
    triggeredBy: userId,
    branch: targetBranch,
    mode,
    status: INDEXING_JOB_STATUSES.QUEUED,
    progress: 0,
    stage: 'queued',
  });

  try {
    const queueMeta = await enqueueIndexingJob({
      indexingJobId: jobDoc._id,
      repositoryId: repoDoc._id,
      workspaceId: repoDoc.workspaceId,
      userId,
      branch: targetBranch,
      mode,
    });

    jobDoc.bullmqJobId = queueMeta.jobId;
    await jobDoc.save();

    repoDoc.selectedBranch = targetBranch;
    repoDoc.indexingStatus = INDEXING_STATUSES.QUEUED;
    repoDoc.indexingProgress = 0;
    repoDoc.indexingStage = 'queued';
    repoDoc.indexingError = null;
    repoDoc.indexingJobId = jobDoc._id.toString();
    await repoDoc.save();

    return {
      repository: repoDoc.toObject(),
      indexingJob: jobDoc.toObject(),
    };
  } catch (error) {
    jobDoc.status = INDEXING_JOB_STATUSES.FAILED;
    jobDoc.errorMessage = error.message;
    jobDoc.completedAt = new Date();
    await jobDoc.save();
    throw error;
  }
}

export async function cancelRepositoryIndexing(
  { workspaceId, repoId },
  { cancelQueuedJob = cancelQueuedIndexingJob } = {}
) {
  const repoDoc = await findWorkspaceRepositoryOrThrow(workspaceId, repoId);

  const activeJob = await IndexingJob.findOne({
    repositoryId: repoDoc._id,
    status: { $in: [INDEXING_JOB_STATUSES.QUEUED, INDEXING_JOB_STATUSES.RUNNING] },
  }).sort({ createdAt: -1 });

  if (!activeJob) {
    throw new AppError('No active indexing job to cancel', 400, 'NO_ACTIVE_INDEXING_JOB');
  }

  activeJob.cancelRequested = true;
  const removedFromQueue = await cancelQueuedJob(activeJob.bullmqJobId);

  if (removedFromQueue || activeJob.status === INDEXING_JOB_STATUSES.QUEUED) {
    activeJob.status = INDEXING_JOB_STATUSES.CANCELLED;
    activeJob.stage = 'cancelled';
    activeJob.completedAt = new Date();
    repoDoc.indexingStatus = INDEXING_STATUSES.CANCELLED;
    repoDoc.indexingStage = 'cancelled';
    await repoDoc.save();
  }

  await activeJob.save();

  return {
    repository: repoDoc.toObject(),
    indexingJob: activeJob.toObject(),
  };
}

export async function getRepositoryIndexingStatus({ workspaceId, repoId }) {
  const repoDoc = await findWorkspaceRepositoryOrThrow(workspaceId, repoId);
  const recentJobs = await IndexingJob.find({ repositoryId: repoDoc._id })
    .sort({ createdAt: -1 })
    .limit(5)
    .lean();

  return {
    indexingStatus: repoDoc.indexingStatus,
    indexingProgress: repoDoc.indexingProgress,
    indexingStage: repoDoc.indexingStage,
    indexingError: repoDoc.indexingError,
    lastIndexedAt: repoDoc.lastIndexedAt,
    lastIndexedCommitSha: repoDoc.lastIndexedCommitSha,
    indexingStats: repoDoc.indexingStats,
    recentJobs,
  };
}
