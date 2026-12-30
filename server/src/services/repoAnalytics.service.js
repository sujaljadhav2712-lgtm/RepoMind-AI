import { CodeChunk } from '../models/CodeChunk.js';
import { DependencyAnalysis } from '../models/DependencyAnalysis.js';
import { INDEXING_JOB_STATUSES, IndexingJob } from '../models/IndexingJob.js';
import { RepoAnalyticsSnapshot } from '../models/RepoAnalyticsSnapshot.js';
import { RepoFile } from '../models/RepoFile.js';
import { enqueueRepoAnalysisJob } from '../queues/analysisQueue.js';
import { publishWorkspaceEvent } from '../sockets/eventBus.js';
import { defaultGitHubService } from './github.service.js';
import {
  getUserGitHubAccessToken,
  markGitHubTokenStatus,
} from './githubAccount.service.js';
import { findWorkspaceRepositoryOrThrow } from './repository.service.js';

const SNAPSHOT_TTL_MS = 10 * 60 * 1000;

function getIsoWeekStart(dateStr) {
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return null;
  const day = d.getUTCDay();
  const diff = (day === 0 ? -6 : 1) - day;
  d.setUTCDate(d.getUTCDate() + diff);
  return d.toISOString().slice(0, 10);
}

function buildDirectoryAndLanguageStats(repoFiles = []) {
  const langMap = new Map();
  const dirMap = new Map();
  const allDirs = new Set();

  let totalLines = 0;
  let totalCodeBytes = 0;
  let maxDepth = 0;

  for (const file of repoFiles) {
    const lang = file.language || 'unknown';
    const bytes = Number(file.sizeBytes || 0);
    const lines = Number(file.lineCount || 0);
    totalLines += lines;
    totalCodeBytes += bytes;

    if (!langMap.has(lang)) {
      langMap.set(lang, { language: lang, fileCount: 0, lineCount: 0, sizeBytes: 0 });
    }
    const lEntry = langMap.get(lang);
    lEntry.fileCount += 1;
    lEntry.lineCount += lines;
    lEntry.sizeBytes += bytes;

    const normalized = String(file.filePath || '').replace(/\\/g, '/');
    const segments = normalized.split('/').filter(Boolean);
    const depth = Math.max(0, segments.length - 1);
    if (depth > maxDepth) maxDepth = depth;

    for (let i = 1; i < segments.length; i += 1) {
      allDirs.add(segments.slice(0, i).join('/'));
    }

    const topDir = segments.length > 1 ? segments[0] : '(root)';
    if (!dirMap.has(topDir)) {
      dirMap.set(topDir, { directory: topDir, fileCount: 0, lineCount: 0, sizeBytes: 0 });
    }
    const dEntry = dirMap.get(topDir);
    dEntry.fileCount += 1;
    dEntry.lineCount += lines;
    dEntry.sizeBytes += bytes;
  }

  const languageDistribution = Array.from(langMap.values())
    .map((entry) => ({
      ...entry,
      percentage:
        repoFiles.length > 0
          ? Number(((entry.fileCount / repoFiles.length) * 100).toFixed(1))
          : 0,
    }))
    .sort((a, b) => b.fileCount - a.fileCount || b.lineCount - a.lineCount);

  const directoryBreakdown = Array.from(dirMap.values())
    .sort((a, b) => b.fileCount - a.fileCount || a.directory.localeCompare(b.directory))
    .slice(0, 20);

  return {
    totalLines,
    totalCodeBytes,
    totalDirectories: allDirs.size,
    maxDirectoryDepth: maxDepth,
    averageFileLines: repoFiles.length > 0 ? Math.round(totalLines / repoFiles.length) : 0,
    languageDistribution,
    directoryBreakdown,
  };
}

