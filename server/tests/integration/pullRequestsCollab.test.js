import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import request from 'supertest';
import { MockAIProvider } from '../../src/ai/providers/mockProvider.js';
import { createApp } from '../../src/app.js';
import { CollaborationComment } from '../../src/models/CollaborationComment.js';
import { Notification } from '../../src/models/Notification.js';
import { PullRequestReview } from '../../src/models/PullRequestReview.js';
import { User } from '../../src/models/User.js';
import { encryptText } from '../../src/utils/crypto.js';
import { clearTestDb, startTestDb, stopTestDb } from '../helpers/mongoTestDb.js';

function createMockGitHub() {
  const submittedReviews = [];
  const postedComments = [];

  return {
    submittedReviews,
    postedComments,
    createOAuthAuthorizeUrl: () => ({ authorizeUrl: 'https://github.com/login/oauth/authorize', nonce: 'n' }),
    verifyOAuthState: () => ({ userId: 'u', redirectTo: '/settings/github' }),
    exchangeCodeForToken: async () => ({ accessToken: 'tok', scope: 'repo' }),
    getAuthenticatedUser: async () => ({ githubId: '1', username: 'octo' }),
    listAccessibleRepositories: async () => [],
    getRepository: async (_t, owner, name) => ({
      githubRepoId: 7001,
      owner,
      name,
      fullName: `${owner}/${name}`,
      description: 'Batch 2 PR repo',
      isPrivate: false,
      htmlUrl: `https://github.com/${owner}/${name}`,
      defaultBranch: 'main',
      language: 'JavaScript',
      starsCount: 5,
      forksCount: 1,
      openIssuesCount: 0,
      sizeKb: 50,
    }),
    listBranches: async () => [{ name: 'main', protected: false, commitSha: 'base-sha' }],
    getRepositoryContent: async () => ({ type: 'dir', path: '', isEmptyRepository: false, entries: [] }),
    listCommits: async () => ({ items: [], isEmptyRepository: false }),
    getGitTree: async () => ({ sha: 'tree1', truncated: false, isEmptyRepository: false, tree: [] }),
    getBlobContent: async () => ({ isBinary: false, content: '', size: 0 }),
    listPullRequests: async () => [
      {
        number: 42,
        title: 'Add auth middleware',
        state: 'open',
        draft: false,
        merged: false,
        authorLogin: 'alice',
        baseBranch: 'main',
        headBranch: 'feat/auth',
        headSha: 'head-sha-42',
        htmlUrl: 'https://github.com/octo/pr-repo/pull/42',
      },
    ],
    getPullRequest: async (_t, _o, _r, pullNumber) => ({
      number: Number(pullNumber),
      title: 'Add auth middleware',
      body: 'Implements JWT guard.',
      state: 'open',
      draft: false,
      merged: false,
      authorLogin: 'alice',
      baseBranch: 'main',
      headBranch: 'feat/auth',
      headSha: 'head-sha-42',
      additions: 10,
      deletions: 2,
      changedFiles: 1,
      htmlUrl: 'https://github.com/octo/pr-repo/pull/42',
    }),
    listPullRequestFiles: async () => [
      {
        filePath: 'src/auth.js',
        status: 'modified',
        additions: 10,
        deletions: 2,
        changes: 12,
        patch:
          '@@ -1,2 +1,4 @@\n export function check(tok) {\n+  const api_key = "super_secret_token_99999";\n+  return Boolean(tok);\n }',
      },
    ],
    listPullRequestReviews: async () => [
      {
        id: 900,
        userLogin: 'reviewer1',
        state: 'COMMENTED',
        body: 'Looks promising.',
        submittedAt: new Date().toISOString(),
      },
    ],
    submitPullRequestReview: async (accessToken, _o, _r, pullNumber, payload) => {
      if (!accessToken) throw new Error('Token required');
      submittedReviews.push({ pullNumber, ...payload, accessToken });
      return {
        id: 1001,
        state: payload.event,
        body: payload.body,
        htmlUrl: `https://github.com/octo/pr-repo/pull/${pullNumber}#pullrequestreview-1001`,
        submittedAt: new Date().toISOString(),
      };
    },
    createPullRequestComment: async (accessToken, _o, _r, pullNumber, payload) => {
      if (!accessToken) throw new Error('Token required');
      postedComments.push({ pullNumber, ...payload, accessToken });
      return {
        id: 2001,
        body: payload.body,
        htmlUrl: `https://github.com/octo/pr-repo/pull/${pullNumber}#issuecomment-2001`,
        createdAt: new Date().toISOString(),
        isInline: Boolean(payload.commitId && payload.path && payload.line),
      };
    },
  };
}

