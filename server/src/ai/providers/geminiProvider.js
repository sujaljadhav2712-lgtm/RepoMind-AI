import { GoogleGenAI } from '@google/genai';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/AppError.js';
import { BaseAIProvider } from './baseProvider.js';

const MAX_EMBEDDING_TOKENS = 2048;
const TOKEN_COUNT_FAST_PATH_CHARS = 4096;
const FALLBACK_CHARS_PER_TOKEN = 3;
const FALLBACK_MAX_EMBEDDING_CHARS = MAX_EMBEDDING_TOKENS * FALLBACK_CHARS_PER_TOKEN;
const TPM_WINDOW_MS = 60_000;
const MAX_ERROR_MESSAGE_LENGTH = 500;
const RETRYABLE_STATUS_CODES = new Set([429, 503]);

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function estimateEmbeddingTokens(text) {
  return Math.max(1, Math.ceil(String(text || ' ').length / FALLBACK_CHARS_PER_TOKEN));
}

/**
 * Redacts potential API key material and truncates verbose upstream error messages.
 */
function sanitizeErrorMessage(rawMessage, apiKey) {
  let message = String(rawMessage || 'Unknown error');
  if (typeof apiKey === 'string' && apiKey.length >= 8) {
    message = message.split(apiKey).join('[REDACTED_API_KEY]');
  }
  message = message
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_API_KEY]')
    .replace(/([?&]key=)[^&\s"']+/gi, '$1[REDACTED]')
    .replace(/(x-goog-api-key["']?\s*[:=]\s*["']?)[^\s"',}]+/gi, '$1[REDACTED]');
  return message.length > MAX_ERROR_MESSAGE_LENGTH
    ? `${message.slice(0, MAX_ERROR_MESSAGE_LENGTH)}...`
    : message;
}

function getRawErrorStatus(error) {
  return error?.status ?? error?.statusCode;
}

function parseRetryAfterHeader(value) {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  const asNumber = Number(value);
  if (Number.isFinite(asNumber) && asNumber >= 0) {
    return asNumber * 1000;
  }
  const asDate = Date.parse(String(value));
  if (Number.isFinite(asDate)) {
    return Math.max(0, asDate - Date.now());
  }
  return null;
}

/**
 * Extracts Retry-After / retryDelay hints (in ms) from SDK error headers or JSON error bodies.
 */
function extractRetryAfterMs(error) {
  const headers = error?.headers;
  if (headers) {
    const msHeader =
      typeof headers.get === 'function' ? headers.get('retry-after-ms') : headers['retry-after-ms'];
    if (msHeader !== null && msHeader !== undefined && msHeader !== '') {
      const parsedMs = Number(msHeader);
      if (Number.isFinite(parsedMs) && parsedMs >= 0) {
        return parsedMs;
      }
    }

    const retryHeader =
      typeof headers.get === 'function' ? headers.get('retry-after') : headers['retry-after'];
    const parsedHeader = parseRetryAfterHeader(retryHeader);
    if (parsedHeader !== null) {
      return parsedHeader;
    }
  }

  if (Number.isFinite(error?.retryAfterMs) && error.retryAfterMs >= 0) {
    return error.retryAfterMs;
  }

  const msg = String(error?.message || '');
  const retryDelayMatch = msg.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/i);
  if (retryDelayMatch) {
    return Number(retryDelayMatch[1]) * 1000;
  }

  const retryInMatch = msg.match(/retry\s+in\s+(\d+(?:\.\d+)?)s/i);
  if (retryInMatch) {
    return Number(retryInMatch[1]) * 1000;
  }

  return null;
}

