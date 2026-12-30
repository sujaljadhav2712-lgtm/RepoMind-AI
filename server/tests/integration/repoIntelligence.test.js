import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import request from 'supertest';
import { MockAIProvider } from '../../src/ai/providers/mockProvider.js';
import { createApp } from '../../src/app.js';
import { CodeChunk } from '../../src/models/CodeChunk.js';
import { DependencyAnalysis } from '../../src/models/DependencyAnalysis.js';
import { ImpactAnalysis } from '../../src/models/ImpactAnalysis.js';
import { IndexingJob } from '../../src/models/IndexingJob.js';
import { RepoAnalyticsSnapshot } from '../../src/models/RepoAnalyticsSnapshot.js';
import { RepoFile } from '../../src/models/RepoFile.js';
import { Repository } from '../../src/models/Repository.js';
import { clearTestDb, startTestDb, stopTestDb } from '../helpers/mongoTestDb.js';

function createMockGitHub({ commitShouldFail = false } = {}) {
  const files = {
    'sha-pkg': JSON.stringify({
      name: 'demo-repo',
      version: '1.0.0',
      dependencies: { express: '^4.18.2' },
      devDependencies: { jest: '^29.7.0' },
    }),
    'sha-lock': JSON.stringify({
      name: 'demo-repo',
      lockfileVersion: 3,
      packages: {
        '': { name: 'demo-repo', dependencies: { express: '^4.18.2' }, devDependencies: { jest: '^29.7.0' } },
        'node_modules/express': { version: '4.18.2', dependencies: { qs: '6.11.0' } },
        'node_modules/qs': { version: '6.11.0' },
        'node_modules/jest': { version: '29.7.0' },
      },
    }),
    'sha-req': 'requests==2.31.0\n',
  };

  return {
    createOAuthAuthorizeUrl: () => ({ authorizeUrl: 'https://github.com/login/oauth/authorize', nonce: 'n' }),
    verifyOAuthState: () => ({ userId: 'u', redirectTo: '/settings/github' }),
    exchangeCodeForToken: async () => ({ accessToken: 'tok', scope: 'repo' }),
    getAuthenticatedUser: async () => ({ githubId: '1', username: 'octo' }),
    listAccessibleRepositories: async () => [],
    getRepository: async (_t, owner, name) => ({
      githubRepoId: 5001,
      owner,
      name,
      fullName: `${owner}/${name}`,
      description: 'Phase 5 test repo',
      isPrivate: false,
      htmlUrl: `https://github.com/${owner}/${name}`,
      defaultBranch: 'main',
      language: 'JavaScript',
      starsCount: 10,
      forksCount: 2,
      openIssuesCount: 1,
      sizeKb: 100,
    }),
    listBranches: async () => [{ name: 'main', protected: false, commitSha: 'abc123' }],
    getRepositoryContent: async () => ({ type: 'dir', path: '', isEmptyRepository: false, entries: [] }),
    listCommits: async () => {
      if (commitShouldFail) {
        throw new Error('GitHub rate limit exceeded');
      }
      return {
        isEmptyRepository: false,
        items: [
          {
            sha: 'c1',
            shortSha: 'c1',
            message: 'feat: initial',
            authorName: 'Alice',
            authorLogin: 'alice',
            authorAvatarUrl: '',
            date: new Date().toISOString(),
            htmlUrl: '',
          },
          {
            sha: 'c2',
            shortSha: 'c2',
            message: 'fix: bug',
            authorName: 'Alice',
            authorLogin: 'alice',
            authorAvatarUrl: '',
            date: new Date().toISOString(),
            htmlUrl: '',
          },
          {
            sha: 'c3',
            shortSha: 'c3',
            message: 'docs: readme',
            authorName: 'Bob',
            authorLogin: 'bob',
            authorAvatarUrl: '',
            date: new Date(Date.now() - 8 * 86400000).toISOString(),
            htmlUrl: '',
          },
        ],
      };
    },
    getGitTree: async () => ({
      sha: 'tree-sha-1',
      truncated: false,
      isEmptyRepository: false,
      tree: [
        { path: 'package.json', type: 'blob', sha: 'sha-pkg', size: 120 },
        { path: 'package-lock.json', type: 'blob', sha: 'sha-lock', size: 300 },
        { path: 'requirements.txt', type: 'blob', sha: 'sha-req', size: 20 },
        { path: 'node_modules/express/package.json', type: 'blob', sha: 'sha-pkg', size: 120 },
      ],
    }),
    getBlobContent: async (_t, _o, _r, sha) => ({
      isBinary: false,
      content: files[sha] || '',
      size: (files[sha] || '').length,
    }),
  };
}

