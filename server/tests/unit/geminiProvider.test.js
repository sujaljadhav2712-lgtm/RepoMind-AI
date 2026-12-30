import { describe, expect, it, jest } from '@jest/globals';
import { createAIProvider } from '../../src/ai/aiFactory.js';
import { BaseAIProvider } from '../../src/ai/providers/baseProvider.js';
import { GeminiProvider } from '../../src/ai/providers/geminiProvider.js';
import { MockAIProvider } from '../../src/ai/providers/mockProvider.js';
import { OpenAIProvider } from '../../src/ai/providers/openaiProvider.js';
import { redactSensitive } from '../../src/config/logger.js';
import { AppError } from '../../src/utils/AppError.js';

function createMockClient({ embedContent, generateContent } = {}) {
  return {
    models: {
      embedContent: embedContent || jest.fn(),
      generateContent: generateContent || jest.fn(),
    },
  };
}

function l2Norm(vec) {
  return Math.sqrt(vec.reduce((acc, v) => acc + v * v, 0));
}

describe('GeminiProvider & AI factory integration (mocked SDK)', () => {
  it('selects Gemini, OpenAI, and Mock providers via createAIProvider while keeping Anthropic reserved', () => {
    const gemini = createAIProvider({
      provider: 'gemini',
      client: createMockClient(),
    });
    expect(gemini).toBeInstanceOf(GeminiProvider);
    expect(gemini).toBeInstanceOf(BaseAIProvider);
    expect(gemini.name).toBe('gemini');

    const openai = createAIProvider({
      provider: 'openai',
      client: { embeddings: { create: jest.fn() }, chat: { completions: { create: jest.fn() } } },
    });
    expect(openai).toBeInstanceOf(OpenAIProvider);

    const mock = createAIProvider({ provider: 'mock' });
    expect(mock).toBeInstanceOf(MockAIProvider);

    expect(() => createAIProvider({ provider: 'anthropic' })).toThrow(AppError);
    try {
      createAIProvider({ provider: 'anthropic' });
    } catch (err) {
      expect(err.statusCode).toBe(501);
      expect(err.code).toBe('AI_PROVIDER_NOT_IMPLEMENTED');
    }
  });

  it('throws 503 AI_PROVIDER_NOT_CONFIGURED when API key and client are missing', () => {
    expect(() => new GeminiProvider({ apiKey: undefined, client: null })).toThrow(AppError);
    try {
      new GeminiProvider({ apiKey: '', client: null });
    } catch (err) {
      expect(err.statusCode).toBe(503);
      expect(err.code).toBe('AI_PROVIDER_NOT_CONFIGURED');
    }
  });

  it('generates chat completion, maps assistant role to model, and returns usage metadata', async () => {
    const generateContent = jest.fn().mockResolvedValueOnce({
      text: 'This function validates user input.',
      usageMetadata: {
        promptTokenCount: 40,
        candidatesTokenCount: 12,
        totalTokenCount: 52,
      },
    });

    const provider = new GeminiProvider({
      chatModel: 'gemini-3.5-flash-lite',
      client: createMockClient({ generateContent }),
    });

    const result = await provider.generateChatCompletion({
      systemPrompt: 'You are a code intelligence assistant.',
      messages: [
        { role: 'user', content: 'What does this do?' },
        { role: 'assistant', content: 'Previous reply.' },
        { role: 'user', content: 'Explain further.' },
      ],
      jsonMode: false,
      temperature: 0.3,
      maxTokens: 500,
    });

    expect(generateContent).toHaveBeenCalledTimes(1);
    expect(generateContent).toHaveBeenCalledWith({
      model: 'gemini-3.5-flash-lite',
      contents: [
        { role: 'user', parts: [{ text: 'What does this do?' }] },
        { role: 'model', parts: [{ text: 'Previous reply.' }] },
        { role: 'user', parts: [{ text: 'Explain further.' }] },
      ],
      config: {
        systemInstruction: 'You are a code intelligence assistant.',
        temperature: 0.3,
        maxOutputTokens: 500,
      },
    });

    expect(result).toEqual({
      content: 'This function validates user input.',
      parsedJson: undefined,
      usage: {
        promptTokenCount: 40,
        candidatesTokenCount: 12,
        totalTokenCount: 52,
      },
    });
  });

  it('supports jsonMode parsing and sets parsedJson to null on malformed JSON', async () => {
    const generateContent = jest
      .fn()
      .mockResolvedValueOnce({ text: '{"answer":"ok","citations":[]}' })
      .mockResolvedValueOnce({ text: 'not-valid-json' });

    const provider = new GeminiProvider({ client: createMockClient({ generateContent }) });

    const valid = await provider.generateChatCompletion({
      systemPrompt: 'Return JSON.',
      messages: [{ role: 'user', content: 'hi' }],
      jsonMode: true,
    });
    expect(generateContent).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        config: expect.objectContaining({ responseMimeType: 'application/json' }),
      })
    );
    expect(valid.content).toBe('{"answer":"ok","citations":[]}');
    expect(valid.parsedJson).toEqual({ answer: 'ok', citations: [] });

    const invalid = await provider.generateChatCompletion({
      systemPrompt: 'Return JSON.',
      messages: [{ role: 'user', content: 'hi' }],
      jsonMode: true,
    });
    expect(invalid.content).toBe('not-valid-json');
    expect(invalid.parsedJson).toBeNull();
  });

  it('maps chat completion SDK errors to normalized AppError codes and statuses', async () => {
    const cases = [
      { rawStatus: 401, expectedStatus: 503 },
      { rawStatus: 403, expectedStatus: 503 },
      { rawStatus: 429, expectedStatus: 429 },
      { rawStatus: 500, expectedStatus: 502 },
    ];

    for (const { rawStatus, expectedStatus } of cases) {
      const errObj = Object.assign(new Error(`status ${rawStatus}`), { status: rawStatus });
      const provider = new GeminiProvider({
        client: createMockClient({
          generateContent: jest.fn().mockRejectedValue(errObj),
        }),
        retryOptions: { maxRetries: 0, sleepFn: jest.fn() },
      });

      await expect(
        provider.generateChatCompletion({
          systemPrompt: 'sys',
          messages: [{ role: 'user', content: 'hello' }],
        })
      ).rejects.toMatchObject({
        name: 'AppError',
        statusCode: expectedStatus,
        code: 'AI_COMPLETION_FAILED',
      });
    }
  });

  it('returns empty array without calling SDK when generateEmbeddings receives no texts', async () => {
    const embedContent = jest.fn();
    const provider = new GeminiProvider({ client: createMockClient({ embedContent }) });

    const result = await provider.generateEmbeddings([]);
    expect(result).toEqual([]);
    expect(embedContent).not.toHaveBeenCalled();
  });

  it('batches embeddings with safe default batch size 10, requests configured dimensions, and L2-normalizes truncated vectors', async () => {
    const dims = 4;
    const sleepFn = jest.fn().mockResolvedValue(undefined);
    const embedContent = jest.fn().mockImplementation(async ({ contents }) => ({
      embeddings: contents.map(() => ({ values: [3, 4, 0, 0] })), // norm = 5 (unnormalized)
    }));

    const provider = new GeminiProvider({
      embeddingModel: 'gemini-embedding-001',
      dimensions: dims,
      client: createMockClient({ embedContent }),
      retryOptions: { sleepFn },
      rateLimitOptions: { minDelayMs: 0 },
    });

    const inputs = Array.from({ length: 55 }, (_, i) => `chunk-${i}`);
    const vectors = await provider.generateEmbeddings(inputs);

    expect(embedContent).toHaveBeenCalledTimes(6);
    expect(embedContent.mock.calls[0][0].contents).toHaveLength(10);
    expect(embedContent.mock.calls[5][0].contents).toHaveLength(5);
    expect(embedContent.mock.calls[0][0]).toMatchObject({
      model: 'gemini-embedding-001',
      config: { outputDimensionality: dims },
    });

    expect(vectors).toHaveLength(55);
    expect(vectors[0]).toEqual([0.6, 0.8, 0, 0]);
    expect(l2Norm(vectors[0])).toBeCloseTo(1, 6);
  });

  it('throws 502 AI_EMBEDDING_FAILED on embedding count or dimension mismatch', async () => {
    const countMismatchClient = createMockClient({
      embedContent: jest.fn().mockResolvedValueOnce({ embeddings: [{ values: [1, 0, 0, 0] }] }),
    });
    const p1 = new GeminiProvider({ dimensions: 4, client: countMismatchClient });
    await expect(p1.generateEmbeddings(['a', 'b'])).rejects.toMatchObject({
      statusCode: 502,
      code: 'AI_EMBEDDING_FAILED',
    });

    const dimMismatchClient = createMockClient({
      embedContent: jest.fn().mockResolvedValueOnce({ embeddings: [{ values: [1, 0] }] }),
    });
    const p2 = new GeminiProvider({ dimensions: 4, client: dimMismatchClient });
    await expect(p2.generateEmbeddings(['a'])).rejects.toMatchObject({
      statusCode: 502,
      code: 'AI_EMBEDDING_FAILED',
    });
  });

  it('maps embedding SDK errors to normalized AppError codes and statuses', async () => {
    const cases = [
      { rawStatus: 401, expectedStatus: 503 },
      { rawStatus: 429, expectedStatus: 429 },
      { rawStatus: 503, expectedStatus: 502 },
    ];

    for (const { rawStatus, expectedStatus } of cases) {
      const errObj = Object.assign(new Error(`status ${rawStatus}`), { status: rawStatus });
      const provider = new GeminiProvider({
        dimensions: 4,
        client: createMockClient({
          embedContent: jest.fn().mockRejectedValue(errObj),
        }),
        retryOptions: { maxRetries: 0, sleepFn: jest.fn() },
      });

      await expect(provider.generateEmbeddings(['hello'])).rejects.toMatchObject({
        name: 'AppError',
        statusCode: expectedStatus,
        code: 'AI_EMBEDDING_FAILED',
      });
    }
  });

  it('redacts GEMINI_API_KEY fields in structured logs', () => {
    const redacted = redactSensitive({
      GEMINI_API_KEY: 'AIza-fake-test-value',
      geminiKey: 'AIza-fake-test-value',
      nested: { gemini_api_key: 'AIza-fake-test-value' },
    });

    expect(redacted.GEMINI_API_KEY).toBe('[REDACTED]');
    expect(redacted.geminiKey).toBe('[REDACTED]');
    expect(redacted.nested.gemini_api_key).toBe('[REDACTED]');
  });

  it('checks token count for large embedding inputs and rejects inputs exceeding 2048 tokens', async () => {
    const longText = 'x'.repeat(5000);
    const countTokens = jest
      .fn()
      .mockResolvedValueOnce({ totalTokens: 1800 })
      .mockResolvedValueOnce({ totalTokens: 2500 });
    const embedContent = jest.fn().mockResolvedValueOnce({
      embeddings: [{ values: [1, 0, 0, 0] }],
    });

    const provider = new GeminiProvider({
      dimensions: 4,
      client: { models: { countTokens, embedContent } },
      retryOptions: { sleepFn: jest.fn() },
    });

    const okResult = await provider.generateEmbeddings([longText]);
    expect(countTokens).toHaveBeenCalledTimes(1);
    expect(embedContent).toHaveBeenCalledWith({
      model: provider.embeddingModel,
      contents: [longText],
      config: { outputDimensionality: 4 },
    });
    expect(okResult).toEqual([[1, 0, 0, 0]]);

    await expect(provider.generateEmbeddings([longText])).rejects.toMatchObject({
      statusCode: 400,
      code: 'AI_EMBEDDING_INPUT_TOO_LARGE',
    });
    expect(embedContent).toHaveBeenCalledTimes(1);
  });

  it('falls back to conservative char limit when countTokens is unavailable and propagates auth errors', async () => {
    const embedContent = jest.fn().mockResolvedValue({
      embeddings: [{ values: [1, 0, 0, 0] }],
    });
    const noCountProvider = new GeminiProvider({
      dimensions: 4,
      client: {
        models: {
          countTokens: jest.fn().mockRejectedValueOnce(Object.assign(new Error('not found'), { status: 404 })),
          embedContent,
        },
      },
      retryOptions: { sleepFn: jest.fn() },
    });

    await expect(noCountProvider.generateEmbeddings(['a'.repeat(7000)])).rejects.toMatchObject({
      statusCode: 400,
      code: 'AI_EMBEDDING_INPUT_TOO_LARGE',
    });

    const authErrorProvider = new GeminiProvider({
      dimensions: 4,
      client: {
        models: {
          countTokens: jest.fn().mockRejectedValueOnce(Object.assign(new Error('unauthorized'), { status: 401 })),
          embedContent,
        },
      },
      retryOptions: { sleepFn: jest.fn() },
    });

    await expect(authErrorProvider.generateEmbeddings(['a'.repeat(5000)])).rejects.toMatchObject({
      statusCode: 503,
      code: 'AI_EMBEDDING_FAILED',
    });
  });

  it('retries transient 429/503 errors with bounded backoff and honors Retry-After / retryDelay', async () => {
    const sleepFn = jest.fn().mockResolvedValue(undefined);
    const rateErr = Object.assign(new Error('rate limited'), {
      status: 429,
      headers: { get: (name) => (name.toLowerCase() === 'retry-after' ? '2' : null) },
    });
    const unavailableErr = Object.assign(
      new Error('{"error":{"details":[{"retryDelay":"1.5s"}]}}'),
      { status: 503 }
    );

    const generateContent = jest
      .fn()
      .mockRejectedValueOnce(rateErr)
      .mockRejectedValueOnce(unavailableErr)
      .mockResolvedValueOnce({ text: 'Recovered!' });

    const provider = new GeminiProvider({
      client: createMockClient({ generateContent }),
      retryOptions: { maxRetries: 2, baseDelayMs: 500, maxDelayMs: 5000, sleepFn, randomFn: () => 0 },
    });

    const result = await provider.generateChatCompletion({
      systemPrompt: 'sys',
      messages: [{ role: 'user', content: 'hi' }],
    });

    expect(result.content).toBe('Recovered!');
    expect(generateContent).toHaveBeenCalledTimes(3);
    expect(sleepFn).toHaveBeenNthCalledWith(1, 2000);
    expect(sleepFn).toHaveBeenNthCalledWith(2, 1500);
  });

  it('caps Retry-After delay, uses exponential backoff, and never retries permanent errors', async () => {
    const sleepFn = jest.fn().mockResolvedValue(undefined);
    const hugeRetryErr = Object.assign(new Error('quota'), {
      status: 429,
      headers: { get: (name) => (name.toLowerCase() === 'retry-after' ? '3600' : null) },
    });
    const plain503 = Object.assign(new Error('unavailable'), { status: 503 });

    const generateContent = jest
      .fn()
      .mockRejectedValueOnce(hugeRetryErr)
      .mockRejectedValueOnce(plain503)
      .mockRejectedValueOnce(plain503);

    const provider = new GeminiProvider({
      client: createMockClient({ generateContent }),
      retryOptions: { maxRetries: 2, baseDelayMs: 500, maxDelayMs: 4000, sleepFn, randomFn: () => 0 },
    });

    await expect(
      provider.generateChatCompletion({
        systemPrompt: 'sys',
        messages: [{ role: 'user', content: 'hi' }],
      })
    ).rejects.toMatchObject({ statusCode: 502, code: 'AI_COMPLETION_FAILED' });

    expect(generateContent).toHaveBeenCalledTimes(3);
    expect(sleepFn).toHaveBeenNthCalledWith(1, 4000);
    expect(sleepFn).toHaveBeenNthCalledWith(2, 1000);

    const authSleep = jest.fn();
    const authCall = jest
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error('bad key'), { status: 401 }));
    const authProvider = new GeminiProvider({
      client: createMockClient({ generateContent: authCall }),
      retryOptions: { maxRetries: 2, sleepFn: authSleep },
    });

    await expect(
      authProvider.generateChatCompletion({
        systemPrompt: 'sys',
        messages: [{ role: 'user', content: 'hi' }],
      })
    ).rejects.toMatchObject({ statusCode: 503, code: 'AI_COMPLETION_FAILED' });
    expect(authCall).toHaveBeenCalledTimes(1);
    expect(authSleep).not.toHaveBeenCalled();
  });

  it('sanitizes potential API key material from Gemini error messages', async () => {
    const fakeLiteralKey = 'fake-secret-gemini-key-12345';
    const rawMsg = `Request failed for https://example.com?key=abc123 with AIzaSyFakeKeyValue123456789012345 and ${fakeLiteralKey} and x-goog-api-key: header-secret`;
    const provider = new GeminiProvider({
      apiKey: fakeLiteralKey,
      client: createMockClient({
        generateContent: jest.fn().mockRejectedValueOnce(Object.assign(new Error(rawMsg), { status: 400 })),
      }),
      retryOptions: { sleepFn: jest.fn() },
    });

    let caught;
    try {
      await provider.generateChatCompletion({
        systemPrompt: 'sys',
        messages: [{ role: 'user', content: 'hi' }],
      });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(AppError);
    expect(caught.message).not.toContain(fakeLiteralKey);
    expect(caught.message).not.toContain('AIzaSyFakeKeyValue123456789012345');
    expect(caught.message).not.toContain('key=abc123');
    expect(caught.message).not.toContain('header-secret');
  });

  it('rejects empty chat messages safely with 400 INVALID_AI_REQUEST', async () => {
    const generateContent = jest.fn();
    const provider = new GeminiProvider({ client: createMockClient({ generateContent }) });

    await expect(
      provider.generateChatCompletion({ systemPrompt: 'sys', messages: [] })
    ).rejects.toMatchObject({ statusCode: 400, code: 'INVALID_AI_REQUEST' });
    expect(generateContent).not.toHaveBeenCalled();
  });

  it('rejects zero-vector and non-finite embeddings with 502 AI_EMBEDDING_FAILED', async () => {
    const zeroProvider = new GeminiProvider({
      dimensions: 4,
      client: createMockClient({
        embedContent: jest.fn().mockResolvedValueOnce({ embeddings: [{ values: [0, 0, 0, 0] }] }),
      }),
    });
    await expect(zeroProvider.generateEmbeddings(['test'])).rejects.toMatchObject({
      statusCode: 502,
      code: 'AI_EMBEDDING_FAILED',
      message: expect.stringMatching(/zero-vector/i),
    });

    const nanProvider = new GeminiProvider({
      dimensions: 4,
      client: createMockClient({
        embedContent: jest.fn().mockResolvedValueOnce({ embeddings: [{ values: [1, Number.NaN, 0, 0] }] }),
      }),
    });
    await expect(nanProvider.generateEmbeddings(['test'])).rejects.toMatchObject({
      statusCode: 502,
      code: 'AI_EMBEDDING_FAILED',
      message: expect.stringMatching(/non-finite/i),
    });
  });

  it('uses exponential backoff with jitter and parses Google "Please retry in Xs" messages', async () => {
    const sleepFn = jest.fn().mockResolvedValue(undefined);
    const quotaErr = Object.assign(
      new Error('Quota exceeded for embed_content_free_tier_tokens. Please retry in 12.5s.'),
      { status: 429 }
    );
    const plain429 = Object.assign(new Error('rate limit'), { status: 429 });

    const embedContent = jest
      .fn()
      .mockRejectedValueOnce(plain429)
      .mockRejectedValueOnce(quotaErr)
      .mockResolvedValueOnce({ embeddings: [{ values: [1, 0, 0, 0] }] });

    const provider = new GeminiProvider({
      dimensions: 4,
      client: createMockClient({ embedContent }),
      retryOptions: { maxRetries: 2, baseDelayMs: 1000, maxDelayMs: 65000, sleepFn, randomFn: () => 0.5 },
      rateLimitOptions: { minDelayMs: 0, tpmLimit: 0 },
    });

    const vectors = await provider.generateEmbeddings(['hello']);
    expect(vectors).toEqual([[1, 0, 0, 0]]);
    expect(embedContent).toHaveBeenCalledTimes(3);
    // Attempt 0: 1000 * 2^0 + round(0.5 * 500) = 1250ms
    expect(sleepFn).toHaveBeenNthCalledWith(1, 1250);
    // Attempt 1: 12500 + round(0.5 * min(500, 1250)) = 12750ms
    expect(sleepFn).toHaveBeenNthCalledWith(2, 12750);
  });

  it('throttles embeddings via 60s TPM sliding window and dynamically splits token-heavy batches', async () => {
    let nowMs = 1_000_000;
    const sleeps = [];
    const sleepFn = jest.fn(async (ms) => {
      sleeps.push(ms);
      nowMs += ms;
    });

    const embedContent = jest.fn(async ({ contents }) => ({
      embeddings: contents.map(() => ({ values: [1, 0, 0, 0] })),
    }));

    const provider = new GeminiProvider({
      dimensions: 4,
      client: createMockClient({ embedContent }),
      retryOptions: { sleepFn, randomFn: () => 0 },
      rateLimitOptions: { batchSize: 10, tpmLimit: 1000, minDelayMs: 200, nowFn: () => nowMs },
    });

    // Each text is 1800 chars -> 600 estimated tokens; two texts = 1200 > 1000 TPM limit
    const texts = ['a'.repeat(1800), 'b'.repeat(1800)];
    const result = await provider.generateEmbeddings(texts);

    expect(result).toHaveLength(2);
    expect(embedContent).toHaveBeenCalledTimes(2);
    expect(embedContent.mock.calls[0][0].contents).toHaveLength(1);
    expect(embedContent.mock.calls[1][0].contents).toHaveLength(1);
    // Second call must wait until the 60s window expires (~60050ms)
    expect(sleeps.some((ms) => ms >= 60_000)).toBe(true);
  });

  it('serializes concurrent embedding requests so concurrency stays at 1', async () => {
    let active = 0;
    let maxActive = 0;
    const sleepFn = jest.fn().mockResolvedValue(undefined);
    const embedContent = jest.fn(async ({ contents }) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 15));
      active -= 1;
      return { embeddings: contents.map(() => ({ values: [1, 0, 0, 0] })) };
    });

    const provider = new GeminiProvider({
      dimensions: 4,
      client: createMockClient({ embedContent }),
      retryOptions: { sleepFn },
      rateLimitOptions: { minDelayMs: 0, tpmLimit: 0 },
    });

    await Promise.all([
      provider.generateEmbeddings(['first']),
      provider.generateEmbeddings(['second']),
      provider.generateEmbeddings(['third']),
    ]);

    expect(maxActive).toBe(1);
    expect(embedContent).toHaveBeenCalledTimes(3);
  });
});