async function withRetry(fn, { maxRetries, baseDelayMs, maxDelayMs, sleepFn, randomFn }) {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }
      const status = getRawErrorStatus(error);
      if (!RETRYABLE_STATUS_CODES.has(status) || attempt >= maxRetries) {
        throw error;
      }
      const hintedDelayMs = extractRetryAfterMs(error);
      let delayMs;
      if (hintedDelayMs !== null) {
        // Respect Retry-After / retryDelay strictly, adding small positive jitter to avoid herd retries.
        const jitterMs = Math.round(randomFn() * Math.min(500, hintedDelayMs * 0.1));
        delayMs = Math.min(maxDelayMs, Math.max(0, hintedDelayMs) + jitterMs);
      } else {
        const expDelayMs = baseDelayMs * 2 ** attempt;
        const jitterMs = Math.round(randomFn() * (baseDelayMs * 0.5));
        delayMs = Math.min(maxDelayMs, expDelayMs + jitterMs);
      }
      attempt += 1;
      await sleepFn(delayMs);
    }
  }
}

/**
 * Validates finiteness and non-zero norm, then L2-normalizes truncated embedding vectors
 * (required for gemini-embedding-001 when outputDimensionality < 3072).
 */
function normalizeVector(vector) {
  let sumSquares = 0;
  for (let i = 0; i < vector.length; i += 1) {
    const value = vector[i];
    if (!Number.isFinite(value)) {
      throw new AppError(
        'Gemini returned an embedding containing non-finite values',
        502,
        'AI_EMBEDDING_FAILED'
      );
    }
    sumSquares += value * value;
  }
  const norm = Math.sqrt(sumSquares);
  if (norm === 0) {
    throw new AppError(
      'Gemini returned a zero-vector embedding',
      502,
      'AI_EMBEDDING_FAILED'
    );
  }
  if (Math.abs(norm - 1) <= 1e-6) {
    return vector;
  }
  return vector.map((value) => value / norm);
}

function mapGeminiError(error, action, code, apiKey) {
  if (error instanceof AppError) {
    return error;
  }
  const rawStatus = getRawErrorStatus(error);
  const status = rawStatus === 401 || rawStatus === 403 ? 503 : rawStatus === 429 ? 429 : 502;
  const safeMessage = sanitizeErrorMessage(error?.message, apiKey);
  return new AppError(`Gemini ${action} failed: ${safeMessage}`, status, code);
}

function splitIntoTokenBoundedBatches(items, maxBatchSize, tpmLimit) {
  const batches = [];
  let currentBatch = [];
  let currentTokens = 0;

  for (const text of items) {
    const estTokens = estimateEmbeddingTokens(text);
    const exceedsCount = currentBatch.length >= maxBatchSize;
    const exceedsTpm = tpmLimit > 0 && currentBatch.length > 0 && currentTokens + estTokens > tpmLimit;

    if (exceedsCount || exceedsTpm) {
      batches.push({ texts: currentBatch, estimatedTokens: currentTokens });
      currentBatch = [];
      currentTokens = 0;
    }
    currentBatch.push(text);
    currentTokens += estTokens;
  }

  if (currentBatch.length > 0) {
    batches.push({ texts: currentBatch, estimatedTokens: currentTokens });
  }

  return batches;
}

export class GeminiProvider extends BaseAIProvider {
  constructor({
    apiKey = env.ai.geminiApiKey,
    chatModel = env.ai.geminiChatModel,
    embeddingModel = env.ai.geminiEmbeddingModel,
    dimensions = env.ai.embeddingDimensions,
    client = null,
    retryOptions = {},
    rateLimitOptions = {},
  } = {}) {
    super('gemini');
    if (!apiKey && !client) {
      throw new AppError(
        'Gemini API key is not configured on the server',
        503,
        'AI_PROVIDER_NOT_CONFIGURED'
      );
    }
    this.apiKey = apiKey || null;
    this.chatModel = chatModel;
    this.embeddingModel = embeddingModel;
    this.dimensions = dimensions;
    this.retryOptions = {
      maxRetries: retryOptions.maxRetries ?? env.ai.geminiMaxRetries ?? 4,
      baseDelayMs: retryOptions.baseDelayMs ?? env.ai.geminiRetryBaseDelayMs ?? 2000,
      maxDelayMs: retryOptions.maxDelayMs ?? env.ai.geminiRetryMaxDelayMs ?? 65000,
      sleepFn: retryOptions.sleepFn ?? defaultSleep,
      randomFn: retryOptions.randomFn ?? Math.random,
    };
    this.rateLimitOptions = {
      batchSize: Math.max(1, rateLimitOptions.batchSize ?? env.ai.geminiEmbeddingBatchSize ?? 10),
      tpmLimit: Math.max(0, rateLimitOptions.tpmLimit ?? env.ai.geminiEmbeddingTpmLimit ?? 24000),
      minDelayMs: Math.max(0, rateLimitOptions.minDelayMs ?? env.ai.geminiEmbeddingMinDelayMs ?? 650),
      nowFn: rateLimitOptions.nowFn ?? Date.now,
    };
    this._embeddingQueue = Promise.resolve();
    this._embeddingTokenWindow = [];
    this._lastEmbeddingRequestAt = 0;

    this.client =
      client ||
      new GoogleGenAI({
        apiKey,
        // Disable internal SDK retries so our bounded retryOptions control total attempts & backoff.
        httpOptions: {
          timeout: 45000,
          retryOptions: { attempts: 1 },
        },
      });
  }

