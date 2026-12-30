import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { Repository } from '../../src/models/Repository.js';
import { User } from '../../src/models/User.js';
import { createGitHubService } from '../../src/services/github.service.js';
import { encryptText } from '../../src/utils/crypto.js';
import { processRepoSyncJob } from '../../src/workers/syncWorker.js';
import { clearTestDb, startTestDb, stopTestDb } from '../helpers/mongoTestDb.js';

function createMockGitHubFetch({ commitSha = 'abc1234567890', commitMsg = 'Initial commit' } = {}) {
  return async (url) => {
    const okJson = (status, body) => ({
      status,
      ok: status >= 200 && status < 300,
      headers: { get: (k) => (k.toLowerCase() === 'content-type' ? 'application/json' : null) },
      json: async () => body,
      text: async () => JSON.stringify(body),
    });

    if (url.endsWith('/repos/octodev/code-intel')) {
      return okJson(200, {
        id: 778899,
        name: 'code-intel',
        full_name: 'octodev/code-intel',
        owner: { login: 'octodev' },
        description: 'Code intelligence test repo',
        private: true,
        html_url: 'https://github.com/octodev/code-intel',
        default_branch: 'main',
        language: 'JavaScript',
        stargazers_count: 42,
        forks_count: 5,
        open_issues_count: 2,
        size: 256,
      });
    }
    if (url.includes('/repos/octodev/code-intel/branches')) {
      return okJson(200, [
        { name: 'main', protected: true, commit: { sha: commitSha } },
        { name: 'feature/rag', protected: false, commit: { sha: 'def9876543210' } },
      ]);
    }
    if (url.includes('/repos/octodev/code-intel/contents/src/app.js')) {
      return okJson(200, {
        name: 'app.js',
        path: 'src/app.js',
        type: 'file',
        size: 28,
        sha: 'file-sha-1',
        encoding: 'base64',
        content: Buffer.from("console.log('hello');\n", 'utf8').toString('base64'),
      });
    }
    if (url.includes('/repos/octodev/code-intel/contents')) {
      return okJson(200, [
        { name: 'src', path: 'src', type: 'dir', size: 0, sha: 'dir-sha' },
        { name: 'README.md', path: 'README.md', type: 'file', size: 64, sha: 'readme-sha' },
      ]);
    }
    if (url.includes('/repos/octodev/code-intel/commits')) {
      return okJson(200, [
        {
          sha: commitSha,
          commit: {
            message: commitMsg,
            author: { name: 'Octo Dev', date: '2026-12-18T10:00:00Z' },
          },
          author: { login: 'octodev', avatar_url: 'https://avatars.githubusercontent.com/u/1' },
          html_url: `https://github.com/octodev/code-intel/commit/${commitSha}`,
        },
      ]);
    }
    return okJson(404, { message: 'Not Found' });
  };
}

async function setupUserAndWorkspace(app, { name, email }) {
  const agent = request.agent(app);
  const reg = await agent.post('/api/v1/auth/register').send({
    name,
    email,
    password: 'Password123',
  });
  const csrf = reg.body.data.csrfToken;
  const userId = reg.body.data.user._id;

  await User.findByIdAndUpdate(userId, {
    $set: {
      github: {
        connected: true,
        githubId: `gh-${userId}`,
        username: 'octodev',
        accessTokenEncrypted: encryptText('gho_mock_valid_token'),
        tokenStatus: 'active',
        connectedAt: new Date(),
      },
    },
  });

  return { agent, csrf, userId };
}