function createMockFetch({ unavailable = false } = {}) {
  return async (url, options = {}) => {
    if (unavailable) {
      throw new Error('Network offline');
    }
    if (url.includes('registry.npmjs.org/express/latest')) {
      return { ok: true, status: 200, json: async () => ({ version: '4.21.1' }) };
    }
    if (url.includes('registry.npmjs.org/jest/latest')) {
      return { ok: true, status: 200, json: async () => ({ version: '29.7.0' }) };
    }
    if (url.includes('pypi.org/pypi/requests/json')) {
      return { ok: true, status: 200, json: async () => ({ info: { version: '2.32.3' } }) };
    }
    if (url.includes('api.osv.dev/v1/querybatch')) {
      const body = JSON.parse(options.body || '{}');
      return {
        ok: true,
        status: 200,
        json: async () => ({
          results: (body.queries || []).map((q) =>
            q.package?.name === 'qs' ? { vulns: [{ id: 'GHSA-hrpp-h998-j3pp' }] } : {}
          ),
        }),
      };
    }
    if (url.includes('api.osv.dev/v1/vulns/GHSA-hrpp-h998-j3pp')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          id: 'GHSA-hrpp-h998-j3pp',
          summary: 'qs prototype pollution advisory',
          database_specific: { severity: 'HIGH' },
          affected: [{ ranges: [{ events: [{ fixed: '6.11.2' }] }] }],
        }),
      };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
}

async function seedIndexedFiles({ workspaceId, repositoryId, branch = 'main' }) {
  const f1 = await RepoFile.create({
    workspaceId,
    repositoryId,
    branch,
    filePath: 'src/utils/auth.js',
    blobSha: 'b1',
    language: 'javascript',
    sizeBytes: 300,
    lineCount: 15,
    imports: [],
    exports: ['verifyToken'],
    symbols: [{ name: 'verifyToken', type: 'function', startLine: 1, endLine: 10 }],
    contentHash: 'h1',
  });
  const f2 = await RepoFile.create({
    workspaceId,
    repositoryId,
    branch,
    filePath: 'src/middleware/guard.js',
    blobSha: 'b2',
    language: 'javascript',
    sizeBytes: 420,
    lineCount: 22,
    imports: ['../utils/auth'],
    exports: ['requireUser'],
    symbols: [{ name: 'requireUser', type: 'function', startLine: 3, endLine: 18 }],
    contentHash: 'h2',
  });
  const f3 = await RepoFile.create({
    workspaceId,
    repositoryId,
    branch,
    filePath: 'src/routes/users.js',
    blobSha: 'b3',
    language: 'javascript',
    sizeBytes: 510,
    lineCount: 25,
    imports: ['../middleware/guard'],
    exports: ['usersRouter'],
    symbols: [{ name: 'usersRouter', type: 'function', startLine: 2, endLine: 20 }],
    contentHash: 'h3',
  });

  await CodeChunk.insertMany([
    {
      workspaceId,
      repositoryId,
      repoFileId: f1._id,
      branch,
      filePath: f1.filePath,
      language: 'javascript',
      chunkIndex: 0,
      startLine: 1,
      endLine: 10,
      symbolName: 'verifyToken',
      symbolType: 'function',
      content: 'export function verifyToken(tok) {\n  return Boolean(tok);\n}',
      contentHash: 'ch1',
      embedding: [0.1, 0.2, 0.3],
    },
    {
      workspaceId,
      repositoryId,
      repoFileId: f2._id,
      branch,
      filePath: f2.filePath,
      language: 'javascript',
      chunkIndex: 0,
      startLine: 1,
      endLine: 10,
      symbolName: 'requireUser',
      symbolType: 'function',
      content: "import { verifyToken } from '../utils/auth';\nexport function requireUser(req) {\n  return verifyToken(req.token);\n}",
      contentHash: 'ch2',
      embedding: [0.1, 0.2, 0.3],
    },
    {
      workspaceId,
      repositoryId,
      repoFileId: f3._id,
      branch,
      filePath: f3.filePath,
      language: 'javascript',
      chunkIndex: 0,
      startLine: 1,
      endLine: 6,
      symbolName: 'usersRouter',
      symbolType: 'function',
      content: "import { requireUser } from '../middleware/guard';\nexport function usersRouter() { return requireUser({}); }",
      contentHash: 'ch3',
      embedding: [0.1, 0.2, 0.3],
    },
  ]);

  await IndexingJob.create({
    workspaceId,
    repositoryId,
    triggeredBy: workspaceId,
    branch,
    mode: 'full',
    status: 'completed',
    progress: 100,
    stage: 'completed',
  });

  await Repository.updateOne(
    { _id: repositoryId },
    {
      $set: {
        indexingStatus: 'completed',
        indexingStats: { totalFiles: 3, indexedFiles: 3, skippedFiles: 0, totalChunks: 3, failedFiles: 0 },
        syncStatus: 'completed',
        lastSyncedAt: new Date(),
      },
    }
  );
}