  /**
   * Serializes embedding requests inside this provider instance (concurrency = 1)
   * so indexing and query embeddings share one accurate TPM sliding window.
   */
  _runEmbeddingExclusive(task) {
    const run = this._embeddingQueue.then(task, task);
    this._embeddingQueue = run.catch(() => {});
    return run;
  }

  async _acquireEmbeddingBudget(estimatedTokens) {
    const { tpmLimit, minDelayMs, nowFn } = this.rateLimitOptions;
    const { sleepFn } = this.retryOptions;

    while (true) {
      const now = nowFn();
      const cutoff = now - TPM_WINDOW_MS;
      this._embeddingTokenWindow = this._embeddingTokenWindow.filter((entry) => entry.timestamp > cutoff);

      let waitMs = 0;
      if (minDelayMs > 0 && this._lastEmbeddingRequestAt > 0) {
        const elapsedSinceLast = now - this._lastEmbeddingRequestAt;
        if (elapsedSinceLast < minDelayMs) {
          waitMs = Math.max(waitMs, minDelayMs - elapsedSinceLast);
        }
      }

      if (tpmLimit > 0 && this._embeddingTokenWindow.length > 0) {
        const usedTokens = this._embeddingTokenWindow.reduce((sum, entry) => sum + entry.tokens, 0);
        if (usedTokens + estimatedTokens > tpmLimit) {
          const oldest = this._embeddingTokenWindow[0];
          const tpmWaitMs = oldest.timestamp + TPM_WINDOW_MS - now + 50;
          waitMs = Math.max(waitMs, Math.min(TPM_WINDOW_MS + 5000, tpmWaitMs));
        }
      }

      if (waitMs > 0) {
        await sleepFn(waitMs);
        continue;
      }

      this._embeddingTokenWindow.push({ timestamp: now, tokens: estimatedTokens });
      this._lastEmbeddingRequestAt = now;
      return;
    }
  }

  async ensureEmbeddingInputWithinLimit(text) {
    if (text.length <= TOKEN_COUNT_FAST_PATH_CHARS) {
      return text;
    }

    if (typeof this.client?.models?.countTokens === 'function') {
      try {
        const countResult = await withRetry(
          () =>
            this.client.models.countTokens({
              model: this.embeddingModel,
              contents: text,
            }),
          this.retryOptions
        );

        const totalTokens = countResult?.totalTokens;
        if (Number.isFinite(totalTokens)) {
          if (totalTokens > MAX_EMBEDDING_TOKENS) {
            throw new AppError(
              `Embedding input exceeds the ${MAX_EMBEDDING_TOKENS}-token limit (${totalTokens} tokens). Split the code chunk before indexing or querying.`,
              400,
              'AI_EMBEDDING_INPUT_TOO_LARGE'
            );
          }
          return text;
        }
      } catch (error) {
        if (error instanceof AppError) {
          throw error;
        }
        const status = getRawErrorStatus(error);
        // Only fall back to conservative character limit when countTokens itself is unsupported;
        // propagate auth, quota, and server errors transparently.
        if (status !== 400 && status !== 404) {
          throw error;
        }
      }
    }

    if (text.length > FALLBACK_MAX_EMBEDDING_CHARS) {
      throw new AppError(
        `Embedding input likely exceeds the ${MAX_EMBEDDING_TOKENS}-token limit (${text.length} chars; conservative limit ${FALLBACK_MAX_EMBEDDING_CHARS} chars). Split the code chunk before indexing or querying.`,
        400,
        'AI_EMBEDDING_INPUT_TOO_LARGE'
      );
    }

    return text;
  }