async function registerUser(app, name, email) {
  const agent = request.agent(app);
  const res = await agent.post('/api/v1/auth/register').send({ name, email, password: 'Password123!' });
  return {
    agent,
    csrf: res.body.data.csrfToken,
    userId: res.body.data.user._id,
  };
}

async function linkGitHubToken(userId, username = 'octo-user', token = 'gh-token-abc') {
  await User.updateOne(
    { _id: userId },
    {
      $set: {
        github: {
          connected: true,
          githubId: `gh-${userId}`,
          username,
          tokenStatus: 'active',
          accessTokenEncrypted: encryptText(token),
          connectedAt: new Date(),
        },
      },
    }
  );
}

describe('Phase 5 Batch 2: GitHub PRs, AI PR Reviews, Collaboration & Notifications', () => {
  beforeAll(async () => {
    await startTestDb();
  }, 60000);

  afterAll(async () => {
    await stopTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  it('lists PRs, runs AI PR review with deterministic secret check & deduplication, never auto-publishes, and publishes explicitly', async () => {
    const githubService = createMockGitHub();
    const queuedJobs = [];
    const aiProvider = new MockAIProvider({ dimensions: 16 });
    aiProvider.generateChatCompletion = async () => ({
      content: '{}',
      parsedJson: {
        summary: 'Detected security & null-check concerns.',
        findings: [
          {
            title: 'Guard null token input',
            severity: 'medium',
            category: 'bug',
            filePath: 'src/auth.js',
            startLine: 3,
            endLine: 3,
            explanation: 'Confirm non-string tokens do not bypass checks.',
            recommendation: 'Check typeof tok === "string".',
          },
          {
            title: 'Consider rate limiting auth checks',
            severity: 'low',
            category: 'performance',
            filePath: 'src/other.js',
            startLine: 10,
            endLine: 12,
            explanation: 'High request volume may spike CPU.',
            recommendation: 'Apply rate limiting.',
          },
        ],
        assumptions: ['Assumes public endpoint calls check().'],
      },
    });

    const app = createApp({
      repository: {
        githubService,
        pullRequests: {
          githubService,
          aiProvider,
          enqueueAnalysisJob: async (payload) => {
            queuedJobs.push(payload);
            return { jobId: 'pr-job-1', queue: 'repomind-repo-analysis', jobType: payload.jobType };
          },
        },
      },
    });

    const owner = await registerUser(app, 'Alice Owner', 'alice@repomind.dev');
    const dev = await registerUser(app, 'Bob Dev', 'bob@repomind.dev');
    const wsRes = await owner.agent
      .post('/api/v1/workspaces')
      .set('X-CSRF-Token', owner.csrf)
      .send({ name: 'PR Workspace' });
    const workspaceId = wsRes.body.data.workspace._id;

    await owner.agent
      .post(`/api/v1/workspaces/${workspaceId}/members`)
      .set('X-CSRF-Token', owner.csrf)
      .send({ email: 'bob@repomind.dev', role: 'developer' });

    const repoRes = await owner.agent
      .post(`/api/v1/workspaces/${workspaceId}/repositories`)
      .set('X-CSRF-Token', owner.csrf)
      .send({ owner: 'octo', repo: 'pr-repo' });
    const repoId = repoRes.body.data.repository._id;

    // Fetch PR list & details
    const listRes = await owner.agent.get(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/pulls`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.pullRequests[0].number).toBe(42);

    const detailRes = await owner.agent.get(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/pulls/42`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.files).toHaveLength(1);
    expect(detailRes.body.data.githubReviews).toHaveLength(1);

    // Run AI PR review (must NEVER auto-publish to GitHub!)
    const reviewRes = await owner.agent
      .post(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/pulls/42/reviews/ai`)
      .set('X-CSRF-Token', owner.csrf)
      .send({});
    expect(reviewRes.status).toBe(201);
    const review = reviewRes.body.data.review;
    expect(review.status).toBe('completed');
    expect(review.findings).toHaveLength(3); // 1 deterministic secret + 2 AI findings
    expect(review.findings.some((f) => f.category === 'security' && f.verificationStatus === 'verified_diff')).toBe(true);
    expect(review.findings.some((f) => f.filePath === 'src/auth.js' && f.verificationStatus === 'verified_diff')).toBe(true);
    expect(review.findings.some((f) => f.filePath === 'src/other.js' && f.verificationStatus === 'ai_inferred')).toBe(true);
    expect(githubService.postedComments).toHaveLength(0);
    expect(githubService.submittedReviews).toHaveLength(0);

    // Re-running AI review skips duplicate findings
    const reReviewRes = await owner.agent
      .post(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/pulls/42/reviews/ai`)
      .set('X-CSRF-Token', owner.csrf)
      .send({});
    expect(reReviewRes.status).toBe(201);
    expect(reReviewRes.body.data.review.findings).toHaveLength(0);
    expect(reReviewRes.body.data.review.duplicateSkippedCount).toBe(3);

    // Async queue mode
    const asyncRes = await owner.agent
      .post(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/pulls/42/reviews/ai`)
      .set('X-CSRF-Token', owner.csrf)
      .send({ async: true });
    expect(asyncRes.status).toBe(202);
    expect(queuedJobs[0].jobType).toBe('pr-review');

    // Developer WITHOUT connected GitHub token MUST NOT publish using Owner's token
    const targetFinding = review.findings[0];
    const unauthPub = await dev.agent
      .post(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/pulls/42/reviews/ai/${review._id}/findings/${targetFinding._id}/publish`)
      .set('X-CSRF-Token', dev.csrf)
      .send({});
    expect(unauthPub.status).toBe(400);
    expect(githubService.postedComments).toHaveLength(0);

    // Link Owner's GitHub token & explicitly publish finding + full review
    await linkGitHubToken(owner.userId, 'alice-gh', 'alice-secret-token');
    const pubFinding = await owner.agent
      .post(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/pulls/42/reviews/ai/${review._id}/findings/${targetFinding._id}/publish`)
      .set('X-CSRF-Token', owner.csrf)
      .send({});
    expect(pubFinding.status).toBe(201);
    expect(githubService.postedComments).toHaveLength(1);
    expect(githubService.postedComments[0].accessToken).toBe('alice-secret-token');

    // Re-publishing same finding returns 409
    const dupPub = await owner.agent
      .post(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/pulls/42/reviews/ai/${review._id}/findings/${targetFinding._id}/publish`)
      .set('X-CSRF-Token', owner.csrf)
      .send({});
    expect(dupPub.status).toBe(409);

    const ghRev = await owner.agent
      .post(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/pulls/42/reviews/github`)
      .set('X-CSRF-Token', owner.csrf)
      .send({ event: 'REQUEST_CHANGES', body: 'Please remove hardcoded secret.', reviewId: review._id });
    expect(ghRev.status).toBe(201);
    expect(githubService.submittedReviews).toHaveLength(1);

    // Mark finding resolved
    const resFinding = await dev.agent
      .patch(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/pulls/42/reviews/ai/${review._id}/findings/${targetFinding._id}`)
      .set('X-CSRF-Token', dev.csrf)
      .send({ resolutionStatus: 'resolved' });
    expect(resFinding.status).toBe(200);
    expect(resFinding.body.data.review.findings.find((f) => f._id === targetFinding._id).resolutionStatus).toBe('resolved');
  });

  it('supports collaboration comments, @mentions, RBAC permissions, notifications isolation, and cascading cleanup', async () => {
    const githubService = createMockGitHub();
    const app = createApp({
      repository: {
        githubService,
        pullRequests: { githubService, aiProvider: new MockAIProvider({ dimensions: 8 }) },
      },
    });

    const owner = await registerUser(app, 'Alice Owner', 'alice@repomind.dev');
    const dev = await registerUser(app, 'Bob Developer', 'bob@repomind.dev');
    const outsider = await registerUser(app, 'Eve Outsider', 'eve@repomind.dev');

    const wsRes = await owner.agent
      .post('/api/v1/workspaces')
      .set('X-CSRF-Token', owner.csrf)
      .send({ name: 'Collab Workspace' });
    const workspaceId = wsRes.body.data.workspace._id;

    await owner.agent
      .post(`/api/v1/workspaces/${workspaceId}/members`)
      .set('X-CSRF-Token', owner.csrf)
      .send({ email: 'bob@repomind.dev', role: 'developer' });

    const repoRes = await owner.agent
      .post(`/api/v1/workspaces/${workspaceId}/repositories`)
      .set('X-CSRF-Token', owner.csrf)
      .send({ owner: 'octo', repo: 'pr-repo' });
    const repoId = repoRes.body.data.repository._id;

    // Owner comments and mentions @bob -> creates mention notification for Bob
    const commentRes = await owner.agent
      .post(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/comments`)
      .set('X-CSRF-Token', owner.csrf)
      .send({ targetType: 'pr', pullNumber: 42, body: 'Hey @bob please verify this edge case.' });
    expect(commentRes.status).toBe(201);
    const commentId = commentRes.body.data.comment._id;
    expect(commentRes.body.data.comment.mentions).toHaveLength(1);

    // Bob cannot delete Alice's comment (403)
    const denyDelete = await dev.agent
      .delete(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/comments/${commentId}`)
      .set('X-CSRF-Token', dev.csrf);
    expect(denyDelete.status).toBe(403);

    // Bob CAN resolve the discussion status
    const resolveRes = await dev.agent
      .patch(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/comments/${commentId}`)
      .set('X-CSRF-Token', dev.csrf)
      .send({ status: 'resolved' });
    expect(resolveRes.status).toBe(200);
    expect(resolveRes.body.data.comment.status).toBe('resolved');

    // Bob receives mention notification
    const bobNotifs = await dev.agent.get('/api/v1/notifications');
    expect(bobNotifs.status).toBe(200);
    expect(bobNotifs.body.data.unreadCount).toBe(1);
    expect(bobNotifs.body.data.notifications[0].type).toBe('mention');
    const notifId = bobNotifs.body.data.notifications[0]._id;

    // Outsider cannot read Bob's notification or access workspace PRs/comments
    const outsiderRead = await outsider.agent
      .patch(`/api/v1/notifications/${notifId}/read`)
      .set('X-CSRF-Token', outsider.csrf);
    expect(outsiderRead.status).toBe(404);
    expect((await outsider.agent.get(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/pulls`)).status).toBe(403);
    expect((await outsider.agent.get(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/comments`)).status).toBe(403);

    // Bob marks notification read
    const readRes = await dev.agent
      .patch(`/api/v1/notifications/${notifId}/read`)
      .set('X-CSRF-Token', dev.csrf);
    expect(readRes.status).toBe(200);
    expect(readRes.body.data.unreadCount).toBe(0);

    // Delete repository cascades PR reviews, comments, and notifications
    await PullRequestReview.create({ workspaceId, repositoryId: repoId, pullNumber: 42, createdBy: owner.userId, status: 'completed' });
    const delRes = await owner.agent
      .delete(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}`)
      .set('X-CSRF-Token', owner.csrf);
    expect(delRes.status).toBe(200);
    expect(await PullRequestReview.countDocuments({ repositoryId: repoId })).toBe(0);
    expect(await CollaborationComment.countDocuments({ repositoryId: repoId })).toBe(0);
    expect(await Notification.countDocuments({ repositoryId: repoId })).toBe(0);
  });
});
