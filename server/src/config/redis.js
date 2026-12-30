import Redis from 'ioredis';
import { env } from './env.js';
import { logger } from './logger.js';

let redisClient = null;
let lastRedisError = null;

/**
 * Creates a Redis client configured for BullMQ and health checks.
 */
export function createRedisClient(url = env.redisUrl) {
  if (!url) {
    return null;
  }

  const client = new Redis(url, {
    maxRetriesPerRequest: null, // Required by BullMQ
    enableReadyCheck: true,
    lazyConnect: true,
    retryStrategy(times) {
      if (times > 5) {
        return null;
      }
      return Math.min(times * 250, 2000);
    },
  });

  client.on('error', (error) => {
    lastRedisError = error.message;
    logger.warn('Redis client error', { error: error.message });
  });

  client.on('ready', () => {
    lastRedisError = null;
    logger.info('Redis client ready');
  });

  return client;
}

export async function connectRedis(url = env.redisUrl) {
  if (!url) {
    lastRedisError = 'REDIS_URL is not configured';
    logger.warn('Redis connection skipped: REDIS_URL is not configured');
    return null;
  }

  if (!redisClient) {
    redisClient = createRedisClient(url);
  }

  if (redisClient.status === 'ready') {
    return redisClient;
  }

  try {
    await redisClient.connect();
    await redisClient.ping();
    lastRedisError = null;
    return redisClient;
  } catch (error) {
    lastRedisError = error.message;
    logger.error('Redis connection failed', { error: error.message });
    return null;
  }
}

export function getRedisClient() {
  return redisClient;
}

export async function disconnectRedis() {
  if (redisClient) {
    try {
      await redisClient.quit();
    } catch {
      redisClient.disconnect();
    } finally {
      redisClient = null;
    }
    logger.info('Disconnected from Redis');
  }
}

/**
 * Verifies live Redis readiness with a PING command.
 */
export async function getRedisReadiness() {
  if (!env.redisUrl) {
    return {
      status: 'unconfigured',
      configured: false,
      latencyMs: null,
      detail: 'REDIS_URL is not set',
    };
  }

  if (!redisClient || redisClient.status !== 'ready') {
    return {
      status: 'disconnected',
      configured: true,
      latencyMs: null,
      detail: lastRedisError || `Redis status: ${redisClient?.status || 'not initialized'}`,
    };
  }

  const startedAt = Date.now();
  try {
    const reply = await Promise.race([
      redisClient.ping(),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Redis ping timeout')), 3000)
      ),
    ]);
    return {
      status: reply === 'PONG' ? 'connected' : 'error',
      configured: true,
      latencyMs: Date.now() - startedAt,
    };
  } catch (error) {
    return {
      status: 'error',
      configured: true,
      latencyMs: Date.now() - startedAt,
      detail: error.message,
    };
  }
}
