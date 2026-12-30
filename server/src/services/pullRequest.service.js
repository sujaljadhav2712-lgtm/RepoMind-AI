import { createAIProvider } from '../ai/aiFactory.js';
import {
  buildHardenedSystemPrompt,
  formatUntrustedCodeContext,
} from '../ai/promptGuard.js';
import { CodeChunk } from '../models/CodeChunk.js';
import { PullRequestReview } from '../models/PullRequestReview.js';
import { RepoFile } from '../models/RepoFile.js';
import { User } from '../models/User.js';
import { redactSecretsInCode } from '../parsers/secretScanner.js';
import { enqueueRepoAnalysisJob } from '../queues/analysisQueue.js';
import { publishWorkspaceEvent } from '../sockets/eventBus.js';
import { AppError } from '../utils/AppError.js';
import { sha256 } from '../utils/crypto.js';
import { defaultGitHubService } from './github.service.js';
import {
  getUserGitHubAccessToken,
  markGitHubTokenStatus,
} from './githubAccount.service.js';
import { notifyWorkspaceMembers } from './notification.service.js';
import { findWorkspaceRepositoryOrThrow } from './repository.service.js';

const MAX_DIFF_CHARS_FOR_AI = 24000;

async function resolveReadToken(userId, repoDoc) {
  const actorToken = userId ? await getUserGitHubAccessToken(userId, { required: false }) : null;
  if (actorToken) {
    return { token: actorToken, tokenOwnerId: userId };
  }
  const importerId = repoDoc.importedBy?.toString();
  if (importerId && importerId !== userId?.toString()) {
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

async function runWithReadToken(userId, repoDoc, fn) {
  const { token, tokenOwnerId } = await resolveReadToken(userId, repoDoc);
  try {
    return await fn(token);
  } catch (error) {
    if (error?.code === 'GITHUB_TOKEN_INVALID' && tokenOwnerId) {
      await markGitHubTokenStatus(tokenOwnerId, 'revoked');
    }
    throw error;
  }
}

async function runWithActorWriteToken(userId, fn) {
  // Never fall back to another user's token for write actions on GitHub!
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

function buildFindingFingerprint({ filePath, startLine, category, title }) {
  const key = `${String(filePath).trim().toLowerCase()}|${startLine}|${String(category).toLowerCase()}|${String(title).trim().toLowerCase()}`;
  return sha256(key).slice(0, 24);
}

/**
 * Parses unified diff hunks into added lines (new-file line numbers) and sanitized diff text.
 */
function parsePatchAddedLines(patch = '') {
  const added = [];
  let newLine = 0;

  for (const rawLine of String(patch || '').split(/\r?\n/)) {
    const hunkMatch = rawLine.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (hunkMatch) {
      newLine = Number.parseInt(hunkMatch[1], 10) - 1;
      continue;
    }
    if (rawLine.startsWith('+++') || rawLine.startsWith('---')) {
      continue;
    }
    if (rawLine.startsWith('+')) {
      newLine += 1;
      added.push({ line: newLine, content: rawLine.slice(1) });
    } else if (!rawLine.startsWith('-')) {
      newLine += 1;
    }
  }

  return added;
}

function normalizeSeverity(raw) {
  const val = String(raw || '').toLowerCase();
  return ['critical', 'high', 'medium', 'low', 'info'].includes(val) ? val : 'medium';
}

function normalizeCategory(raw) {
  const val = String(raw || '').toLowerCase();
  return ['bug', 'security', 'performance', 'quality', 'maintainability'].includes(val)
    ? val
    : 'quality';
}

export async function listRepoPullRequests(
  { workspaceId, repoId, userId, query = {} },
  { githubService = defaultGitHubService } = {}
) {
  const repoDoc = await findWorkspaceRepositoryOrThrow(workspaceId, repoId);
  const state = ['open', 'closed', 'all'].includes(query.state) ? query.state : 'open';
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(50, Math.max(1, Number.parseInt(query.limit, 10) || 20));

  const pullRequests = await runWithReadToken(userId, repoDoc, (token) =>
    githubService.listPullRequests(token, repoDoc.owner, repoDoc.name, {
      state,
      page,
      perPage: limit,
    })
  );

  // Attach latest RepoMind AI review status badge per PR number
  const prNumbers = pullRequests.map((p) => p.number);
  const latestReviews = prNumbers.length
    ? await PullRequestReview.find({
        workspaceId: repoDoc.workspaceId,
        repositoryId: repoDoc._id,
        pullNumber: { $in: prNumbers },
      })
        .select('pullNumber status findings createdAt reviewPublishedToGitHub')
        .sort({ createdAt: -1 })
        .lean()
    : [];

  const reviewByPr = new Map();
  for (const r of latestReviews) {
    if (!reviewByPr.has(r.pullNumber)) {
      reviewByPr.set(r.pullNumber, {
        status: r.status,
        findingCount: r.findings?.length || 0,
        publishedToGitHub: Boolean(r.reviewPublishedToGitHub),
        analyzedAt: r.createdAt,
      });
    }
  }

  return {
    state,
    page,
    limit,
    pullRequests: pullRequests.map((pr) => ({
      ...pr,
      aiReview: reviewByPr.get(pr.number) || null,
    })),
  };
}

export async function getRepoPullRequestDetails(
  { workspaceId, repoId, pullNumber, userId },
  { githubService = defaultGitHubService } = {}
) {
  const repoDoc = await findWorkspaceRepositoryOrThrow(workspaceId, repoId);

  const [pullRequest, files, githubReviews, aiReviews] = await Promise.all([
    runWithReadToken(userId, repoDoc, (token) =>
      githubService.getPullRequest(token, repoDoc.owner, repoDoc.name, pullNumber)
    ),
    runWithReadToken(userId, repoDoc, (token) =>
      githubService.listPullRequestFiles(token, repoDoc.owner, repoDoc.name, pullNumber)
    ),
    runWithReadToken(userId, repoDoc, (token) =>
      githubService.listPullRequestReviews(token, repoDoc.owner, repoDoc.name, pullNumber)
    ),
    PullRequestReview.find({
      workspaceId: repoDoc.workspaceId,
      repositoryId: repoDoc._id,
      pullNumber,
    })
      .sort({ createdAt: -1 })
      .limit(10)
      .lean(),
  ]);

  return {
    pullRequest,
    files,
    githubReviews,
    aiReviews,
  };
}

export async function listRepoPrReviewHistory({ workspaceId, repoId, pullNumber }) {
  await findWorkspaceRepositoryOrThrow(workspaceId, repoId);
  const filter = { workspaceId, repositoryId: repoId };
  if (pullNumber !== undefined && pullNumber !== null) {
    filter.pullNumber = pullNumber;
  }
  return PullRequestReview.find(filter).sort({ createdAt: -1 }).limit(20).lean();
}

export async function runAutomatedPrReview(
  { workspaceId, repoId, pullNumber, userId, existingReviewId = null },
  { githubService = defaultGitHubService, aiProvider = null } = {}
) {
  const repoDoc = await findWorkspaceRepositoryOrThrow(workspaceId, repoId);
  const actor = userId ? await User.findById(userId).select('name').lean() : null;
  const actorName = actor?.name || 'System';

  let reviewDoc = existingReviewId
    ? await PullRequestReview.findOne({ _id: existingReviewId, workspaceId: repoDoc.workspaceId })
    : null;

  if (!reviewDoc) {
    reviewDoc = await PullRequestReview.create({
      workspaceId: repoDoc.workspaceId,
      repositoryId: repoDoc._id,
      pullNumber,
      createdBy: userId,
      status: 'running',
    });
  } else {
    reviewDoc.status = 'running';
    reviewDoc.errorMessage = null;
    await reviewDoc.save();
  }

  try {
    const [pr, files] = await Promise.all([
      runWithReadToken(userId, repoDoc, (token) =>
        githubService.getPullRequest(token, repoDoc.owner, repoDoc.name, pullNumber)
      ),
      runWithReadToken(userId, repoDoc, (token) =>
        githubService.listPullRequestFiles(token, repoDoc.owner, repoDoc.name, pullNumber)
      ),
    ]);

    reviewDoc.prTitle = pr.title;
    reviewDoc.prState = pr.state;
    reviewDoc.baseBranch = pr.baseBranch;
    reviewDoc.headBranch = pr.headBranch;
    reviewDoc.headSha = pr.headSha;

    // Prior fingerprints on this PR/commit to prevent duplicate findings across re-runs
    const priorReviews = await PullRequestReview.find({
      workspaceId: repoDoc.workspaceId,
      repositoryId: repoDoc._id,
      pullNumber,
      _id: { $ne: reviewDoc._id },
      status: 'completed',
    })
      .select('findings.fingerprint')
      .lean();

    const seenFingerprints = new Set();
    for (const prev of priorReviews) {
      for (const f of prev.findings || []) {
        if (f.fingerprint) seenFingerprints.add(f.fingerprint);
      }
    }

    const candidateFindings = [];
    const addedLineMap = new Map(); // filePath -> Set<lineNumber>
    let sanitizedDiffText = '';

    for (const file of files.slice(0, 30)) {
      if (!file.patch) continue;
      const addedLines = parsePatchAddedLines(file.patch);
      addedLineMap.set(file.filePath, new Set(addedLines.map((l) => l.line)));

      // Deterministic check: scan added lines for accidental hardcoded secrets BEFORE calling LLM
      for (const added of addedLines) {
        const scan = redactSecretsInCode(added.content);
        if (scan.redactionCount > 0) {
          candidateFindings.push({
            title: `Potential secret detected (${scan.matchedTypes.join(', ')})`,
            severity: 'critical',
            category: 'security',
            filePath: file.filePath,
            startLine: added.line,
            endLine: added.line,
            explanation: `Added line ${added.line} matched deterministic secret pattern(s): ${scan.matchedTypes.join(', ')}.`,
            recommendation: 'Remove the hardcoded secret immediately, rotate the credential, and load it from environment variables or a secret manager.',
            suggestedFix: scan.sanitizedContent,
            verificationStatus: 'verified_diff',
          });
        }
      }

      const { sanitizedContent: safePatch } = redactSecretsInCode(file.patch);
      if (sanitizedDiffText.length < MAX_DIFF_CHARS_FOR_AI) {
        sanitizedDiffText += `\n### File: ${file.filePath} (${file.status})\n\`\`\`diff\n${safePatch.slice(0, 4000)}\n\`\`\`\n`;
      }
    }

    // Gather relevant indexed AST/RAG context for changed files
    const changedPaths = files.map((f) => f.filePath).slice(0, 15);
    const [indexedFiles, relatedChunks] = await Promise.all([
      RepoFile.find({
        workspaceId: repoDoc.workspaceId,
        repositoryId: repoDoc._id,
        filePath: { $in: changedPaths },
      })
        .select('filePath language exports imports symbols')
        .lean(),
      CodeChunk.find({
        workspaceId: repoDoc.workspaceId,
        repositoryId: repoDoc._id,
        filePath: { $in: changedPaths },
      })
        .select('filePath startLine endLine symbolName content')
        .limit(10)
        .lean(),
    ]);

    let summary = `Analyzed ${files.length} changed file(s) in PR #${pullNumber}.`;
    let assumptions = [];

    if (sanitizedDiffText.trim()) {
      const provider = aiProvider || createAIProvider();
      const systemPrompt = buildHardenedSystemPrompt(
        `You are RepoMind's automated PR code reviewer analyzing PR #${pullNumber} ("${pr.title}") in "${repoDoc.fullName}".
Review ONLY the provided diff and indexed context. Never invent bugs in unseen code. Never publish automatically.
Return JSON with shape:
{
  "summary": "concise PR review summary",
  "findings": [
    {
      "title": "...",
      "severity": "critical|high|medium|low|info",
      "category": "bug|security|performance|quality|maintainability",
      "filePath": "exact path from diff",
      "startLine": 1,
      "endLine": 5,
      "explanation": "...",
      "recommendation": "...",
      "suggestedFix": "optional concise snippet"
    }
  ],
  "assumptions": ["explicit assumptions / unseen context"]
}`
      );

      const contextBlock = relatedChunks.length > 0 ? formatUntrustedCodeContext(relatedChunks) : 'No indexed repository context available for changed files.';
      const completion = await provider.generateChatCompletion({
        systemPrompt,
        jsonMode: true,
        messages: [
          {
            role: 'user',
            content: `PR #${pullNumber}: ${pr.title}\nBase: ${pr.baseBranch} <- Head: ${pr.headBranch}\n\nDiff:\n${sanitizedDiffText.slice(0, MAX_DIFF_CHARS_FOR_AI)}\n\nIndexed Context:\n${contextBlock}`,
          },
        ],
      });

      const parsed = completion.parsedJson || {};
      if (parsed.summary) summary = String(parsed.summary);
      if (Array.isArray(parsed.assumptions)) assumptions = parsed.assumptions.map(String).slice(0, 8);

      const indexedSet = new Set(indexedFiles.map((f) => f.filePath));
      const rawFindings = Array.isArray(parsed.findings) ? parsed.findings : [];
      for (const f of rawFindings) {
        if (!f || typeof f.filePath !== 'string' || !f.title) continue;
        const startLine = Math.max(1, Number.parseInt(f.startLine, 10) || 1);
        const endLine = Math.max(startLine, Number.parseInt(f.endLine, 10) || startLine);
        const diffLines = addedLineMap.get(f.filePath);
        let verificationStatus = 'ai_inferred';
        if (diffLines && diffLines.has(startLine)) {
          verificationStatus = 'verified_diff';
        } else if (indexedSet.has(f.filePath)) {
          verificationStatus = 'verified_ast';
        }
        candidateFindings.push({
          title: String(f.title),
          severity: normalizeSeverity(f.severity),
          category: normalizeCategory(f.category),
          filePath: f.filePath,
          startLine,
          endLine,
          explanation: String(f.explanation || f.description || ''),
          recommendation: String(f.recommendation || ''),
          suggestedFix: String(f.suggestedFix || ''),
          verificationStatus,
        });
      }
    } else {
      assumptions.push('No textual unified diffs were returned by GitHub for this PR.');
    }

    // Deduplicate findings inside this run and against prior completed reviews on the same PR
    const finalFindings = [];
    const localFingerprints = new Set();
    let duplicateSkippedCount = 0;

    for (const f of candidateFindings) {
      const fingerprint = buildFindingFingerprint(f);
      if (localFingerprints.has(fingerprint) || seenFingerprints.has(fingerprint)) {
        duplicateSkippedCount += 1;
        continue;
      }
      localFingerprints.add(fingerprint);
      finalFindings.push({
        ...f,
        fingerprint,
        resolutionStatus: 'open',
        publishedToGitHub: false,
      });
    }

    reviewDoc.status = 'completed';
    reviewDoc.summary = summary;
    reviewDoc.assumptions = assumptions;
    reviewDoc.filesAnalyzedCount = files.length;
    reviewDoc.duplicateSkippedCount = duplicateSkippedCount;
    reviewDoc.findings = finalFindings;
    reviewDoc.analyzedAt = new Date();
    await reviewDoc.save();

    await publishWorkspaceEvent(repoDoc.workspaceId, 'repo:pr-review:updated', {
      repositoryId: repoDoc._id.toString(),
      pullNumber,
      reviewId: reviewDoc._id.toString(),
      status: 'completed',
    });

    await notifyWorkspaceMembers({
      workspaceId: repoDoc.workspaceId,
      actorId: userId,
      actorName,
      repositoryId: repoDoc._id,
      type: 'pr_review_completed',
      title: `AI Review Complete: PR #${pullNumber}`,
      message: `${actorName} ran an AI review on "${pr.title}" (${finalFindings.length} new finding(s), ${duplicateSkippedCount} duplicate(s) skipped).`,
      linkPath: `/workspaces/${repoDoc.workspaceId}/repositories/${repoDoc._id}`,
      metadata: { pullNumber, reviewId: reviewDoc._id.toString(), findingCount: finalFindings.length },
      includeActor: true,
    });

    return reviewDoc.toObject();
  } catch (error) {
    reviewDoc.status = 'failed';
    reviewDoc.errorMessage = error.message;
    await reviewDoc.save();

    await publishWorkspaceEvent(repoDoc.workspaceId, 'repo:pr-review:updated', {
      repositoryId: repoDoc._id.toString(),
      pullNumber,
      reviewId: reviewDoc._id.toString(),
      status: 'failed',
      error: error.message,
    });

    await notifyWorkspaceMembers({
      workspaceId: repoDoc.workspaceId,
      actorId: userId,
      actorName,
      repositoryId: repoDoc._id,
      type: 'pr_review_failed',
      title: `AI Review Failed: PR #${pullNumber}`,
      message: error.message,
      linkPath: `/workspaces/${repoDoc.workspaceId}/repositories/${repoDoc._id}`,
      metadata: { pullNumber, reviewId: reviewDoc._id.toString() },
      includeActor: true,
    });

    throw error;
  }
}

export async function queueAutomatedPrReview(
  { workspaceId, repoId, pullNumber, userId },
  { enqueueAnalysisJob = enqueueRepoAnalysisJob } = {}
) {
  const repoDoc = await findWorkspaceRepositoryOrThrow(workspaceId, repoId);

  const reviewDoc = await PullRequestReview.create({
    workspaceId: repoDoc.workspaceId,
    repositoryId: repoDoc._id,
    pullNumber,
    createdBy: userId,
    status: 'queued',
  });

  const jobMeta = await enqueueAnalysisJob({
    jobType: 'pr-review',
    repositoryId: repoDoc._id,
    workspaceId: repoDoc.workspaceId,
    userId,
    branch: repoDoc.selectedBranch || repoDoc.defaultBranch,
    options: { pullNumber, reviewId: reviewDoc._id.toString() },
  });

  reviewDoc.bullmqJobId = jobMeta.jobId;
  await reviewDoc.save();

  return { job: jobMeta, review: reviewDoc.toObject() };
}

export async function updatePrFindingResolution({
  workspaceId,
  repoId,
  pullNumber,
  reviewId,
  findingId,
  resolutionStatus,
  userId,
}) {
  const repoDoc = await findWorkspaceRepositoryOrThrow(workspaceId, repoId);
  const reviewDoc = await PullRequestReview.findOne({
    _id: reviewId,
    workspaceId: repoDoc.workspaceId,
    repositoryId: repoDoc._id,
    pullNumber,
  });

  if (!reviewDoc) {
    throw new AppError('PR review not found', 404, 'PR_REVIEW_NOT_FOUND');
  }

  const finding = reviewDoc.findings.id(findingId);
  if (!finding) {
    throw new AppError('PR review finding not found', 404, 'FINDING_NOT_FOUND');
  }

  finding.resolutionStatus = resolutionStatus;
  finding.resolvedBy = resolutionStatus === 'open' ? null : userId;
  finding.resolvedAt = resolutionStatus === 'open' ? null : new Date();
  await reviewDoc.save();

  const actor = await User.findById(userId).select('name').lean();
  await notifyWorkspaceMembers({
    workspaceId: repoDoc.workspaceId,
    actorId: userId,
    actorName: actor?.name || 'Member',
    repositoryId: repoDoc._id,
    type: 'finding_resolved',
    title: `PR #${pullNumber} finding marked ${resolutionStatus}`,
    message: `${actor?.name || 'A member'} marked "${finding.title}" as ${resolutionStatus}.`,
    linkPath: `/workspaces/${repoDoc.workspaceId}/repositories/${repoDoc._id}`,
    metadata: { pullNumber, reviewId, findingId, resolutionStatus },
  });

  return reviewDoc.toObject();
}

export async function publishAiFindingToGitHub(
  { workspaceId, repoId, pullNumber, reviewId, findingId, userId, customBody = '' },
  { githubService = defaultGitHubService } = {}
) {
  const repoDoc = await findWorkspaceRepositoryOrThrow(workspaceId, repoId);
  const reviewDoc = await PullRequestReview.findOne({
    _id: reviewId,
    workspaceId: repoDoc.workspaceId,
    repositoryId: repoDoc._id,
    pullNumber,
  });

  if (!reviewDoc) {
    throw new AppError('PR review not found', 404, 'PR_REVIEW_NOT_FOUND');
  }

  const finding = reviewDoc.findings.id(findingId);
  if (!finding) {
    throw new AppError('PR review finding not found', 404, 'FINDING_NOT_FOUND');
  }
  if (finding.publishedToGitHub) {
    throw new AppError('This finding has already been published to GitHub.', 409, 'FINDING_ALREADY_PUBLISHED');
  }

  const body =
    customBody?.trim() ||
    `**[${finding.severity.toUpperCase()} | ${finding.category}] ${finding.title}** _(${finding.verificationStatus})_\n\nFile: \`${finding.filePath}:${finding.startLine}-${finding.endLine}\`\n\n${finding.explanation}${finding.recommendation ? `\n\n**Recommendation:** ${finding.recommendation}` : ''}`;

  const commentRes = await runWithActorWriteToken(userId, (token) =>
    githubService.createPullRequestComment(token, repoDoc.owner, repoDoc.name, pullNumber, {
      body,
      commitId: finding.verificationStatus === 'verified_diff' ? reviewDoc.headSha : undefined,
      path: finding.verificationStatus === 'verified_diff' ? finding.filePath : undefined,
      line: finding.verificationStatus === 'verified_diff' ? finding.startLine : undefined,
    })
  );

  finding.publishedToGitHub = true;
  finding.publishedAt = new Date();
  finding.githubCommentId = commentRes.id;
  finding.githubCommentUrl = commentRes.htmlUrl;
  await reviewDoc.save();

  const actor = await User.findById(userId).select('name').lean();
  await notifyWorkspaceMembers({
    workspaceId: repoDoc.workspaceId,
    actorId: userId,
    actorName: actor?.name || 'Member',
    repositoryId: repoDoc._id,
    type: 'pr_published',
    title: `Comment published to GitHub PR #${pullNumber}`,
    message: `${actor?.name || 'A member'} published finding "${finding.title}" to GitHub.`,
    linkPath: `/workspaces/${repoDoc.workspaceId}/repositories/${repoDoc._id}`,
    metadata: { pullNumber, reviewId, findingId, githubCommentUrl: commentRes.htmlUrl },
  });

  return { review: reviewDoc.toObject(), comment: commentRes };
}

export async function publishGitHubPrReview(
  { workspaceId, repoId, pullNumber, userId, event, body, commitId, reviewId = null },
  { githubService = defaultGitHubService } = {}
) {
  const repoDoc = await findWorkspaceRepositoryOrThrow(workspaceId, repoId);

  if ((event === 'REQUEST_CHANGES' || event === 'COMMENT') && !String(body || '').trim()) {
    throw new AppError(
      `Review body is required when submitting a ${event} review.`,
      400,
      'VALIDATION_ERROR'
    );
  }

  const submitted = await runWithActorWriteToken(userId, (token) =>
    githubService.submitPullRequestReview(token, repoDoc.owner, repoDoc.name, pullNumber, {
      commitId,
      event,
      body: String(body || ''),
    })
  );

  if (reviewId) {
    await PullRequestReview.updateOne(
      { _id: reviewId, workspaceId: repoDoc.workspaceId, repositoryId: repoDoc._id, pullNumber },
      {
        $set: {
          reviewPublishedToGitHub: true,
          githubReviewId: submitted.id,
          githubReviewEvent: submitted.state || event,
          githubReviewUrl: submitted.htmlUrl,
          githubReviewPublishedAt: new Date(),
          githubReviewPublishedBy: userId,
        },
      }
    );
  }

  const actor = await User.findById(userId).select('name').lean();
  await notifyWorkspaceMembers({
    workspaceId: repoDoc.workspaceId,
    actorId: userId,
    actorName: actor?.name || 'Member',
    repositoryId: repoDoc._id,
    type: 'pr_published',
    title: `Review submitted to PR #${pullNumber}`,
    message: `${actor?.name || 'A member'} submitted a ${event} review on ${repoDoc.fullName} #${pullNumber}.`,
    linkPath: `/workspaces/${repoDoc.workspaceId}/repositories/${repoDoc._id}`,
    metadata: { pullNumber, event, githubReviewUrl: submitted.htmlUrl },
  });

  return submitted;
}
