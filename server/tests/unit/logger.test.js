import { describe, expect, it } from '@jest/globals';
import { redactSensitive } from '../../src/config/logger.js';

describe('Structured logger secret redaction', () => {
  it('masks sensitive object keys regardless of casing', () => {
    const result = redactSensitive({
      OPENAI_API_KEY: 'sk-secret-value',
      authorization: 'Bearer abc.def.ghi',
      nested: {
        password: 'my-password',
        safeField: 'visible',
      },
    });

    expect(result.OPENAI_API_KEY).toBe('[REDACTED]');
    expect(result.authorization).toBe('[REDACTED]');
    expect(result.nested.password).toBe('[REDACTED]');
    expect(result.nested.safeField).toBe('visible');
  });

  it('masks credentials embedded inside MongoDB and Redis URLs', () => {
    const mongoUri = 'mongodb+srv://adminUser:superSecret123@cluster0.mongodb.net/repomind';
    const redisUri = 'redis://default:redisPass456@redis.internal:6379';

    expect(redactSensitive(mongoUri)).toBe(
      'mongodb+srv://***:***@cluster0.mongodb.net/repomind'
    );
    expect(redactSensitive(redisUri)).toBe('redis://***:***@redis.internal:6379');
  });
});