function summarizeCommitsAndContributors(commits = []) {
  const weekMap = new Map();
  const contributorMap = new Map();
  let lastCommitDate = null;

  for (const commit of commits) {
    if (commit.date) {
      if (!lastCommitDate || new Date(commit.date) > new Date(lastCommitDate)) {
        lastCommitDate = commit.date;
      }
      const week = getIsoWeekStart(commit.date);
      if (week) {
        weekMap.set(week, (weekMap.get(week) || 0) + 1);
      }
    }

    const key = commit.authorLogin || commit.authorName || 'Unknown';
    if (!contributorMap.has(key)) {
      contributorMap.set(key, {
        name: commit.authorName || key,
        login: commit.authorLogin || null,
        avatarUrl: commit.authorAvatarUrl || null,
        commits: 0,
      });
    }
    contributorMap.get(key).commits += 1;
  }

  const weekly = Array.from(weekMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-12)
    .map(([weekStart, count]) => ({ weekStart, count }));

  const totalSampled = commits.length;
  const contributors = Array.from(contributorMap.values())
    .sort((a, b) => b.commits - a.commits)
    .slice(0, 15)
    .map((c) => ({
      ...c,
      percentage: totalSampled > 0 ? Number(((c.commits / totalSampled) * 100).toFixed(1)) : 0,
    }));

  return { lastCommitDate, weekly, contributors };
}

function buildHealthSummary({ repoDoc, indexingStats, commitActivity, depAnalysis }) {
  const factors = [];
  const unavailableSignals = [];
  let scoredCount = 0;
  let scoreTotal = 0;

  const addFactor = (key, label, status, detail, points) => {
    factors.push({ key, label, status, detail });
    if (status === 'unavailable') {
      unavailableSignals.push(label);
    } else {
      scoredCount += 1;
      scoreTotal += points;
    }
  };

  // 1. Indexing coverage
  if (repoDoc.indexingStatus === 'completed' && indexingStats.indexedFiles > 0) {
    addFactor(
      'indexing',
      'RAG Index Coverage',
      'good',
      `${indexingStats.indexedFiles} file(s) and ${indexingStats.totalChunks} chunk(s) indexed.`,
      100
    );
  } else if (repoDoc.indexingStatus === 'failed') {
    addFactor(
      'indexing',
      'RAG Index Coverage',
      'critical',
      'Latest indexing run failed. Re-index to restore AST & semantic intelligence.',
      20
    );
  } else {
    addFactor(
      'indexing',
      'RAG Index Coverage',
      'unavailable',
      'Branch has not been indexed yet; file LOC and AST metrics are unavailable.',
      0
    );
  }

  // 2. Repository Sync Freshness
  if (repoDoc.syncStatus === 'completed' && repoDoc.lastSyncedAt) {
    addFactor(
      'sync',
      'Metadata Sync Status',
      'good',
      `Repository metadata synced on ${new Date(repoDoc.lastSyncedAt).toISOString().slice(0, 10)}.`,
      100
    );
  } else if (repoDoc.syncStatus === 'failed') {
    addFactor(
      'sync',
      'Metadata Sync Status',
      'warning',
      'Latest repository sync failed.',
      40
    );
  } else {
    addFactor(
      'sync',
      'Metadata Sync Status',
      'unavailable',
      'Repository has not completed a sync yet.',
      0
    );
  }

  // 3. Commit Activity (only when verified from GitHub)
  if (commitActivity.available && commitActivity.lastCommitDate) {
    const daysAgo = Math.floor(
      (Date.now() - new Date(commitActivity.lastCommitDate).getTime()) / (1000 * 60 * 60 * 24)
    );
    if (daysAgo <= 30) {
      addFactor(
        'activity',
        'Commit Activity',
        'good',
        `Active development — last commit ${daysAgo} day(s) ago (${commitActivity.sampledCommits} sampled).`,
        100
      );
    } else if (daysAgo <= 120) {
      addFactor(
        'activity',
        'Commit Activity',
        'warning',
        `Moderate activity — last commit ${daysAgo} day(s) ago.`,
        65
      );
    } else {
      addFactor(
        'activity',
        'Commit Activity',
        'warning',
        `Low recent activity — last commit ${daysAgo} day(s) ago.`,
        35
      );
    }
  } else {
    addFactor(
      'activity',
      'Commit Activity',
      'unavailable',
      commitActivity.note || 'Commit history was not available from GitHub.',
      0
    );
  }

  // 4. Verified Dependency Vulnerabilities (only when verified via OSV.dev)
  if (depAnalysis && depAnalysis.status === 'completed' && depAnalysis.vulnerabilityCheckStatus === 'verified') {
    const vCount = depAnalysis.stats?.vulnerabilityCount || 0;
    if (vCount === 0) {
      addFactor(
        'vulnerabilities',
        'Dependency Advisories (OSV.dev)',
        'good',
        '0 known vulnerabilities reported across checked dependencies.',
        100
      );
    } else {
      addFactor(
        'vulnerabilities',
        'Dependency Advisories (OSV.dev)',
        'critical',
        `${vCount} verified advisory(ies) across ${depAnalysis.stats?.vulnerablePackageCount || 0} package(s).`,
        25
      );
    }
  } else {
    addFactor(
      'vulnerabilities',
      'Dependency Advisories (OSV.dev)',
      'unavailable',
      'Run verified dependency analysis to include vulnerability advisories.',
      0
    );
  }

  // Explicitly list signals RepoMind does not currently measure in Batch 1
  unavailableSignals.push('CI/CD build status', 'Unit test coverage', 'Pull request turnaround time');

  if (scoredCount < 2) {
    return {
      score: null,
      status: 'insufficient_data',
      summary:
        scoredCount === 0
          ? 'Insufficient verified signals to calculate a repository health score yet.'
          : 'At least 2 verified signals are required to calculate a meaningful health score.',
      factors,
      unavailableSignals,
    };
  }

  const score = Math.round(scoreTotal / scoredCount);
  const status = score >= 80 ? 'healthy' : score >= 50 ? 'needs_attention' : 'at_risk';
  return {
    score,
    status,
    summary: `Computed strictly from ${scoredCount} verified signal(s); unavailable signals are excluded.`,
    factors,
    unavailableSignals,
  };
}

