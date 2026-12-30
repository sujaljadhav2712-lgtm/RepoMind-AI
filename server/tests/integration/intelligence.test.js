import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import request from 'supertest';
import { MockAIProvider } from '../../src/ai/providers/mockProvider.js';
import { createApp } from '../../src/app.js';
import { CodeChunk } from '../../src/models/CodeChunk.js';
import { RepoFile } from '../../src/models/RepoFile.js';
import { Repository } from '../../src/models/Repository.js';
import { createGitHubService } from '../../src/services/github.service.js';
import { clearTestDb, startTestDb, stopTestDb } from '../helpers/mongoTestDb.js';

describe('Phase 4 AI Code Intelligence (Chat, Review, Debug, Docs & Tests)', () => {
  let app;
  const aiProvider = new MockAIProvider({ dimensions: 128 });

  beforeAll(async () => {
    await startTestDb();
    const githubService = createGitHubService({
      fetchImpl: async (url) => {
        const okJson = (status, body) => ({
          status,
          ok: status >= 200 && status < 300,
          headers: { get: (k) => (k.toLowerCase() === 'content-type' ? 'application/json' : null) },
          json: async () => body,
        });
        if (url.endsWith('/repos/octo/intel-app')) {
          return okJson(200, {
            id: 551122,
            name: 'intel-app',
            full_name: 'octo/intel-app',
            owner: { login: 'octo' },
            default_branch: 'main',
            language: 'JavaScript',
          });
        }
        if (url.includes('/commits')) {
          return okJson(200, [{ sha: 'c1', commit: { message: 'init', author: { name: 'Octo' } } }]);
        }
        return okJson(404, { message: 'Not Found' });
      },
    });

    app = createApp({
      repository: {
        githubService,
        intelligence: { aiProvider },
      },
    });
  }, 60000);

  afterAll(async () => {
    await stopTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  async function seedIndexedRepo() {
    const agent = request.agent(app);
    const reg = await agent.post('/api/v1/auth/register').send({
      name: 'AI Engineer',
      email: 'ai@repomind.dev',
      password: 'Password123',
    });
    const csrf = reg.body.data.csrfToken;

    const wsRes = await agent
      .post('/api/v1/workspaces')
      .set('X-CSRF-Token', csrf)
      .send({ name: 'Intel WS' });
    const workspaceId = wsRes.body.data.workspace._id;

    const repoRes = await agent
      .post(`/api/v1/workspaces/${workspaceId}/repositories`)
      .set('X-CSRF-Token', csrf)
      .send({ owner: 'octo', repo: 'intel-app' });
    const repoId = repoRes.body.data.repository._id;

    const sampleContent = [
      'export function processPayment(order) {',
      '  if (!order || order.amount <= 0) {',
      '    throw new Error("Invalid order amount");',
      '  }',
      '  return { paid: true, total: order.amount };',
      '}',
    ].join('\n');

    const pkgContent = '{ "name": "intel-app", "devDependencies": { "vitest": "^3.0.0" } }';
    const [emb1, emb2] = await aiProvider.generateEmbeddings([sampleContent, pkgContent]);

    const repoFile1 = await RepoFile.create({
      workspaceId,
      repositoryId: repoId,
      branch: 'main',
      filePath: 'src/payments.js',
      blobSha: 'b1',
      language: 'javascript',
      lineCount: 6,
      symbols: [{ name: 'processPayment', type: 'function', startLine: 1, endLine: 6 }],
      contentHash: 'h1',
    });

    const repoFile2 = await RepoFile.create({
      workspaceId,
      repositoryId: repoId,
      branch: 'main',
      filePath: 'package.json',
      blobSha: 'b2',
      language: 'json',
      lineCount: 1,
      contentHash: 'h2',
    });

    await CodeChunk.insertMany([
      {
        workspaceId,
        repositoryId: repoId,
        repoFileId: repoFile1._id,
        branch: 'main',
        filePath: 'src/payments.js',
        language: 'javascript',
        chunkIndex: 0,
        startLine: 1,
        endLine: 6,
        symbolName: 'processPayment',
        symbolType: 'function',
        content: sampleContent,
        contentHash: 'ch1',
        embedding: emb1,
      },
      {
        workspaceId,
        repositoryId: repoId,
        repoFileId: repoFile2._id,
        branch: 'main',
        filePath: 'package.json',
        language: 'json',
        chunkIndex: 0,
        startLine: 1,
        endLine: 1,
        symbolType: 'module',
        content: pkgContent,
        contentHash: 'ch2',
        embedding: emb2,
      },
    ]);

    await Repository.findByIdAndUpdate(repoId, { $set: { indexingStatus: 'completed' } });

    return { agent, csrf, workspaceId, repoId };
  }

  it('supports RAG chat with verified citations, multi-turn history, and cross-workspace authorization', async () => {
    const { agent, csrf, workspaceId, repoId } = await seedIndexedRepo();

    const chatRes = await agent
      .post(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/conversations`)
      .set('X-CSRF-Token', csrf)
      .send({ message: 'How does processPayment validate order amount?' });

    expect(chatRes.status).toBe(201);
    const { conversation, latestReply } = chatRes.body.data;
    expect(latestReply.content).toContain('src/payments.js');
    expect(latestReply.citations[0]).toMatchObject({
      filePath: 'src/payments.js',
      verified: true,
    });
    expect(latestReply.retrievedEvidence.length).toBeGreaterThan(0);

    // Follow-up turn
    const replyRes = await agent
      .post(
        `/api/v1/workspaces/${workspaceId}/repositories/${repoId}/conversations/${conversation._id}/messages`
      )
      .set('X-CSRF-Token', csrf)
      .send({ message: 'What does it return when valid?' });
    expect(replyRes.status).toBe(200);
    expect(replyRes.body.data.conversation.messages).toHaveLength(4);

    // Non-member blocked
    const outsider = request.agent(app);
    await outsider.post('/api/v1/auth/register').send({
      name: 'Outsider',
      email: 'out@intel.dev',
      password: 'Password123',
    });
    const forbidden = await outsider.get(
      `/api/v1/workspaces/${workspaceId}/repositories/${repoId}/conversations`
    );
    expect(forbidden.status).toBe(403);
  });

  it('runs AI code review, debugging assistant, documentation generator, and unit-test suggestions', async () => {
    const { agent, csrf, workspaceId, repoId } = await seedIndexedRepo();

    // 1. Code Review
    const reviewRes = await agent
      .post(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/reviews`)
      .set('X-CSRF-Token', csrf)
      .send({ targetPath: 'src/payments.js', focus: 'quality' });
    expect(reviewRes.status).toBe(201);
    expect(reviewRes.body.data.review.findings[0]).toMatchObject({
      filePath: 'src/payments.js',
      severity: 'medium',
      citationVerified: true,
      verificationStatus: 'unverified_ai_finding',
    });

    // 2. Debug Assistant
    const debugRes = await agent
      .post(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/debug-sessions`)
      .set('X-CSRF-Token', csrf)
      .send({
        errorInput:
          'Error: Invalid order amount\n    at processPayment (src/payments.js:3:11)',
      });
    expect(debugRes.status).toBe(201);
    expect(debugRes.body.data.session.parsedFrames[0].filePath).toBe('src/payments.js');
    expect(debugRes.body.data.session.rootCauseHypotheses.length).toBeGreaterThan(0);
    expect(debugRes.body.data.session.citations[0].verified).toBe(true);

    // 3. Documentation Generation
    const docRes = await agent
      .post(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/docs/generate`)
      .set('X-CSRF-Token', csrf)
      .send({ subType: 'readme' });
    expect(docRes.status).toBe(201);
    expect(docRes.body.data.doc.artifactType).toBe('documentation');
    expect(docRes.body.data.doc.contentMarkdown).toContain('# Documentation');

    // 4. Unit Test Suggestions (auto-detects vitest from package.json)
    const testRes = await agent
      .post(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/test-suggestions`)
      .set('X-CSRF-Token', csrf)
      .send({ targetPath: 'src/payments.js', framework: 'auto' });
    expect(testRes.status).toBe(201);
    expect(testRes.body.data.testSuggestion.framework).toBe('vitest');
    expect(testRes.body.data.testSuggestion.contentMarkdown).toContain('Suggested Unit Tests');
  });
});
