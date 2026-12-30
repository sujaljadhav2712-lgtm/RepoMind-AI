import winston from 'winston';
import { env } from './env.js';

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordhash',
  'currentpassword',
  'newpassword',
  'token',
  'accesstoken',
  'refreshtoken',
  'csrftoken',
  'accesstokenencrypted',
  'authorization',
  'cookie',
  'apikey',
  'openai_api_key',
  'openaikey',
  'gemini_api_key',
  'geminikey',
  'mongodb_uri',
  'mongodburi',
  'redis_url',
  'redisurl',
  'secret',
  'clientsecret',
  'github_client_secret',
  'encryption_key',
  'encryptionkey',
  'jwt_access_secret',
  'jwt_refresh_secret',
]);

/**
 * Recursively masks sensitive fields before writing structured logs.
 */
export function redactSensitive(value, depth = 0) {
  if (depth > 6 || value === null || value === undefined) {
    return value;
  }

  if (typeof value === 'string') {
    // Redact credential pairs inside Mongo/Redis connection strings if present
    return value.replace(/(mongodb(?:\+srv)?:\/\/|rediss?:\/\/)([^:@\s]+):([^@\s]+)@/gi, '$1***:***@');
  }

  if (Array.isArray(value)) {
    return value.map((item) => redactSensitive(item, depth + 1));
  }

  if (typeof value === 'object') {
    const sanitized = {};
    for (const [key, val] of Object.entries(value)) {
      if (SENSITIVE_KEYS.has(key.toLowerCase())) {
        sanitized[key] = '[REDACTED]';
      } else {
        sanitized[key] = redactSensitive(val, depth + 1);
      }
    }
    return sanitized;
  }

  return value;
}

const redactionFormat = winston.format((info) => {
  const cleaned = redactSensitive(info);
  return Object.assign(info, cleaned);
});

const devFormat = winston.format.combine(
  winston.format.colorize(),
  winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
  winston.format.printf(({ timestamp, level, message, ...meta }) => {
    const metaKeys = Object.keys(meta).filter((k) => !['level', 'message', 'timestamp'].includes(k));
    const metaString = metaKeys.length > 0 ? ` ${JSON.stringify(meta)}` : '';
    return `[${timestamp}] ${level}: ${message}${metaString}`;
  })
);

const prodFormat = winston.format.combine(
  winston.format.timestamp(),
  winston.format.errors({ stack: true }),
  redactionFormat(),
  winston.format.json()
);

export const logger = winston.createLogger({
  level: env.isTest ? 'error' : env.logLevel,
  silent: env.isTest,
  defaultMeta: { service: 'repomind-backend' },
  format: env.isProduction ? prodFormat : winston.format.combine(redactionFormat(), devFormat),
  transports: [new winston.transports.Console()],
});
