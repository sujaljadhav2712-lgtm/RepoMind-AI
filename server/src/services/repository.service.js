import mongoose from 'mongoose';
import { CodeChunk } from '../models/CodeChunk.js';
import { CodeReview } from '../models/CodeReview.js';
import { CollaborationComment } from '../models/CollaborationComment.js';
import { Conversation } from '../models/Conversation.js';
import { DebugSession } from '../models/DebugSession.js';
import { DependencyAnalysis } from '../models/DependencyAnalysis.js';
import { GeneratedArtifact } from '../models/GeneratedArtifact.js';
import { ImpactAnalysis } from '../models/ImpactAnalysis.js';
import { IndexingJob } from '../models/IndexingJob.js';
import { Notification } from '../models/Notification.js';
import { PullRequestReview } from '../models/PullRequestReview.js';
import { RepoAnalyticsSnapshot } from '../models/RepoAnalyticsSnapshot.js';
import { RepoFile } from '../models/RepoFile.js';
import { Repository, SYNC_STATUSES } from '../models/Repository.js';
import { enqueueRepoSyncJob } from '../queues/syncQueue.js';
import { AppError } from '../utils/AppError.js';
import { buildPaginationMeta, parsePagination } from '../utils/pagination.js';
import { defaultGitHubService } from './github.service.js';
import {
  getUserGitHubAccessToken,
  markGitHubTokenStatus,
} from './githubAccount.service.js';

async function executeWithGitHubToken(userId, fn) {
  const token = await getUserGitHubAccessToken(userId, { required: true });
  try {
    return await fn(token);
  } catch (error) {
    if (error?.code === 'GITHUB_TOKEN_INVALID') {
      await markGitHubTokenStatus(userId, 'revoked');
    }
    throw error;
  }
}

async function resolveRepositoryToken(userId, repoDoc) {
  const actorToken = await getUserGitHubAccessToken(userId, { required: false });
  if (actorToken) {
    return { token: actorToken, tokenOwnerId: userId };
  }

  const importerId = repoDoc.importedBy?.toString();
  if (importerId && importerId !== userId) {
    const importerToken = await getUserGitHubAccessToken(importerId, { required: false });
    if (importerToken) {
      return { token: importerToken, tokenOwnerId: importerId };
    }
  }

  if (repoDoc.isPrivate) {
    throw new AppError(
      'Private repository access requires an active GitHub connection',
      401,
      'GITHUB_NOT_CONNECTED'
    );
  }

  return { token: null, tokenOwnerId: null };
}

async function runForRepository(userId, repoDoc, fn) {
  const { token, tokenOwnerId } = await resolveRepositoryToken(userId, repoDoc);
  try {
    return await fn(token);
  } catch (error) {
    if (error?.code === 'GITHUB_TOKEN_INVALID' && tokenOwnerId) {
      await markGitHubTokenStatus(tokenOwnerId, 'revoked');
    }
    throw error;
  }
}

export async function listUserGitHubRepositories(
  userId,
  query = {},
  { githubService = defaultGitHubService } = {}
) {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const perPage = Math.min(100, Math.max(1, Number.parseInt(query.limit, 10) || 30));
  const search = query.search || '';
  const visibility = query.visibility || 'all';

  return executeWithGitHubToken(userId, (token) =>
    githubService.listAccessibleRepositories(token, { page, perPage, search, visibility })
  );
}

