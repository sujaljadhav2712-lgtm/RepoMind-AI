import { describe, expect, it } from '@jest/globals';
import request from 'supertest';
import { createApp } from '../../src/app.js';

describe('Health & readiness endpoints (/api/v1/health)', () => {
  it('GET /api/v1/health/live returns 200 alive status', async () => {
    const app = createApp();
    const res = await request(app).get('/api/v1/health/live');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe('alive');
    expect(res.body.data.service).toBe('repomind-api');
  });

  it('GET /api/v1/health returns 200 when MongoDB Atlas and Redis are connected', async () => {
    const app = createApp({
      health: {
        checkMongo: async () => ({
          status: 'connected',
          configured: true,
          latencyMs: 12,
          database: 'repomind',
        }),
        checkRedis: async () => ({
          status: 'connected',
          configured: true,
          latencyMs: 3,
        }),
      },
    });

    const res = await request(app).get('/api/v1/health');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.ready).toBe(true);
    expect(res.body.data.status).toBe('ok');
    expect(res.body.data.dependencies.mongodb.status).toBe('connected');
    expect(res.body.data.dependencies.redis.status).toBe('connected');
  });

  it('GET /api/v1/health returns 503 degraded when MongoDB is disconnected', async () => {
    const app = createApp({
      health: {
        checkMongo: async () => ({
          status: 'disconnected',
          configured: true,
          latencyMs: null,
          detail: 'Topology closed',
        }),
        checkRedis: async () => ({
          status: 'connected',
          configured: true,
          latencyMs: 2,
        }),
      },
    });

    const res = await request(app).get('/api/v1/health');

    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.data.ready).toBe(false);
    expect(res.body.data.status).toBe('degraded');
    expect(res.body.data.dependencies.mongodb.status).toBe('disconnected');
  });

  it('GET /api/v1/health returns 503 degraded when Redis is unconfigured or disconnected', async () => {
    const app = createApp({
      health: {
        checkMongo: async () => ({
          status: 'connected',
          configured: true,
          latencyMs: 10,
        }),
        checkRedis: async () => ({
          status: 'disconnected',
          configured: true,
          latencyMs: null,
          detail: 'ECONNREFUSED',
        }),
      },
    });

    const res = await request(app).get('/api/v1/health');

    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.data.status).toBe('degraded');
    expect(res.body.data.dependencies.redis.status).toBe('disconnected');
  });
});
