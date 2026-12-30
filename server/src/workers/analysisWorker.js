import { logger } from '../config/logger.js';
import { runDependencyAnalysis } from '../services/dependencyAnalysis.service.js';
import { defaultGitHubService } from '../services/github.service.js';
import { runAutomatedPrReview } from '../services/pullRequest.service.js';
import { getRepositoryAnalytics } from '../services/repoAnalytics.service.js';

/**
 * BullMQ processor for Phase 5 Batch 1 background repository analysis jobs
 * (dependency manifest/OSV/registry scans and repository analytics snapshots).
 */
export async function processRepoAnalysisJob(
  job,
  { githubService = defaultGitHubService, aiProvider = null, fetchImpl = globalThis.fetch } = {}
) {
  const { jobType, repositoryId, workspaceId, userId, branch, options = {} } = job.data || {};

  logger.info('Processing repo analysis job', { jobId: job.id, jobType, repositoryId, branch });

  if (jobType === 'dependency-analysis') {
    return runDependencyAnalysis(
      {
        workspaceId,
        repoId: repositoryId,
        userId,
        branch,
        checkRegistry: options.checkRegistry !== false,
        checkVulnerabilities: options.checkVulnerabilities !== false,
      },
      { githubService, fetchImpl }
    );
  }

  if (jobType === 'repo-analytics') {
    return getRepositoryAnalytics(
      {
        workspaceId,
        repoId: repositoryId,
        userId,
        branch,
        refresh: true,
      },
      { githubService }
    );
  }

  if (jobType === 'pr-review') {
    return runAutomatedPrReview(
      {
        workspaceId,
        repoId: repositoryId,
        pullNumber: options.pullNumber,
        userId,
        existingReviewId: options.reviewId || null,
      },
      { githubService, aiProvider }
    );
  }

  throw new Error(`Unsupported repository analysis jobType: ${jobType}`);
}