export async function importRepository(
  { workspaceId, userId, owner, repo, branch },
  { githubService = defaultGitHubService } = {}
) {
  const token = await getUserGitHubAccessToken(userId, { required: false });

  let ghRepo;
  try {
    ghRepo = await githubService.getRepository(token, owner, repo);
  } catch (error) {
    if (error?.code === 'GITHUB_TOKEN_INVALID') {
      await markGitHubTokenStatus(userId, 'revoked');
    }
    throw error;
  }

  const existing = await Repository.findOne({
    workspaceId,
    $or: [{ githubRepoId: ghRepo.githubRepoId }, { fullName: ghRepo.fullName }],
  });

  if (existing) {
    throw new AppError(
      `Repository '${ghRepo.fullName}' is already imported into this workspace`,
      409,
      'REPO_ALREADY_IMPORTED'
    );
  }

  const targetBranch = branch?.trim() || ghRepo.defaultBranch || 'main';
  let latestCommit = null;
  try {
    const commitRes = await githubService.listCommits(token, ghRepo.owner, ghRepo.name, {
      branch: targetBranch,
      page: 1,
      perPage: 1,
    });
    latestCommit = commitRes.items?.[0] || null;
  } catch (error) {
    // Allow importing empty repos without failing; rethrow missing explicit branch
    if (branch && error?.code === 'BRANCH_NOT_FOUND') {
      throw error;
    }
  }

  const created = await Repository.create({
    workspaceId,
    importedBy: userId,
    githubRepoId: ghRepo.githubRepoId,
    owner: ghRepo.owner,
    name: ghRepo.name,
    fullName: ghRepo.fullName,
    description: ghRepo.description,
    isPrivate: ghRepo.isPrivate,
    htmlUrl: ghRepo.htmlUrl,
    defaultBranch: ghRepo.defaultBranch,
    selectedBranch: targetBranch,
    language: ghRepo.language,
    starsCount: ghRepo.starsCount,
    forksCount: ghRepo.forksCount,
    openIssuesCount: ghRepo.openIssuesCount,
    sizeKb: ghRepo.sizeKb,
    lastCommitSha: latestCommit?.sha || null,
    lastCommitMessage: latestCommit?.message || null,
    lastSyncedAt: new Date(),
    syncStatus: SYNC_STATUSES.COMPLETED,
  });

  return created.toObject();
}

