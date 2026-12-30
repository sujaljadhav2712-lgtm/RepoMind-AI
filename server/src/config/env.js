import crypto from 'node:crypto';
import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load server/.env in non-test environments without overriding already-set process.env values
if (process.env.NODE_ENV !== 'test') {
  dotenv.config({ path: path.resolve(__dirname, '../../.env') });
}

// Process-scoped ephemeral secrets for local dev/test when env vars are unset
const EPHEMERAL_DEV_ACCESS_SECRET = crypto.randomBytes(32).toString('hex');
const EPHEMERAL_DEV_REFRESH_SECRET = crypto.randomBytes(32).toString('hex');
const EPHEMERAL_DEV_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');

const optionalNonEmptyString = z
  .string()
  .trim()
  .optional()
  .transform((val) => (val === '' ? undefined : val));

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(5000),
    CLIENT_ORIGIN: z.string().trim().url().default('http://localhost:5173'),
    APP_BASE_URL: optionalNonEmptyString.refine(
      (val) => !val || /^https?:\/\//.test(val),
      { message: 'APP_BASE_URL must be a valid http(s) URL' }
    ),
    LOG_LEVEL: z.enum(['error', 'warn', 'info', 'http', 'debug']).default('info'),

    MONGODB_URI: optionalNonEmptyString.refine(
      (val) => !val || /^mongodb(\+srv)?:\/\//.test(val),
      { message: 'MONGODB_URI must start with mongodb:// or mongodb+srv://' }
    ),
    MONGODB_VECTOR_INDEX_NAME: z.string().trim().min(1).default('vector_index'),
    VECTOR_SEARCH_MODE: z.enum(['atlas', 'cosine_fallback']).optional(),

    REDIS_URL: optionalNonEmptyString.refine(
      (val) => !val || /^rediss?:\/\//.test(val),
      { message: 'REDIS_URL must start with redis:// or rediss://' }
    ),

    AI_PROVIDER: z.enum(['openai', 'gemini', 'anthropic', 'mock']).optional(),
    OPENAI_API_KEY: optionalNonEmptyString,
    OPENAI_CHAT_MODEL: z.string().trim().min(1).default('gpt-4o-mini'),
    OPENAI_EMBEDDING_MODEL: z.string().trim().min(1).default('text-embedding-3-small'),
    GEMINI_API_KEY: optionalNonEmptyString,
    GEMINI_CHAT_MODEL: z.string().trim().min(1).default('gemini-3.5-flash-lite'),
    GEMINI_EMBEDDING_MODEL: z.string().trim().min(1).default('gemini-embedding-001'),
    GEMINI_EMBEDDING_BATCH_SIZE: z.coerce.number().int().min(1).max(100).default(10),
    GEMINI_EMBEDDING_TPM_LIMIT: z.coerce.number().int().min(0).max(10000000).default(24000),
    GEMINI_EMBEDDING_MIN_DELAY_MS: z.coerce.number().int().min(0).max(60000).default(650),
    GEMINI_MAX_RETRIES: z.coerce.number().int().min(0).max(10).default(4),
    GEMINI_RETRY_BASE_DELAY_MS: z.coerce.number().int().min(100).max(30000).default(2000),
    GEMINI_RETRY_MAX_DELAY_MS: z.coerce.number().int().min(1000).max(120000).default(65000),
    EMBEDDING_DIMENSIONS: z.coerce.number().int().min(64).max(8192).default(1536),

    // Phase 1: Auth & Encryption
    JWT_ACCESS_SECRET: optionalNonEmptyString.refine(
      (val) => !val || val.length >= 32,
      { message: 'JWT_ACCESS_SECRET must be at least 32 characters' }
    ),
    JWT_REFRESH_SECRET: optionalNonEmptyString.refine(
      (val) => !val || val.length >= 32,
      { message: 'JWT_REFRESH_SECRET must be at least 32 characters' }
    ),
    JWT_ACCESS_EXPIRES_IN: z.string().trim().min(1).default('15m'),
    JWT_REFRESH_EXPIRES_IN: z.string().trim().min(1).default('7d'),
    ENCRYPTION_KEY: optionalNonEmptyString.refine(
      (val) => !val || /^[0-9a-fA-F]{64}$/.test(val),
      { message: 'ENCRYPTION_KEY must be a 64-character hex string (32 bytes)' }
    ),
    COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).optional(),

    // Phase 2: GitHub OAuth & API
    GITHUB_CLIENT_ID: optionalNonEmptyString,
    GITHUB_CLIENT_SECRET: optionalNonEmptyString,
    GITHUB_CALLBACK_URL: optionalNonEmptyString.refine(
      (val) => !val || /^https?:\/\//.test(val),
      { message: 'GITHUB_CALLBACK_URL must be a valid http(s) URL' }
    ),
    GITHUB_API_BASE_URL: z.string().trim().url().default('https://api.github.com'),
    GITHUB_OAUTH_BASE_URL: z.string().trim().url().default('https://github.com'),
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV === 'production') {
      if (!data.MONGODB_URI) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['MONGODB_URI'],
          message: 'MONGODB_URI is required in production',
        });
      }
      if (!data.REDIS_URL) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['REDIS_URL'],
          message: 'REDIS_URL is required in production',
        });
      }
      const resolvedProvider = data.AI_PROVIDER ?? 'openai';
      if (resolvedProvider === 'openai' && !data.OPENAI_API_KEY) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['OPENAI_API_KEY'],
          message: 'OPENAI_API_KEY is required in production when AI_PROVIDER is openai',
        });
      }
      if (resolvedProvider === 'gemini' && !data.GEMINI_API_KEY) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['GEMINI_API_KEY'],
          message: 'GEMINI_API_KEY is required in production when AI_PROVIDER is gemini',
        });
      }
    }
  });

