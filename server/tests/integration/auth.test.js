import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { RefreshToken } from '../../src/models/RefreshToken.js';
import { User } from '../../src/models/User.js';
import { clearTestDb, startTestDb, stopTestDb } from '../helpers/mongoTestDb.js';

describe('Phase 1 Authentication & User Profile API', () => {
  let app;
  let capturedResetToken = null;

  beforeAll(async () => {
    await startTestDb();
    app = createApp({
      auth: {
        onResetTokenGenerated: ({ rawToken }) => {
          capturedResetToken = rawToken;
        },
      },
    });
  }, 60000);

  afterAll(async () => {
    await stopTestDb();
  });

  beforeEach(async () => {
    capturedResetToken = null;
    await clearTestDb();
  });

  it('registers a user, hashes password, sets HttpOnly cookies, and denies duplicate email', async () => {
    const res = await request(app).post('/api/v1/auth/register').send({
      name: 'Alice Developer',
      email: 'alice@repomind.dev',
      password: 'Password123',
    });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.user.email).toBe('alice@repomind.dev');
    expect(res.body.data.user.passwordHash).toBeUndefined();
    expect(res.body.data.csrfToken).toBeTruthy();

    const cookies = res.headers['set-cookie'].join(';');
    expect(cookies).toContain('repomind_access=');
    expect(cookies).toContain('repomind_refresh=');
    expect(cookies).toContain('HttpOnly');

    const storedUser = await User.findOne({ email: 'alice@repomind.dev' }).select('+passwordHash');
    expect(storedUser.passwordHash).toBeTruthy();
    expect(storedUser.passwordHash).not.toBe('Password123');

    const dupRes = await request(app).post('/api/v1/auth/register').send({
      name: 'Alice Duplicate',
      email: 'alice@repomind.dev',
      password: 'Password123',
    });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.error.code).toBe('EMAIL_IN_USE');
  });

  it('rejects invalid login and prevents NoSQL operator injection', async () => {
    await request(app).post('/api/v1/auth/register').send({
      name: 'Bob Engineer',
      email: 'bob@repomind.dev',
      password: 'Password123',
    });

    const badPass = await request(app).post('/api/v1/auth/login').send({
      email: 'bob@repomind.dev',
      password: 'WrongPassword1',
    });
    expect(badPass.status).toBe(401);

    const nosqlAttempt = await request(app)
      .post('/api/v1/auth/login')
      .send({
        email: { $ne: null },
        password: { $gt: '' },
      });
    expect(nosqlAttempt.status).toBe(400);
    expect(nosqlAttempt.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('enforces auth on protected routes and CSRF on cookie mutations', async () => {
    const unauth = await request(app).get('/api/v1/users/me');
    expect(unauth.status).toBe(401);

    const agent = request.agent(app);
    const reg = await agent.post('/api/v1/auth/register').send({
      name: 'Carol Lead',
      email: 'carol@repomind.dev',
      password: 'Password123',
    });
    const csrfToken = reg.body.data.csrfToken;

    const meRes = await agent.get('/api/v1/users/me');
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.user.email).toBe('carol@repomind.dev');

    // Missing CSRF header must be blocked
    const noCsrf = await agent.patch('/api/v1/users/me').send({ bio: 'Staff Engineer' });
    expect(noCsrf.status).toBe(403);
    expect(noCsrf.body.error.code).toBe('CSRF_TOKEN_INVALID');

    // Valid CSRF header succeeds
    const updated = await agent
      .patch('/api/v1/users/me')
      .set('X-CSRF-Token', csrfToken)
      .send({ bio: 'Staff Engineer' });
    expect(updated.status).toBe(200);
    expect(updated.body.data.user.bio).toBe('Staff Engineer');
  });

  it('rotates refresh tokens, detects token reuse, and revokes on logout', async () => {
    const agent = request.agent(app);
    const loginRes = await agent.post('/api/v1/auth/register').send({
      name: 'Dave Security',
      email: 'dave@repomind.dev',
      password: 'Password123',
    });

    const initialCookies = loginRes.headers['set-cookie'];
    const initialCsrf = loginRes.body.data.csrfToken;

    // Valid refresh rotates token
    const refreshRes = await agent
      .post('/api/v1/auth/refresh')
      .set('X-CSRF-Token', initialCsrf);
    expect(refreshRes.status).toBe(200);
    const newCsrf = refreshRes.body.data.csrfToken;

    // Replay the OLD refresh token -> triggers reuse detection & revokes family
    const replayRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', initialCookies)
      .set('X-CSRF-Token', initialCsrf);
    expect(replayRes.status).toBe(401);
    expect(replayRes.body.error.code).toBe('REFRESH_TOKEN_REUSED');

    // The previously rotated session in the same family should now also be revoked
    const postRevokeRefresh = await agent
      .post('/api/v1/auth/refresh')
      .set('X-CSRF-Token', newCsrf);
    expect(postRevokeRefresh.status).toBe(401);

    // Re-login and test explicit logout revocation
    const relogin = await agent.post('/api/v1/auth/login').send({
      email: 'dave@repomind.dev',
      password: 'Password123',
    });
    const logoutRes = await agent
      .post('/api/v1/auth/logout')
      .set('X-CSRF-Token', relogin.body.data.csrfToken);
    expect(logoutRes.status).toBe(200);

    const activeCount = await RefreshToken.countDocuments({ revokedAt: null });
    expect(activeCount).toBe(0);
  });

  it('supports forgot-password, reset-password, and invalidates old password', async () => {
    await request(app).post('/api/v1/auth/register').send({
      name: 'Eve Reset',
      email: 'eve@repomind.dev',
      password: 'Password123',
    });

    const forgotRes = await request(app).post('/api/v1/auth/forgot-password').send({
      email: 'eve@repomind.dev',
    });
    expect(forgotRes.status).toBe(200);
    expect(capturedResetToken).toBeTruthy();

    const resetRes = await request(app).post('/api/v1/auth/reset-password').send({
      token: capturedResetToken,
      newPassword: 'NewPassword456',
    });
    expect(resetRes.status).toBe(200);

    // Token cannot be reused
    const reuseReset = await request(app).post('/api/v1/auth/reset-password').send({
      token: capturedResetToken,
      newPassword: 'AnotherPassword789',
    });
    expect(reuseReset.status).toBe(400);

    // Old password fails, new password succeeds
    const oldLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'eve@repomind.dev',
      password: 'Password123',
    });
    expect(oldLogin.status).toBe(401);

    const newLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'eve@repomind.dev',
      password: 'NewPassword456',
    });
    expect(newLogin.status).toBe(200);
  });

  it('enforces authentication rate limiting when enabled', async () => {
    let lastRes;
    for (let i = 0; i < 26; i += 1) {
      lastRes = await request(app)
        .post('/api/v1/auth/login')
        .set('X-Enforce-Rate-Limit', 'true')
        .send({
          email: 'nobody@repomind.dev',
          password: 'Password123',
        });
    }
    expect(lastRes.status).toBe(429);
    expect(lastRes.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
  });
});
