import { describe, expect, it } from '@jest/globals';
import request from 'supertest';
import { z } from 'zod';
import { createApp } from '../../src/app.js';
import { errorHandler } from '../../src/middlewares/errorHandler.js';
import { validate } from '../../src/middlewares/validate.js';
import { AppError } from '../../src/utils/AppError.js';

describe('Error handling & validation middleware', () => {
  it('returns 404 JSON for unknown routes', async () => {
    const app = createApp();
    const res = await request(app).get('/api/v1/unknown-endpoint');

    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('ROUTE_NOT_FOUND');
  });

  it('returns 400 INVALID_JSON when request body is malformed JSON', async () => {
    const app = createApp();
    const res = await request(app)
      .post('/api/v1/health')
      .set('Content-Type', 'application/json')
      .send('{"broken":');

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('INVALID_JSON');
  });

  it('formats Zod validation errors into 400 VALIDATION_ERROR', () => {
    const schema = z.object({ name: z.string().min(3) });
    const mw = validate({ body: schema });

    const req = { body: { name: 'a' }, query: {}, params: {} };
    let capturedError;
    mw(req, {}, (err) => {
      capturedError = err;
    });

    const jsonCalls = [];
    const res = {
      statusCode: 200,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        jsonCalls.push(body);
      },
    };

    errorHandler(capturedError, { method: 'POST', originalUrl: '/test' }, res, () => {});

    expect(res.statusCode).toBe(400);
    expect(jsonCalls[0].error.code).toBe('VALIDATION_ERROR');
    expect(jsonCalls[0].error.details[0].path).toBe('name');
  });

  it('formats operational AppError cleanly', () => {
    const err = new AppError('Workspace forbidden', 403, 'FORBIDDEN');
    const jsonCalls = [];
    const res = {
      statusCode: 200,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        jsonCalls.push(body);
      },
    };

    errorHandler(err, { method: 'GET', originalUrl: '/workspaces/1' }, res, () => {});

    expect(res.statusCode).toBe(403);
    expect(jsonCalls[0]).toEqual({
      success: false,
      error: {
        code: 'FORBIDDEN',
        message: 'Workspace forbidden',
      },
    });
  });
});
