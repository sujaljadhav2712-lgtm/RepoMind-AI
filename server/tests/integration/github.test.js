import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { createGitHubService } from '../../src/services/github.service.js';
import { clearTestDb, startTestDb, stopTestDb } from '../helpers/mongoTestDb.js';

function makeMockFetch({ tokenValid = true } = {}) {
  return async (url) => {
    const okJson = (status, body) => ({
      status,
      ok: status >= 200 && status < 300,
      headers: { get: (k) => (k.toLowerCase() === 'content-type' ? 'application/json' : null) },
      json: async () => body,
      text: async () => JSON.stringify(body),
    });

    if (url.includes('/login/oauth/access_token')) {
      return okJson(200, {
        access_token: 'gho_mock_oauth_token_987654',
        scope: 'read:user,user:email,repo',
        token_type: 'bearer',
      });
    }
    if (url.endsWith('/user')) {
      if (!tokenValid) {
        return okJson(401, { message: 'Bad credentials' });
      }
      return okJson(200, {
        id: 42001,
        login: 'octodev',
        name: 'Octo Dev',
        email: 'octodev@github.local',
        avatar_url: 'https://avatars.githubusercontent.com/u/42001',
        html_url: 'https://github.com/octodev',
      });
    }
    if (url.includes('/user/repos')) {
      if (!tokenValid) {
        return okJson(401, { message: 'Bad credentials' });
      }
      return okJson(200, [
        {
          id: 1001,
          name: 'repomind-demo',
          full_name: 'octodev/repomind-demo',
          owner: { login: 'octodev' },
          description: 'Public AI repo',
          private: false,
          html_url: 'https://github.com/octodev/repomind-demo',
          default_branch: 'main',
          language: 'JavaScript',
          stargazers_count: 18,
          forks_count: 3,
          open_issues_count: 1,
          size: 512,
        },
        {
          id: 1002,
          name: 'secret-backend',
          full_name: 'octodev/secret-backend',
          owner: { login: 'octodev' },
          description: 'Private Node service',
          private: true,
          html_url: 'https://github.com/octodev/secret-backend',
          default_branch: 'develop',
          language: 'TypeScript',
          stargazers_count: 0,
          forks_count: 0,
          open_issues_count: 4,
          size: 1024,
        },
      ]);
    }
    return okJson(404, { message: 'Not Found' });
  };
}

describe('Phase 2 GitHub OAuth & Account Connection API', () => {
  let app;
  let tokenValidFlag = true;

  beforeAll(async () => {
    await startTestDb();
    const githubService = createGitHubService({
      fetchImpl: (...args) => makeMockFetch({ tokenValid: tokenValidFlag })(...args),
      config: {
        clientId: 'mock-gh-client',
        clientSecret: 'mock-gh-secret',
        callbackUrl: 'http://localhost:5000/api/v1/github/oauth/callback',
        apiBaseUrl: 'https://api.github.com',
        oauthBaseUrl: 'https://github.com',
      },
    });
    app = createApp({ github: { githubService } });
  }, 60000);

  afterAll(async () => {
    await stopTestDb();
  });

  beforeEach(async () => {
    tokenValidFlag = true;
    await clearTestDb();
  });

  it('completes OAuth state flow, encrypts token at rest, never exposes it, and lists public/private repos', async () => {
    const agent = request.agent(app);
    const reg = await agent.post('/api/v1/auth/register').send({
      name: 'GitHub User',
      email: 'ghuser@repomind.dev',
      password: 'Password123',
    });
    const csrf = reg.body.data.csrfToken;

    // 1. Start OAuth
    const startRes = await agent.get('/api/v1/github/oauth/start');
    expect(startRes.status).toBe(200);
    const authUrl = new URL(startRes.body.data.authorizeUrl);
    const state = authUrl.searchParams.get('state');
    expect(state).toBeTruthy();

    // 2. Tampered state must fail
    const badCallback = await agent.get(
      `/api/v1/github/oauth/callback?code=abc&state=${state}tampered&format=json`
    );
    expect(badCallback.status).toBe(400);
    expect(badCallback.body.error.code).toBe('OAUTH_STATE_INVALID');

    // 3. Re-initiate OAuth (since callback clears state cookie) and complete callback
    const restart = await agent.get('/api/v1/github/oauth/start');
    const validState = new URL(restart.body.data.authorizeUrl).searchParams.get('state');

    const callbackRes = await agent.get(
      `/api/v1/github/oauth/callback?code=valid_code_123&state=${encodeURIComponent(validState)}&format=json`
    );
    expect(callbackRes.status).toBe(200);
    expect(callbackRes.body.data.user.github.connected).toBe(true);
    expect(callbackRes.body.data.user.github.username).toBe('octodev');
    expect(callbackRes.body.data.user.github.accessTokenEncrypted).toBeUndefined();

    // 4. Verify encrypted token stored in MongoDB without plaintext
    const dbUser = await User.findOne({ email: 'ghuser@repomind.dev' }).select(
      '+github.accessTokenEncrypted'
    );
    expect(dbUser.github.accessTokenEncrypted.content).toBeTruthy();
    expect(dbUser.github.accessTokenEncrypted.content).not.toContain('gho_mock_oauth_token_987654');

    // 5. List accessible repositories with search filter
    const reposRes = await agent.get('/api/v1/github/repositories?search=secret');
    expect(reposRes.status).toBe(200);
    expect(reposRes.body.data.repositories).toHaveLength(1);
    expect(reposRes.body.data.repositories[0].fullName).toBe('octodev/secret-backend');
    expect(reposRes.body.data.repositories[0].isPrivate).toBe(true);

    // 6. Simulate revoked GitHub token -> marks tokenStatus as 'revoked'
    tokenValidFlag = false;
    const revokedRes = await agent.get('/api/v1/github/repositories');
    expect(revokedRes.status).toBe(401);
    expect(revokedRes.body.error.code).toBe('GITHUB_TOKEN_INVALID');

    const meAfterRevoke = await agent.get('/api/v1/users/me');
    expect(meAfterRevoke.body.data.user.github.tokenStatus).toBe('revoked');

    // 7. Disconnect GitHub account
    const disconnectRes = await agent
      .post('/api/v1/github/disconnect')
      .set('X-CSRF-Token', csrf);
    expect(disconnectRes.status).toBe(200);
    expect(disconnectRes.body.data.user.github.connected).toBe(false);
    expect(disconnectRes.body.data.user.github.tokenStatus).toBe('disconnected');
  });
});