export async function getRepositoryAnalytics(
  { workspaceId, repoId, userId, branch, refresh = false },
  { githubService = defaultGitHubService } = {}
) {
  const repoDoc = await findWorkspaceRepositoryOrThrow(workspaceId, repoId);
  const targetBranch = branch?.trim() || repoDoc.selectedBranch || repoDoc.defaultBranch;

  if (!refresh) {
    const cached = await RepoAnalyticsSnapshot.findOne({
      workspaceId: repoDoc.workspaceId,
      repositoryId: repoDoc._id,
      branch: targetBranch,
      status: 'completed',
    }).lean();

    if (
      cached &&
      cached.computedAt &&
      Date.now() - new Date(cached.computedAt).getTime() < SNAPSHOT_TTL_MS &&
      (!repoDoc.lastCommitSha || cached.commitSha === repoDoc.lastCommitSha)
    ) {
      return { cached: true, analytics: cached };
    }
  }

  const [repoFiles, totalChunks, indexingJobs, depAnalysis] = await Promise.all([
    RepoFile.find({
      workspaceId: repoDoc.workspaceId,
      repositoryId: repoDoc._id,
      branch: targetBranch,
    })
      .select('filePath language sizeBytes lineCount')
      .lean(),
    CodeChunk.countDocuments({
      workspaceId: repoDoc.workspaceId,
      repositoryId: repoDoc._id,
      branch: targetBranch,
    }),
    IndexingJob.find({ repositoryId: repoDoc._id, branch: targetBranch })
      .select('status')
      .lean(),
    DependencyAnalysis.findOne({
      workspaceId: repoDoc.workspaceId,
      repositoryId: repoDoc._id,
      branch: targetBranch,
    })
      .select('status stats vulnerabilityCheckStatus')
      .lean(),
  ]);

  const fileStats = buildDirectoryAndLanguageStats(repoFiles);

  const indexingStats = {
    indexingStatus: repoDoc.indexingStatus,
    lastIndexedAt: repoDoc.lastIndexedAt,
    totalJobs: indexingJobs.length,
    completedJobs: indexingJobs.filter((j) => j.status === INDEXING_JOB_STATUSES.COMPLETED).length,
    failedJobs: indexingJobs.filter((j) => j.status === INDEXING_JOB_STATUSES.FAILED).length,
    cancelledJobs: indexingJobs.filter((j) => j.status === INDEXING_JOB_STATUSES.CANCELLED).length,
    indexedFiles: repoFiles.length,
    skippedFiles: repoDoc.indexingStats?.skippedFiles || 0,
    totalChunks,
  };

  // Fetch commit activity & contributors from GitHub without fabricating missing data
  let commitActivity = {
    available: false,
    sampledCommits: 0,
    lastCommitDate: null,
    weekly: [],
    note: '',
  };
  let contributors = [];

  let tokenOwnerId = userId;
  let token = userId ? await getUserGitHubAccessToken(userId, { required: false }) : null;
  if (!token && repoDoc.importedBy) {
    tokenOwnerId = repoDoc.importedBy.toString();
    token = await getUserGitHubAccessToken(tokenOwnerId, { required: false });
  }

  try {
    const commitsRes = await githubService.listCommits(token, repoDoc.owner, repoDoc.name, {
      branch: targetBranch,
      page: 1,
      perPage: 100,
    });
    if (commitsRes.isEmptyRepository || commitsRes.items.length === 0) {
      commitActivity = {
        available: true,
        sampledCommits: 0,
        lastCommitDate: null,
        weekly: [],
        note: 'Repository branch currently has no commits.',
      };
    } else {
      const summarized = summarizeCommitsAndContributors(commitsRes.items);
      commitActivity = {
        available: true,
        sampledCommits: commitsRes.items.length,
        lastCommitDate: summarized.lastCommitDate,
        weekly: summarized.weekly,
        note: `Based on latest ${commitsRes.items.length} commit(s) from GitHub.`,
      };
      contributors = summarized.contributors;
    }
  } catch (error) {
    if (error?.code === 'GITHUB_TOKEN_INVALID' && tokenOwnerId) {
      await markGitHubTokenStatus(tokenOwnerId, 'revoked');
    }
    commitActivity = {
      available: false,
      sampledCommits: 0,
      lastCommitDate: null,
      weekly: [],
      note: `GitHub commit data unavailable: ${error.message}`,
    };
  }

  const health = buildHealthSummary({
    repoDoc,
    indexingStats,
    commitActivity,
    depAnalysis,
  });

  const saved = await RepoAnalyticsSnapshot.findOneAndUpdate(
    { workspaceId: repoDoc.workspaceId, repositoryId: repoDoc._id, branch: targetBranch },
    {
      $set: {
        generatedBy: userId || null,
        commitSha: repoDoc.lastCommitSha || null,
        status: 'completed',
        errorMessage: null,
        summary: {
          totalFiles: repoDoc.indexingStats?.totalFiles || repoFiles.length,
          indexedFiles: repoFiles.length,
          totalCodeBytes: fileStats.totalCodeBytes,
          totalLines: fileStats.totalLines,
          totalChunks,
          totalDirectories: fileStats.totalDirectories,
          maxDirectoryDepth: fileStats.maxDirectoryDepth,
          averageFileLines: fileStats.averageFileLines,
          dataSource: repoFiles.length > 0 ? 'indexed_files' : 'unindexed',
        },
        languageDistribution: fileStats.languageDistribution,
        directoryBreakdown: fileStats.directoryBreakdown,
        indexingStats,
        commitActivity,
        contributors,
        health,
        computedAt: new Date(),
      },
    },
    { upsert: true, new: true }
  ).lean();

  await publishWorkspaceEvent(workspaceId, 'repo:analysis:updated', {
    repositoryId: repoDoc._id.toString(),
    branch: targetBranch,
    type: 'analytics',
    status: 'completed',
  });

  return { cached: false, analytics: saved };
}

export async function queueRepoAnalyticsRefresh(
  { workspaceId, repoId, userId, branch },
  { enqueueAnalysisJob = enqueueRepoAnalysisJob } = {}
) {
  const repoDoc = await findWorkspaceRepositoryOrThrow(workspaceId, repoId);
  const targetBranch = branch?.trim() || repoDoc.selectedBranch || repoDoc.defaultBranch;

  const jobMeta = await enqueueAnalysisJob({
    jobType: 'repo-analytics',
    repositoryId: repoDoc._id,
    workspaceId: repoDoc.workspaceId,
    userId,
    branch: targetBranch,
    options: { refresh: true },
  });

  return { job: jobMeta, branch: targetBranch };
}