describe('Phase 2 Repositories, Explorer, Commits & Sync API', () => {
  let app;
  let enqueuedJobs = [];
  let currentCommitSha = 'abc1234567890';
  let currentCommitMsg = 'Initial commit';
  let githubService;

  beforeAll(async () => {
    await startTestDb();
    githubService = createGitHubService({
      fetchImpl: (...args) =>
        createMockGitHubFetch({
          commitSha: currentCommitSha,
          commitMsg: currentCommitMsg,
        })(...args),
    });

    app = createApp({
      repository: {
        githubService,
        enqueueSyncJob: async (payload) => {
          const job = { jobId: `mock-job-${enqueuedJobs.length + 1}`, queue: 'repomind-repo-sync', payload };
          enqueuedJobs.push(job);
          return { jobId: job.jobId, queue: job.queue };
        },
      },
    });
  }, 60000);

  afterAll(async () => {
    await stopTestDb();
  });

  beforeEach(async () => {
    enqueuedJobs = [];
    currentCommitSha = 'abc1234567890';
    currentCommitMsg = 'Initial commit';
    await clearTestDb();
  });

  it('imports repo, prevents duplicates, enforces workspace RBAC, explores files/branches/commits, and runs sync', async () => {
    const owner = await setupUserAndWorkspace(app, { name: 'Owner', email: 'owner@repo.dev' });
    const dev = await setupUserAndWorkspace(app, { name: 'Dev', email: 'dev@repo.dev' });
    const outsider = await setupUserAndWorkspace(app, { name: 'Outsider', email: 'out@repo.dev' });

    const wsRes = await owner.agent
      .post('/api/v1/workspaces')
      .set('X-CSRF-Token', owner.csrf)
      .send({ name: 'AI Engineering' });
    const workspaceId = wsRes.body.data.workspace._id;

    // Add Dev to workspace
    await owner.agent
      .post(`/api/v1/workspaces/${workspaceId}/members`)
      .set('X-CSRF-Token', owner.csrf)
      .send({ email: 'dev@repo.dev', role: 'developer' });

    // Import repository
    const importRes = await owner.agent
      .post(`/api/v1/workspaces/${workspaceId}/repositories`)
      .set('X-CSRF-Token', owner.csrf)
      .send({ owner: 'octodev', repo: 'code-intel' });

    expect(importRes.status).toBe(201);
    const repoId = importRes.body.data.repository._id;
    expect(importRes.body.data.repository.fullName).toBe('octodev/code-intel');
    expect(importRes.body.data.repository.selectedBranch).toBe('main');
    expect(importRes.body.data.repository.lastCommitSha).toBe('abc1234567890');

    // Duplicate import blocked
    const dupRes = await owner.agent
      .post(`/api/v1/workspaces/${workspaceId}/repositories`)
      .set('X-CSRF-Token', owner.csrf)
      .send({ owner: 'octodev', repo: 'code-intel' });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.error.code).toBe('REPO_ALREADY_IMPORTED');

    // Outsider blocked from listing or viewing repository
    const outsiderList = await outsider.agent.get(`/api/v1/workspaces/${workspaceId}/repositories`);
    expect(outsiderList.status).toBe(403);

    // Dev can list branches, select branch, explore directory & file, and list commits
    const branchesRes = await dev.agent.get(
      `/api/v1/workspaces/${workspaceId}/repositories/${repoId}/branches`
    );
    expect(branchesRes.status).toBe(200);
    expect(branchesRes.body.data.branches).toHaveLength(2);

    const switchBranch = await dev.agent
      .patch(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/branch`)
      .set('X-CSRF-Token', dev.csrf)
      .send({ branch: 'feature/rag' });
    expect(switchBranch.status).toBe(200);
    expect(switchBranch.body.data.repository.selectedBranch).toBe('feature/rag');

    const rootDir = await dev.agent.get(
      `/api/v1/workspaces/${workspaceId}/repositories/${repoId}/contents?branch=feature/rag`
    );
    expect(rootDir.status).toBe(200);
    expect(rootDir.body.data.entries.map((e) => e.name)).toEqual(['src', 'README.md']);

    const fileContent = await dev.agent.get(
      `/api/v1/workspaces/${workspaceId}/repositories/${repoId}/contents?branch=feature/rag&path=src/app.js`
    );
    expect(fileContent.status).toBe(200);
    expect(fileContent.body.data.content).toContain("console.log('hello');");

    const commitsRes = await dev.agent.get(
      `/api/v1/workspaces/${workspaceId}/repositories/${repoId}/commits?branch=feature/rag`
    );
    expect(commitsRes.status).toBe(200);
    expect(commitsRes.body.data.items[0].sha).toBe('abc1234567890');

    // Trigger sync job -> 202 queued
    const syncRes = await dev.agent
      .post(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}/sync`)
      .set('X-CSRF-Token', dev.csrf)
      .send({ branch: 'main' });
    expect(syncRes.status).toBe(202);
    expect(syncRes.body.data.repository.syncStatus).toBe('queued');
    expect(enqueuedJobs).toHaveLength(1);

    // Simulate BullMQ worker execution with a newer commit on GitHub
    currentCommitSha = 'fff9999999999';
    currentCommitMsg = 'feat: add rag foundation';
    const workerResult = await processRepoSyncJob(
      { data: enqueuedJobs[0].payload },
      { githubService }
    );
    expect(workerResult.syncStatus).toBe('completed');
    expect(workerResult.lastCommitSha).toBe('fff9999999999');

    const refreshedRepo = await Repository.findById(repoId);
    expect(refreshedRepo.syncStatus).toBe('completed');
    expect(refreshedRepo.lastCommitMessage).toBe('feat: add rag foundation');

    // Developer cannot delete repository (Owner/Admin only)
    const devDelete = await dev.agent
      .delete(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}`)
      .set('X-CSRF-Token', dev.csrf);
    expect(devDelete.status).toBe(403);

    // Owner can delete repository
    const ownerDelete = await owner.agent
      .delete(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}`)
      .set('X-CSRF-Token', owner.csrf);
    expect(ownerDelete.status).toBe(200);
  });
});