/**
 * Validates and normalizes environment variables.
 * Exported separately from the singleton config to support unit testing.
 */
export function parseEnv(rawEnv = process.env) {
  const parsed = envSchema.safeParse(rawEnv);

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  const data = parsed.data;
  const defaultProvider = data.NODE_ENV === 'test' ? 'mock' : 'openai';
  const defaultRedisUrl = data.NODE_ENV === 'test' ? undefined : 'redis://localhost:6379';
  const isProd = data.NODE_ENV === 'production';

  return Object.freeze({
    nodeEnv: data.NODE_ENV,
    isProduction: isProd,
    isTest: data.NODE_ENV === 'test',
    port: data.PORT,
    clientOrigin: data.CLIENT_ORIGIN,
    appBaseUrl: data.APP_BASE_URL ?? data.CLIENT_ORIGIN,
    logLevel: data.LOG_LEVEL,
    mongodbUri: data.MONGODB_URI,
    mongodbVectorIndexName: data.MONGODB_VECTOR_INDEX_NAME,
    vectorSearchMode: data.VECTOR_SEARCH_MODE ?? (data.NODE_ENV === 'test' ? 'cosine_fallback' : 'atlas'),
    redisUrl: data.REDIS_URL ?? defaultRedisUrl,
    ai: Object.freeze({
      provider: data.AI_PROVIDER ?? defaultProvider,
      openaiApiKey: data.OPENAI_API_KEY,
      openaiChatModel: data.OPENAI_CHAT_MODEL,
      openaiEmbeddingModel: data.OPENAI_EMBEDDING_MODEL,
      geminiApiKey: data.GEMINI_API_KEY,
      geminiChatModel: data.GEMINI_CHAT_MODEL,
      geminiEmbeddingModel: data.GEMINI_EMBEDDING_MODEL,
      geminiEmbeddingBatchSize: data.GEMINI_EMBEDDING_BATCH_SIZE,
      geminiEmbeddingTpmLimit: data.GEMINI_EMBEDDING_TPM_LIMIT,
      geminiEmbeddingMinDelayMs: data.GEMINI_EMBEDDING_MIN_DELAY_MS,
      geminiMaxRetries: data.GEMINI_MAX_RETRIES,
      geminiRetryBaseDelayMs: data.GEMINI_RETRY_BASE_DELAY_MS,
      geminiRetryMaxDelayMs: data.GEMINI_RETRY_MAX_DELAY_MS,
      embeddingDimensions: data.EMBEDDING_DIMENSIONS,
    }),
    auth: Object.freeze({
      jwtAccessSecret: data.JWT_ACCESS_SECRET ?? EPHEMERAL_DEV_ACCESS_SECRET,
      jwtRefreshSecret: data.JWT_REFRESH_SECRET ?? EPHEMERAL_DEV_REFRESH_SECRET,
      hasExplicitJwtSecrets: Boolean(data.JWT_ACCESS_SECRET && data.JWT_REFRESH_SECRET),
      accessExpiresIn: data.JWT_ACCESS_EXPIRES_IN,
      refreshExpiresIn: data.JWT_REFRESH_EXPIRES_IN,
      encryptionKey: data.ENCRYPTION_KEY ?? EPHEMERAL_DEV_ENCRYPTION_KEY,
      hasExplicitEncryptionKey: Boolean(data.ENCRYPTION_KEY),
      cookieSecure: isProd,
      cookieSameSite: data.COOKIE_SAME_SITE ?? 'lax',
    }),
    github: Object.freeze({
      clientId: data.GITHUB_CLIENT_ID,
      clientSecret: data.GITHUB_CLIENT_SECRET,
      callbackUrl:
        data.GITHUB_CALLBACK_URL ??
        `http://localhost:${data.PORT}/api/v1/github/oauth/callback`,
      apiBaseUrl: data.GITHUB_API_BASE_URL.replace(/\/$/, ''),
      oauthBaseUrl: data.GITHUB_OAUTH_BASE_URL.replace(/\/$/, ''),
      isOAuthConfigured: Boolean(data.GITHUB_CLIENT_ID && data.GITHUB_CLIENT_SECRET),
    }),
  });
}

/**
 * Ensures production deployments do not boot with ephemeral auth or encryption secrets.
 */
export function assertProductionSecurityConfig(config = env) {
  if (!config.isProduction) {
    return;
  }
  if (!config.auth.hasExplicitJwtSecrets) {
    throw new Error('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be explicitly configured in production');
  }
  if (!config.auth.hasExplicitEncryptionKey) {
    throw new Error('ENCRYPTION_KEY must be explicitly configured in production');
  }
}

export const env = parseEnv(process.env);
