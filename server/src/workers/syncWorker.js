import { logger } from '../config/logger.js';
import { Repository, SYNC_STATUSES } from '../models/Repository.js';
import { defaultGitHubService } from '../services/github.service.js';
import {
  getUserGitHubAccessToken,
  markGitHubTokenStatus,
} from '../services/githubAccount.service.js';

/**
 * BullMQ processor for Phase 2 repository metadata/branch/commit synchronization.
 */
export async function processRepoSyncJob(
  job,
  { githubService = defaultGitHubService, onStatusChange } = {}
) {
  const { repositoryId, workspaceId, userId, branch } = job.data;

  const repoDoc = await Repository.findOne({ _id: repositoryId, workspaceId });
  if (!repoDoc) {
    logger.warn('Skipping sync job: repository no longer exists', { repositoryId, workspaceId });
    return { skipped: true };
  }

  repoDoc.syncStatus = SYNC_STATUSES.SYNCING;
  repoDoc.syncError = null;
  await repoDoc.save();

  let tokenOwnerId = userId;
  let token = await getUserGitHubAccessToken(userId, { required: false });
  if (!token && repoDoc.importedBy) {
    tokenOwnerId = repoDoc.importedBy.toString();
    token = await getUserGitHubAccessToken(tokenOwnerId, { required: false });
  }

  try {
    const targetBranch = branch || repoDoc.selectedBranch || repoDoc.defaultBranch;
    const ghRepo = await githubService.getRepository(token, repoDoc.owner, repoDoc.name);
    const commitsRes = await githubService.listCommits(token, repoDoc.owner, repoDoc.name, {
      branch: targetBranch,
      page: 1,
      perPage: 1,
    });
    const latestCommit = commitsRes.items?.[0] || null;

    repoDoc.description = ghRepo.description;
    repoDoc.isPrivate = ghRepo.isPrivate;
    repoDoc.defaultBranch = ghRepo.defaultBranch;
    repoDoc.selectedBranch = targetBranch;
    repoDoc.language = ghRepo.language;
    repoDoc.starsCount = ghRepo.starsCount;
    repoDoc.forksCount = ghRepo.forksCount;
    repoDoc.openIssuesCount = ghRepo.openIssuesCount;
    repoDoc.sizeKb = ghRepo.sizeKb;
    repoDoc.lastCommitSha = latestCommit?.sha || null;
    repoDoc.lastCommitMessage = latestCommit?.message || null;
    repoDoc.lastSyncedAt = new Date();
    repoDoc.syncStatus = SYNC_STATUSES.COMPLETED;
    repoDoc.syncError = null;
    await repoDoc.save();

    if (typeof onStatusChange === 'function') {
      await onStatusChange(repoDoc);
    }

    return {
      repositoryId: repoDoc._id.toString(),
      syncStatus: repoDoc.syncStatus,
      lastCommitSha: repoDoc.lastCommitSha,
    };
  } catch (error) {
    if (error?.code === 'GITHUB_TOKEN_INVALID' && tokenOwnerId) {
      await markGitHubTokenStatus(tokenOwnerId, 'revoked');
    }

    repoDoc.syncStatus = SYNC_STATUSES.FAILED;
    repoDoc.syncError = error.message;
    await repoDoc.save();

    if (typeof onStatusChange === 'function') {
      await onStatusChange(repoDoc);
    }

    throw error;
  }
}
