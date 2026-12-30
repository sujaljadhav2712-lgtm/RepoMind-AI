import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import request from 'supertest';
import { GeminiProvider } from '../../src/ai/providers/geminiProvider.js';
import { MockAIProvider } from '../../src/ai/providers/mockProvider.js';
import { AppError } from '../../src/utils/AppError.js';
import { createApp } from '../../src/app.js';
import { CodeChunk } from '../../src/models/CodeChunk.js';
import { IndexingJob } from '../../src/models/IndexingJob.js';
import { RepoFile } from '../../src/models/RepoFile.js';
import { Repository } from '../../src/models/Repository.js';
import { User } from '../../src/models/User.js';
import { createGitHubService } from '../../src/services/github.service.js';
import { buildVectorSearchPipeline, executeVectorSearchWithFallback } from '../../src/services/rag.service.js';
import { encryptText } from '../../src/utils/crypto.js';
import { processRepoIndexingJob } from '../../src/workers/indexingWorker.js';
import { clearTestDb, startTestDb, stopTestDb } from '../helpers/mongoTestDb.js';

function createDynamicMockGitHub(treeProvider, blobsProvider) {
  return createGitHubService({
    fetchImpl: async (url) => {
      const okJson = (status, body) => ({
        status,
        ok: status >= 200 && status < 300,
        headers: { get: (k) => (k.toLowerCase() === 'content-type' ? 'application/json' : null) },
        json: async () => body,
        text: async () => JSON.stringify(body),
      });

      if (url.endsWith('/repos/octo/rag-app')) {
        return okJson(200, {
          id: 90101,
          name: 'rag-app',
          full_name: 'octo/rag-app',
          owner: { login: 'octo' },
          description: 'RAG test repo',
          private: false,
          html_url: 'https://github.com/octo/rag-app',
          default_branch: 'main',
          language: 'JavaScript',
        });
      }
      if (url.includes('/commits')) {
        return okJson(200, [
          { sha: 'commit-1', commit: { message: 'init', author: { name: 'Octo', date: '2026-12-25T00:00:00Z' } } },
        ]);
      }
      if (url.includes('/git/trees/')) {
        return okJson(200, { sha: 'tree-sha-1', truncated: false, tree: treeProvider() });
      }
      if (url.includes('/git/blobs/')) {
        const sha = url.split('/git/blobs/')[1];
        const raw = blobsProvider()[sha];
        if (!raw) return okJson(404, { message: 'Blob not found' });
        return okJson(200, {
          sha,
          size: raw.length,
          encoding: 'base64',
          content: Buffer.from(raw, 'utf8').toString('base64'),
        });
      }
      return okJson(404, { message: 'Not Found' });
    },
  });
}

async function setupOwnerRepo(app) {
  const agent = request.agent(app);
  const reg = await agent.post('/api/v1/auth/register').send({
    name: 'Indexer Owner',
    email: 'indexer@repomind.dev',
    password: 'Password123',
  });
  const csrf = reg.body.data.csrfToken;
  const userId = reg.body.data.user._id;

  await User.findByIdAndUpdate(userId, {
    $set: {
      github: {
        connected: true,
        githubId: `gh-${userId}`,
        username: 'octo',
        accessTokenEncrypted: encryptText('gho_test_token'),
        tokenStatus: 'active',
      },
    },
  });

  const wsRes = await agent
    .post('/api/v1/workspaces')
    .set('X-CSRF-Token', csrf)
    .send({ name: 'RAG Workspace' });
  const workspaceId = wsRes.body.data.workspace._id;

  const repoRes = await agent
    .post(`/api/v1/workspaces/${workspaceId}/repositories`)
    .set('X-CSRF-Token', csrf)
    .send({ owner: 'octo', repo: 'rag-app' });

  return { agent, csrf, userId, workspaceId, repoId: repoRes.body.data.repository._id };
}

