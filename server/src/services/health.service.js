import { env } from '../config/env.js';
import { getMongoReadiness } from '../config/db.js';
import { getRedisReadiness } from '../config/redis.js';

export function getLivenessStatus() {
  return {
    status: 'alive',
    service: 'repomind-api',
    environment: env.nodeEnv,
    uptimeSeconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
  };
}

/**
 * Checks live readiness of MongoDB Atlas and Redis.
 * Accepts optional checker overrides for deterministic integration testing.
 */
export async function getReadinessStatus({
  checkMongo = getMongoReadiness,
  checkRedis = getRedisReadiness,
} = {}) {
  const [mongodb, redis] = await Promise.all([checkMongo(), checkRedis()]);

  const allReady = mongodb.status === 'connected' && redis.status === 'connected';

  return {
    ready: allReady,
    status: allReady ? 'ok' : 'degraded',
    service: 'repomind-api',
    environment: env.nodeEnv,
    aiProvider: env.ai.provider,
    uptimeSeconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
    dependencies: {
      mongodb,
      redis,
    },
  };
}