export async function listWorkspaceRepositories(workspaceId, query = {}) {
  const { page, limit, skip } = parsePagination(query);
  const filter = { workspaceId };

  if (query.search) {
    const escaped = String(query.search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [
      { fullName: { $regex: escaped, $options: 'i' } },
      { description: { $regex: escaped, $options: 'i' } },
    ];
  }

  if (query.language) {
    filter.language = String(query.language).trim();
  }

  const [items, total] = await Promise.all([
    Repository.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Repository.countDocuments(filter),
  ]);

  return {
    items,
    pagination: buildPaginationMeta({ page, limit, total }),
  };
}

export async function findWorkspaceRepositoryOrThrow(workspaceId, repoId) {
  if (!mongoose.isValidObjectId(repoId)) {
    throw new AppError('Invalid repository ID', 400, 'INVALID_IDENTIFIER');
  }

  const repo = await Repository.findOne({ _id: repoId, workspaceId });
  if (!repo) {
    throw new AppError('Repository not found in this workspace', 404, 'REPOSITORY_NOT_FOUND');
  }
  return repo;
}

export async function removeWorkspaceRepository(workspaceId, repoId) {
  const repo = await findWorkspaceRepositoryOrThrow(workspaceId, repoId);
  await Promise.all([
    CodeChunk.deleteMany({ repositoryId: repo._id, workspaceId }),
    RepoFile.deleteMany({ repositoryId: repo._id, workspaceId }),
    IndexingJob.deleteMany({ repositoryId: repo._id, workspaceId }),
    Conversation.deleteMany({ repositoryId: repo._id, workspaceId }),
    CodeReview.deleteMany({ repositoryId: repo._id, workspaceId }),
    DebugSession.deleteMany({ repositoryId: repo._id, workspaceId }),
    GeneratedArtifact.deleteMany({ repositoryId: repo._id, workspaceId }),
    DependencyAnalysis.deleteMany({ repositoryId: repo._id, workspaceId }),
    ImpactAnalysis.deleteMany({ repositoryId: repo._id, workspaceId }),
    RepoAnalyticsSnapshot.deleteMany({ repositoryId: repo._id, workspaceId }),
    PullRequestReview.deleteMany({ repositoryId: repo._id, workspaceId }),
    CollaborationComment.deleteMany({ repositoryId: repo._id, workspaceId }),
    Notification.deleteMany({ repositoryId: repo._id, workspaceId }),
    Repository.deleteOne({ _id: repo._id, workspaceId }),
  ]);
}

export async function selectRepositoryBranch(
  { workspaceId, repoId, userId, branch },
  { githubService = defaultGitHubService } = {}
) {
  const repoDoc = await findWorkspaceRepositoryOrThrow(workspaceId, repoId);
  const branches = await runForRepository(userId, repoDoc, (token) =>
    githubService.listBranches(token, repoDoc.owner, repoDoc.name, { page: 1, perPage: 100 })
  );

  if (branches.length > 0 && !branches.some((b) => b.name === branch)) {
    throw new AppError(`Branch '${branch}' does not exist on GitHub`, 404, 'BRANCH_NOT_FOUND');
  }

  repoDoc.selectedBranch = branch;
  await repoDoc.save();
  return repoDoc.toObject();
}

export async function getRepositoryBranches(
  { workspaceId, repoId, userId, query = {} },
  { githubService = defaultGitHubService } = {}
) {
  const repoDoc = await findWorkspaceRepositoryOrThrow(workspaceId, repoId);
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const perPage = Math.min(100, Math.max(1, Number.parseInt(query.limit, 10) || 50));

  const branches = await runForRepository(userId, repoDoc, (token) =>
    githubService.listBranches(token, repoDoc.owner, repoDoc.name, { page, perPage })
  );

  return {
    selectedBranch: repoDoc.selectedBranch,
    defaultBranch: repoDoc.defaultBranch,
    branches,
  };
}

export async function getRepositoryContents(
  { workspaceId, repoId, userId, branch, path = '' },
  { githubService = defaultGitHubService } = {}
) {
  const repoDoc = await findWorkspaceRepositoryOrThrow(workspaceId, repoId);
  const targetBranch = branch || repoDoc.selectedBranch || repoDoc.defaultBranch;

  return runForRepository(userId, repoDoc, (token) =>
    githubService.getRepositoryContent(token, repoDoc.owner, repoDoc.name, {
      branch: targetBranch,
      path,
    })
  );
}

export async function getRepositoryCommits(
  { workspaceId, repoId, userId, branch, query = {} },
  { githubService = defaultGitHubService } = {}
) {
  const repoDoc = await findWorkspaceRepositoryOrThrow(workspaceId, repoId);
  const targetBranch = branch || repoDoc.selectedBranch || repoDoc.defaultBranch;
  const { page, limit } = parsePagination(query, { page: 1, limit: 20, maxLimit: 100 });

  const result = await runForRepository(userId, repoDoc, (token) =>
    githubService.listCommits(token, repoDoc.owner, repoDoc.name, {
      branch: targetBranch,
      page,
      perPage: limit,
    })
  );

  return {
    branch: targetBranch,
    ...result,
    page,
    limit,
  };
}

export async function requestRepositorySync(
  { workspaceId, repoId, userId, branch },
  { enqueueSyncJob = enqueueRepoSyncJob } = {}
) {
  const repoDoc = await findWorkspaceRepositoryOrThrow(workspaceId, repoId);
  const targetBranch = branch?.trim() || repoDoc.selectedBranch || repoDoc.defaultBranch;

  const jobMeta = await enqueueSyncJob({
    repositoryId: repoDoc._id,
    workspaceId,
    userId,
    branch: targetBranch,
  });

  repoDoc.selectedBranch = targetBranch;
  repoDoc.syncStatus = SYNC_STATUSES.QUEUED;
  repoDoc.syncError = null;
  repoDoc.latestJobId = jobMeta.jobId;
  await repoDoc.save();

  return {
    repository: repoDoc.toObject(),
    job: jobMeta,
  };
}