  async generateEmbeddings(texts = []) {
    if (!Array.isArray(texts) || texts.length === 0) {
      return [];
    }

    return this._runEmbeddingExclusive(async () => {
      const normalizedTexts = texts.map((t) => String(t || ' '));
      const allEmbeddings = [];

      try {
        const validatedTexts = [];
        for (const text of normalizedTexts) {
          validatedTexts.push(await this.ensureEmbeddingInputWithinLimit(text));
        }

        const batches = splitIntoTokenBoundedBatches(
          validatedTexts,
          this.rateLimitOptions.batchSize,
          this.rateLimitOptions.tpmLimit
        );

        for (const batch of batches) {
          await this._acquireEmbeddingBudget(batch.estimatedTokens);

          const response = await withRetry(
            () =>
              this.client.models.embedContent({
                model: this.embeddingModel,
                contents: batch.texts,
                config: {
                  outputDimensionality: this.dimensions,
                },
              }),
            this.retryOptions
          );

          const embeddings = response?.embeddings;
          if (!Array.isArray(embeddings) || embeddings.length !== batch.texts.length) {
            throw new AppError(
              `Gemini embedding response count mismatch (expected ${batch.texts.length}, got ${Array.isArray(embeddings) ? embeddings.length : 0})`,
              502,
              'AI_EMBEDDING_FAILED'
            );
          }

          for (const item of embeddings) {
            if (!Array.isArray(item?.values) || item.values.length !== this.dimensions) {
              throw new AppError(
                `Gemini embedding dimension mismatch (expected ${this.dimensions}, got ${Array.isArray(item?.values) ? item.values.length : 0})`,
                502,
                'AI_EMBEDDING_FAILED'
              );
            }
            allEmbeddings.push(normalizeVector(item.values));
          }
        }
      } catch (error) {
        throw mapGeminiError(error, 'embedding request', 'AI_EMBEDDING_FAILED', this.apiKey);
      }

      return allEmbeddings;
    });
  }

  async generateChatCompletion({
    systemPrompt,
    messages = [],
    jsonMode = false,
    temperature = 0.2,
    maxTokens = 1800,
  }) {
    if (!Array.isArray(messages) || messages.length === 0) {
      throw new AppError(
        'At least one chat message is required for Gemini completion',
        400,
        'INVALID_AI_REQUEST'
      );
    }

    try {
      const contents = messages.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: String(m.content ?? '') }],
      }));

      const config = {
        temperature,
        maxOutputTokens: maxTokens,
        ...(systemPrompt ? { systemInstruction: systemPrompt } : {}),
        ...(jsonMode ? { responseMimeType: 'application/json' } : {}),
      };

      const response = await withRetry(
        () =>
          this.client.models.generateContent({
            model: this.chatModel,
            contents,
            config,
          }),
        this.retryOptions
      );

      const rawContent = response?.text || '';
      let parsedJson;
      if (jsonMode) {
        try {
          parsedJson = JSON.parse(rawContent);
        } catch {
          parsedJson = null;
        }
      }

      return {
        content: rawContent,
        parsedJson,
        usage: response?.usageMetadata || null,
      };
    } catch (error) {
      throw mapGeminiError(error, 'chat completion', 'AI_COMPLETION_FAILED', this.apiKey);
    }
  }
}
