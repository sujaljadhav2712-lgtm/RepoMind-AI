import { describe, expect, it } from '@jest/globals';
import { parseEnv } from '../../src/config/env.js';

describe('Environment validation (parseEnv)', () => {
  it('applies safe defaults in test mode', () => {
    const config = parseEnv({ NODE_ENV: 'test' });
    expect(config.nodeEnv).toBe('test');
    expect(config.isTest).toBe(true);
    expect(config.port).toBe(5000);
    expect(config.ai.provider).toBe('mock');
    expect(config.ai.embeddingDimensions).toBe(1536);
  });

  it('defaults AI_PROVIDER to openai in development', () => {
    const config = parseEnv({ NODE_ENV: 'development' });
    expect(config.ai.provider).toBe('openai');
    expect(config.redisUrl).toBe('redis://localhost:6379');
  });

  it('rejects invalid MONGODB_URI schemes', () => {
    expect(() =>
      parseEnv({
        NODE_ENV: 'development',
        MONGODB_URI: 'https://not-mongo.example.com',
      })
    ).toThrow(/MONGODB_URI/);
  });

  it('rejects invalid REDIS_URL schemes', () => {
    expect(() =>
      parseEnv({
        NODE_ENV: 'development',
        REDIS_URL: 'http://localhost:6379',
      })
    ).toThrow(/REDIS_URL/);
  });

  it('requires MONGODB_URI, REDIS_URL, and OPENAI_API_KEY in production', () => {
    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        AI_PROVIDER: 'openai',
      })
    ).toThrow(/MONGODB_URI is required in production/);

    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        MONGODB_URI: 'mongodb+srv://cluster.example.mongodb.net/repomind',
        REDIS_URL: 'rediss://redis.example.com:6379',
        AI_PROVIDER: 'openai',
      })
    ).toThrow(/OPENAI_API_KEY is required in production/);
  });

  it('accepts a complete production configuration', () => {
    const config = parseEnv({
      NODE_ENV: 'production',
      PORT: '8080',
      MONGODB_URI: 'mongodb+srv://cluster.example.mongodb.net/repomind',
      REDIS_URL: 'rediss://redis.example.com:6379',
      AI_PROVIDER: 'openai',
      OPENAI_API_KEY: 'sk-test-placeholder-for-unit-test',
    });

    expect(config.isProduction).toBe(true);
    expect(config.port).toBe(8080);
    expect(config.ai.openaiApiKey).toBe('sk-test-placeholder-for-unit-test');
  });

  it('applies Gemini defaults and validates GEMINI_API_KEY in production', () => {
    const devConfig = parseEnv({ NODE_ENV: 'development', AI_PROVIDER: 'gemini' });
    expect(devConfig.ai.provider).toBe('gemini');
    expect(devConfig.ai.geminiChatModel).toBe('gemini-3.5-flash-lite');
    expect(devConfig.ai.geminiEmbeddingModel).toBe('gemini-embedding-001');
    expect(devConfig.ai.geminiEmbeddingBatchSize).toBe(10);
    expect(devConfig.ai.geminiEmbeddingTpmLimit).toBe(24000);
    expect(devConfig.ai.geminiEmbeddingMinDelayMs).toBe(650);
    expect(devConfig.ai.geminiMaxRetries).toBe(4);
    expect(devConfig.ai.geminiRetryBaseDelayMs).toBe(2000);
    expect(devConfig.ai.geminiRetryMaxDelayMs).toBe(65000);
    expect(devConfig.ai.embeddingDimensions).toBe(1536);

    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        MONGODB_URI: 'mongodb+srv://cluster.example.mongodb.net/repomind',
        REDIS_URL: 'rediss://redis.example.com:6379',
        AI_PROVIDER: 'gemini',
      })
    ).toThrow(/GEMINI_API_KEY is required in production/);

    const prodConfig = parseEnv({
      NODE_ENV: 'production',
      MONGODB_URI: 'mongodb+srv://cluster.example.mongodb.net/repomind',
      REDIS_URL: 'rediss://redis.example.com:6379',
      AI_PROVIDER: 'gemini',
      GEMINI_API_KEY: 'gemini-test-placeholder-for-unit-test',
      GEMINI_CHAT_MODEL: 'gemini-3.8-flash',
      GEMINI_EMBEDDING_MODEL: 'gemini-embedding-2',
    });
    expect(prodConfig.ai.provider).toBe('gemini');
    expect(prodConfig.ai.geminiApiKey).toBe('gemini-test-placeholder-for-unit-test');
    expect(prodConfig.ai.geminiChatModel).toBe('gemini-3.8-flash');
    expect(prodConfig.ai.geminiEmbeddingModel).toBe('gemini-embedding-2');
  });
});