async function setupWorkspaceAndRepo(app, email = 'p5owner@repomind.dev') {
  const agent = request.agent(app);
  const reg = await agent
    .post('/api/v1/auth/register')
    .send({ name: 'Owner', email, password: 'Password123!' });
  const csrf = reg.body.data.csrfToken;
  const wsRes = await agent
    .post('/api/v1/workspaces')
    .set('X-CSRF-Token', csrf)
    .send({ name: 'Phase5 Workspace' });
  const workspaceId = wsRes.body.data.workspace._id;
  const repoRes = await agent
    .post(`/api/v1/workspaces/${workspaceId}/repositories`)
    .set('X-CSRF-Token', csrf)
    .send({ owner: 'octo', repo: 'demo-repo' });
  const repoId = repoRes.body.data.repository._id;
  return { agent, csrf, workspaceId, repoId };
}

describe('Phase 5 Batch 1: Dependencies, Code Impact & Repository Analytics', () => {
  beforeAll(async () => {
    await startTestDb();
  }, 60000);

  afterAll(async () => {
    await stopTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  it('analyzes dependencies with verified npm/PyPI versions and OSV advisories, and handles offline mode honestly', async () => {
    const queuedJobs = [];
    const app = createApp({
      repository: {
        githubService: createMockGitHub(),
        repoIntelligence: {
          githubService: createMockGitHub(),
          fetchImpl: createMockFetch({ unavailable: false }),
          enqueueAnalysisJob: async (payload) => {
            queuedJobs.push(payload);
            return { jobId: 'analysis-job-1', queue: 'repomind-repo-analysis', jobType: payload.jobType };
          },
        },
      },
    });

    const { agent, csrf, workspaceId, repoId } = await setupWorkspaceAndRepo(app);

    // Before first scan
    const emptyRes = await agent.get(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/dependencies`);
    expect(emptyRes.status).toBe(200);
    expect(emptyRes.body.data.hasAnalysis).toBe(false);

    // Run verified scan
    const scanRes = await agent
      .post(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/dependencies/analyze`)
      .set('X-CSRF-Token', csrf)
      .send({ checkRegistry: true, checkVulnerabilities: true });

    expect(scanRes.status).toBe(200);
    const analysis = scanRes.body.data.analysis;
    expect(analysis.status).toBe('completed');
    expect(analysis.stats.totalManifests).toBe(2);
    expect(analysis.stats.totalLockfiles).toBe(1);
    expect(analysis.stats.directCount).toBe(2); // express + requests
    expect(analysis.stats.devCount).toBe(1); // jest
    expect(analysis.stats.transitiveCount).toBe(1); // qs
    expect(analysis.stats.outdatedCount).toBe(2); // express + requests
    expect(analysis.stats.vulnerabilityCount).toBe(1); // qs advisory
    expect(analysis.registryCheckStatus).toBe('verified');
    expect(analysis.vulnerabilityCheckStatus).toBe('verified');

    const qs = analysis.dependencies.find((d) => d.name === 'qs');
    expect(qs.vulnerabilities[0].id).toBe('GHSA-hrpp-h998-j3pp');
    expect(qs.vulnerabilities[0].severity).toBe('high');
    expect(qs.vulnerabilities[0].fixedVersion).toBe('6.11.2');

    // Async queue mode
    const queueRes = await agent
      .post(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/dependencies/analyze`)
      .set('X-CSRF-Token', csrf)
      .send({ async: true });
    expect(queueRes.status).toBe(202);
    expect(queuedJobs).toHaveLength(1);
    expect(queuedJobs[0].jobType).toBe('dependency-analysis');

    // Offline mode must NEVER fabricate vulnerabilities or latest versions
    const offlineApp = createApp({
      repository: {
        githubService: createMockGitHub(),
        repoIntelligence: {
          githubService: createMockGitHub(),
          fetchImpl: createMockFetch({ unavailable: true }),
        },
      },
    });
    const offlineUser = await setupWorkspaceAndRepo(offlineApp, 'offline@repomind.dev');
    const offRes = await offlineUser.agent
      .post(`/api/v1/workspaces/${offlineUser.workspaceId}/repositories/${offlineUser.repoId}/dependencies/analyze`)
      .set('X-CSRF-Token', offlineUser.csrf)
      .send({ checkRegistry: true, checkVulnerabilities: true });
    expect(offRes.status).toBe(200);
    expect(offRes.body.data.analysis.registryCheckStatus).toBe('unavailable');
    expect(offRes.body.data.analysis.vulnerabilityCheckStatus).toBe('unavailable');
    expect(offRes.body.data.analysis.stats.vulnerabilityCount).toBe(0);
    expect(offRes.body.data.analysis.stats.outdatedCount).toBe(0);
  });

  it('runs code impact analysis separating verified AST dependents from AI-inferred hypotheses', async () => {
    const aiProvider = new MockAIProvider({ dimensions: 16 });
    aiProvider.generateChatCompletion = async () => ({
      content: '{}',
      parsedJson: {
        inferredImpacts: [
          {
            filePath: 'src/routes/users.js',
            component: 'Auth response contract',
            severity: 'medium',
            explanation: 'Changing verifyToken return shape could break HTTP auth responses.',
          },
        ],
        assumptions: ['Assumes callers expect boolean truthiness.'],
      },
    });

    const app = createApp({
      repository: {
        githubService: createMockGitHub(),
        repoIntelligence: { aiProvider },
      },
    });

    const { agent, csrf, workspaceId, repoId } = await setupWorkspaceAndRepo(app);
    await seedIndexedFiles({ workspaceId, repositoryId: repoId });

    // Targets endpoint
    const targetsRes = await agent.get(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/impact/targets`);
    expect(targetsRes.status).toBe(200);
    expect(targetsRes.body.data.indexedFileCount).toBe(3);

    // Impact analysis on src/utils/auth.js#verifyToken with AI enabled
    const impactRes = await agent
      .post(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/impact/analyze`)
      .set('X-CSRF-Token', csrf)
      .send({
        targetType: 'symbol',
        targetPath: 'src/utils/auth.js',
        targetSymbol: 'verifyToken',
        includeAi: true,
      });

    expect(impactRes.status).toBe(201);
    const impact = impactRes.body.data.analysis;
    expect(impact.stats.directDependents).toBe(1); // guard.js
    expect(impact.stats.transitiveDependents).toBe(1); // users.js
    expect(impact.stats.maxDepth).toBe(2);
    expect(impact.dependentFiles.every((d) => d.verificationStatus === 'verified_ast')).toBe(true);
    expect(impact.references.some((r) => r.filePath === 'src/middleware/guard.js')).toBe(true);
    expect(impact.aiUsed).toBe(true);
    expect(impact.aiInferredImpacts[0].verificationStatus).toBe('ai_inferred');

    // Missing target file returns 404
    const missingRes = await agent
      .post(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/impact/analyze`)
      .set('X-CSRF-Token', csrf)
      .send({ targetType: 'file', targetPath: 'src/does-not-exist.js' });
    expect(missingRes.status).toBe(404);
  });

  it('computes cached repository analytics, handles unavailable commits honestly, enforces isolation & cleanup', async () => {
    const app = createApp({
      repository: {
        githubService: createMockGitHub(),
        repoIntelligence: { githubService: createMockGitHub() },
      },
    });
    const { agent, csrf, workspaceId, repoId } = await setupWorkspaceAndRepo(app);
    await seedIndexedFiles({ workspaceId, repositoryId: repoId });

    // First request computes snapshot
    const res1 = await agent.get(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/analytics`);
    expect(res1.status).toBe(200);
    expect(res1.body.data.cached).toBe(false);
    const a = res1.body.data.analytics;
    expect(a.summary.indexedFiles).toBe(3);
    expect(a.summary.totalLines).toBe(62);
    expect(a.summary.totalCodeBytes).toBe(1230);
    expect(a.languageDistribution[0].language).toBe('javascript');
    expect(a.commitActivity.available).toBe(true);
    expect(a.commitActivity.sampledCommits).toBe(3);
    expect(a.contributors[0].name).toBe('Alice');
    expect(a.contributors[0].commits).toBe(2);
    expect(a.health.score).toBeGreaterThan(0);
    expect(a.health.unavailableSignals).toContain('Unit test coverage');

    // Second request serves cached snapshot
    const res2 = await agent.get(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/analytics`);
    expect(res2.body.data.cached).toBe(true);

    // Cross-workspace authorization check (second user cannot access)
    const outsider = request.agent(app);
    await outsider
      .post('/api/v1/auth/register')
      .send({ name: 'Outsider', email: 'outsider@repomind.dev', password: 'Password123!' });
    const denyDeps = await outsider.get(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/dependencies`);
    const denyImpact = await outsider.get(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/impact/targets`);
    const denyAnalytics = await outsider.get(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/analytics`);
    expect(denyDeps.status).toBe(403);
    expect(denyImpact.status).toBe(403);
    expect(denyAnalytics.status).toBe(403);

    // Deleting repository cascades Phase 5 collections
    await DependencyAnalysis.create({ workspaceId, repositoryId: repoId, branch: 'main', status: 'completed' });
    await ImpactAnalysis.create({
      workspaceId,
      repositoryId: repoId,
      branch: 'main',
      targetType: 'file',
      targetPath: 'src/utils/auth.js',
      summary: 'test',
    });
    const delRes = await agent
      .delete(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}`)
      .set('X-CSRF-Token', csrf);
    expect(delRes.status).toBe(200);
    expect(await DependencyAnalysis.countDocuments({ repositoryId: repoId })).toBe(0);
    expect(await ImpactAnalysis.countDocuments({ repositoryId: repoId })).toBe(0);
    expect(await RepoAnalyticsSnapshot.countDocuments({ repositoryId: repoId })).toBe(0);

    // Unavailable GitHub commits must not fabricate activity or contributors
    const failApp = createApp({
      repository: {
        githubService: createMockGitHub({ commitShouldFail: true }),
        repoIntelligence: { githubService: createMockGitHub({ commitShouldFail: true }) },
      },
    });
    const u2 = await setupWorkspaceAndRepo(failApp, 'nocommits@repomind.dev');
    const aFail = await u2.agent.get(`/api/v1/workspaces/${u2.workspaceId}/repositories/${u2.repoId}/analytics`);
    expect(aFail.status).toBe(200);
    expect(aFail.body.data.analytics.commitActivity.available).toBe(false);
    expect(aFail.body.data.analytics.contributors).toHaveLength(0);
    expect(aFail.body.data.analytics.health.status).toBe('insufficient_data');
  });
});