describe('Phase 3 Repository Indexing, Incremental Updates, Cancellation & Vector Search', () => {
  let app;
  let enqueuedJobs = [];
  let currentTree = [];
  let currentBlobs = {};
  let githubService;
  const aiProvider = new MockAIProvider({ dimensions: 128 });

  beforeAll(async () => {
    await startTestDb();
    githubService = createDynamicMockGitHub(
      () => currentTree,
      () => currentBlobs
    );

    app = createApp({
      repository: {
        githubService,
        indexing: {
          aiProvider,
          enqueueIndexingJob: async (payload) => {
            const jobId = `idx-job-${enqueuedJobs.length + 1}`;
            enqueuedJobs.push({ jobId, payload });
            return { jobId, queue: 'repomind-repo-indexing' };
          },
          cancelQueuedJob: async () => true,
        },
      },
    });
  }, 60000);

  afterAll(async () => {
    await stopTestDb();
  });

  beforeEach(async () => {
    enqueuedJobs = [];
    currentTree = [
      { path: 'src/auth.js', type: 'blob', sha: 'sha-auth-1', size: 120 },
      { path: 'src/math.js', type: 'blob', sha: 'sha-math-1', size: 90 },
      { path: '.env', type: 'blob', sha: 'sha-env', size: 50 },
      { path: 'node_modules/pkg/index.js', type: 'blob', sha: 'sha-nm', size: 50 },
    ];
    currentBlobs = {
      'sha-auth-1': "export function verifyAuth(token) {\n  const api_key = 'secret_value_99999';\n  return Boolean(token);\n}\n",
      'sha-math-1': 'export function addNumbers(a, b) {\n  return a + b;\n}\n',
    };
    await clearTestDb();
  });

  it('queues indexing, processes AST chunks + embeddings, handles incremental diffs & retry safety', async () => {
    const { agent, csrf, workspaceId, repoId } = await setupOwnerRepo(app);

    const startRes = await agent
      .post(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/index`)
      .set('X-CSRF-Token', csrf)
      .send({ mode: 'incremental' });

    expect(startRes.status).toBe(202);
    expect(startRes.body.data.repository.indexingStatus).toBe('queued');
    expect(enqueuedJobs).toHaveLength(1);

    // Concurrent indexing request rejected
    const dupStart = await agent
      .post(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/index`)
      .set('X-CSRF-Token', csrf)
      .send({});
    expect(dupStart.status).toBe(409);

    // Run indexing worker
    const events = [];
    const result = await processRepoIndexingJob(
      { data: enqueuedJobs[0].payload },
      {
        githubService,
        aiProvider,
        onEvent: (name, payload) => events.push({ name, payload }),
      }
    );

    expect(result.stats.indexedFiles).toBe(2);
    expect(result.stats.totalChunks).toBeGreaterThanOrEqual(2);
    expect(events.some((e) => e.name === 'repo:indexing:completed')).toBe(true);

    const authChunks = await CodeChunk.find({ repositoryId: repoId, filePath: 'src/auth.js' }).lean();
    expect(authChunks).toHaveLength(1);
    expect(authChunks[0].symbolName).toBe('verifyAuth');
    expect(authChunks[0].embedding).toHaveLength(128);
    expect(authChunks[0].content).not.toContain('secret_value_99999');

    // Incremental update: src/auth.js unchanged, src/math.js removed, src/billing.js added
    currentTree = [
      { path: 'src/auth.js', type: 'blob', sha: 'sha-auth-1', size: 120 },
      { path: 'src/billing.js', type: 'blob', sha: 'sha-bill-1', size: 80 },
    ];
    currentBlobs['sha-bill-1'] = 'export function chargeInvoice(amount) {\n  return amount * 100;\n}\n';

    const secondStart = await agent
      .post(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/index`)
      .set('X-CSRF-Token', csrf)
      .send({ mode: 'incremental' });
    expect(secondStart.status).toBe(202);

    const secondResult = await processRepoIndexingJob(
      { data: enqueuedJobs[1].payload },
      { githubService, aiProvider }
    );

    expect(secondResult.stats.indexedFiles).toBe(2);
    const jobRecord = await IndexingJob.findById(secondStart.body.data.indexingJob._id).lean();
    expect(jobRecord.stats.skippedUnchanged).toBe(1);
    expect(jobRecord.stats.removedFiles).toBe(1);
    expect(jobRecord.stats.processedFiles).toBe(1);

    const mathFiles = await RepoFile.find({ repositoryId: repoId, filePath: 'src/math.js' });
    expect(mathFiles).toHaveLength(0);

    // Retry safety: re-running same job payload does not create duplicate chunks
    await processRepoIndexingJob({ data: enqueuedJobs[1].payload }, { githubService, aiProvider });
    const billingChunks = await CodeChunk.find({ repositoryId: repoId, filePath: 'src/billing.js' });
    expect(billingChunks).toHaveLength(1);

    // Semantic search returns billing chunk cleanly
    const searchRes = await agent
      .post(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/search`)
      .set('X-CSRF-Token', csrf)
      .send({ query: 'chargeInvoice amount' });
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data.results[0].filePath).toBe('src/billing.js');

    // Verify Atlas $vectorSearch pipeline structure has strict tenant pre-filters
    const pipeline = buildVectorSearchPipeline({
      queryVector: new Array(128).fill(0.1),
      workspaceId,
      repositoryId: repoId,
      branch: 'main',
      limit: 5,
    });
    expect(pipeline[0].$vectorSearch.index).toBe('vector_index');
    expect(pipeline[0].$vectorSearch.filter.workspaceId.toString()).toBe(workspaceId);
    expect(pipeline[0].$vectorSearch.filter.repositoryId.toString()).toBe(repoId);
  });

  it('supports cancelling queued/running indexing jobs and blocks unauthorized users', async () => {
    const { agent, csrf, workspaceId, repoId } = await setupOwnerRepo(app);

    const outsider = request.agent(app);
    await outsider.post('/api/v1/auth/register').send({
      name: 'Outsider',
      email: 'outsider@idx.dev',
      password: 'Password123',
    });

    const unauthIndex = await outsider
      .post(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/index`)
      .send({});
    expect(unauthIndex.status).toBe(403);

    const startRes = await agent
      .post(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/index`)
      .set('X-CSRF-Token', csrf)
      .send({});
    expect(startRes.status).toBe(202);

    const cancelRes = await agent
      .post(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/index/cancel`)
      .set('X-CSRF-Token', csrf);
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.repository.indexingStatus).toBe('cancelled');

    const statusRes = await agent.get(
      `/api/v1/workspaces/${workspaceId}/repositories/${repoId}/index/status`
    );
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.data.indexingStatus).toBe('cancelled');
    expect(statusRes.body.data.recentJobs[0].status).toBe('cancelled');
  });

  it('marks indexing failed cleanly when GitHub token is revoked', async () => {
    const { agent, csrf, workspaceId, repoId } = await setupOwnerRepo(app);
    const badGithub = createGitHubService({
      fetchImpl: async () => ({
        status: 401,
        ok: false,
        headers: { get: () => 'application/json' },
        json: async () => ({ message: 'Bad credentials' }),
      }),
    });

    const startRes = await agent
      .post(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/index`)
      .set('X-CSRF-Token', csrf)
      .send({});

    await expect(
      processRepoIndexingJob(
        { data: enqueuedJobs[0].payload },
        { githubService: badGithub, aiProvider }
      )
    ).rejects.toThrow(/invalid, expired, or revoked/i);

    const updatedRepo = await Repository.findById(repoId).lean();
    expect(updatedRepo.indexingStatus).toBe('failed');
    expect(updatedRepo.indexingError).toBeTruthy();
    const job = await IndexingJob.findById(startRes.body.data.indexingJob._id).lean();
    expect(job.status).toBe('failed');
  });

  it('fails indexing job on fatal AI provider auth/quota errors or 100% file failures, while preserving partial failure reporting', async () => {
    const { agent, csrf, workspaceId, repoId } = await setupOwnerRepo(app);

    // 1. Fatal provider auth error (503 AI_EMBEDDING_FAILED) aborts immediately and marks job failed
    const startFatal = await agent
      .post(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/index`)
      .set('X-CSRF-Token', csrf)
      .send({});
    const authFailProvider = {
      generateEmbeddings: async () => {
        throw new AppError('Gemini embedding request failed: invalid key', 503, 'AI_EMBEDDING_FAILED');
      },
    };
    await expect(
      processRepoIndexingJob(
        { data: enqueuedJobs[0].payload },
        { githubService, aiProvider: authFailProvider }
      )
    ).rejects.toMatchObject({ statusCode: 503, code: 'AI_EMBEDDING_FAILED' });
    expect((await Repository.findById(repoId).lean()).indexingStatus).toBe('failed');
    expect((await IndexingJob.findById(startFatal.body.data.indexingJob._id).lean()).status).toBe('failed');

    // 2. All files failing with non-fatal embedding errors still fails job (never misleadingly completed)
    const startAllFail = await agent
      .post(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/index`)
      .set('X-CSRF-Token', csrf)
      .send({});
    const allFailProvider = {
      generateEmbeddings: async () => {
        throw new AppError('Gemini embedding request failed: bad response', 502, 'AI_EMBEDDING_FAILED');
      },
    };
    await expect(
      processRepoIndexingJob(
        { data: enqueuedJobs[1].payload },
        { githubService, aiProvider: allFailProvider }
      )
    ).rejects.toMatchObject({ statusCode: 502, code: 'INDEXING_ALL_FILES_FAILED' });
    expect((await Repository.findById(repoId).lean()).indexingStatus).toBe('failed');
    expect((await IndexingJob.findById(startAllFail.body.data.indexingJob._id).lean()).status).toBe('failed');

    // 3. Partial-file failure (1 oversized chunk, 1 valid file) still completes and reports failedFiles = 1
    const startPartial = await agent
      .post(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/index`)
      .set('X-CSRF-Token', csrf)
      .send({});
    let calls = 0;
    const partialProvider = {
      generateEmbeddings: async (texts) => {
        calls += 1;
        if (calls === 1) {
          throw new AppError('Embedding input exceeds the 2048-token limit', 400, 'AI_EMBEDDING_INPUT_TOO_LARGE');
        }
        return aiProvider.generateEmbeddings(texts);
      },
    };
    const partialRes = await processRepoIndexingJob(
      { data: enqueuedJobs[2].payload },
      { githubService, aiProvider: partialProvider }
    );
    expect(partialRes.stats.indexedFiles).toBe(1);
    expect(partialRes.stats.failedFiles).toBe(1);
    expect((await IndexingJob.findById(startPartial.body.data.indexingJob._id).lean()).status).toBe('completed');
  });

  it('recovers from a temporary Gemini HTTP 429 rate limit during indexing without duplicate chunks or files', async () => {
    const { agent, csrf, workspaceId, repoId } = await setupOwnerRepo(app);
    const startRes = await agent
      .post(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/index`)
      .set('X-CSRF-Token', csrf)
      .send({ mode: 'full' });

    const sleeps = [];
    let callCount = 0;
    const mockGeminiClient = {
      models: {
        embedContent: async ({ contents }) => {
          callCount += 1;
          if (callCount === 1) {
            const err = new Error(
              '{"error":{"code":429,"message":"Quota exceeded for embed_content_free_tier_tokens","details":[{"retryDelay":"12s"}]}}'
            );
            err.status = 429;
            throw err;
          }
          return {
            embeddings: contents.map(() => ({
              values: Array.from({ length: 128 }, (_, i) => (i === 0 ? 1 : 0)),
            })),
          };
        },
      },
    };

    const geminiProvider = new GeminiProvider({
      dimensions: 128,
      client: mockGeminiClient,
      retryOptions: {
        maxRetries: 2,
        baseDelayMs: 1000,
        maxDelayMs: 65000,
        sleepFn: async (ms) => sleeps.push(ms),
        randomFn: () => 0,
      },
      rateLimitOptions: { batchSize: 10, tpmLimit: 24000, minDelayMs: 0 },
    });

    const result = await processRepoIndexingJob(
      { data: enqueuedJobs[0].payload },
      { githubService, aiProvider: geminiProvider }
    );

    expect(callCount).toBe(3); // 1st file: 429 -> retry ok; 2nd file: ok
    expect(sleeps).toEqual([12000]);
    expect(result.stats.indexedFiles).toBe(2);
    expect(result.stats.failedFiles).toBe(0);
    expect((await IndexingJob.findById(startRes.body.data.indexingJob._id).lean()).status).toBe('completed');
    expect(await RepoFile.countDocuments({ repositoryId: repoId })).toBe(2);
    expect(await CodeChunk.countDocuments({ repositoryId: repoId })).toBe(2);

    // Re-running the same indexing job does not create duplicate chunks or files
    await processRepoIndexingJob(
      { data: enqueuedJobs[0].payload },
      { githubService, aiProvider: geminiProvider }
    );
    expect(await RepoFile.countDocuments({ repositoryId: repoId })).toBe(2);
    expect(await CodeChunk.countDocuments({ repositoryId: repoId })).toBe(2);
  });

  it('falls back to tenant-scoped cosine search when Atlas $vectorSearch returns 0 results or throws', async () => {
    const warnings = [];
    const mockLog = { warn: (msg, meta) => warnings.push({ msg, meta }) };
    const fallbackDocs = [
      { filePath: 'src/auth.js', score: 0.9 },
      { filePath: 'src/other.js', score: 0.5 },
    ];
    const pipeline = [{ $vectorSearch: { index: 'vector_index' } }];

    // 1. Atlas returns results -> fallback is NOT called
    let fallbackCalled = false;
    const atlasResults = await executeVectorSearchWithFallback({
      pipeline,
      pathPrefix: 'src/auth',
      limit: 5,
      runAggregate: async () => fallbackDocs,
      runFallback: async () => {
        fallbackCalled = true;
        return [];
      },
      log: mockLog,
    });
    expect(fallbackCalled).toBe(false);
    expect(atlasResults).toEqual([{ filePath: 'src/auth.js', score: 0.9 }]);
    expect(warnings).toHaveLength(0);

    // 2. Atlas returns [] (missing vector_index) -> logs warning and uses fallback
    const emptyFallbackResults = await executeVectorSearchWithFallback({
      pipeline,
      limit: 5,
      runAggregate: async () => [],
      runFallback: async () => fallbackDocs,
      log: mockLog,
    });
    expect(emptyFallbackResults).toEqual(fallbackDocs);
    expect(warnings).toHaveLength(1);
    expect(warnings[0].msg).toMatch(/0 results/i);

    // 3. Atlas throws -> logs warning and uses fallback
    const errorFallbackResults = await executeVectorSearchWithFallback({
      pipeline,
      limit: 5,
      runAggregate: async () => {
        throw new Error('PlanExecutor error :: vector_index not found');
      },
      runFallback: async () => fallbackDocs,
      log: mockLog,
    });
    expect(errorFallbackResults).toEqual(fallbackDocs);
    expect(warnings).toHaveLength(2);
    expect(warnings[1].msg).toMatch(/query failed/i);
  });
});
