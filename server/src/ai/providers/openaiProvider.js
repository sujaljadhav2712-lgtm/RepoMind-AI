import OpenAI from 'openai';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/AppError.js';
import { BaseAIProvider } from './baseProvider.js';

const EMBEDDING_BATCH_SIZE = 50;

export class OpenAIProvider extends BaseAIProvider {
  constructor({
    apiKey = env.ai.openaiApiKey,
    chatModel = env.ai.openaiChatModel,
    embeddingModel = env.ai.openaiEmbeddingModel,
    dimensions = env.ai.embeddingDimensions,
    client = null,
  } = {}) {
    super('openai');
    if (!apiKey && !client) {
      throw new AppError(
        'OpenAI API key is not configured on the server',
        503,
        'AI_PROVIDER_NOT_CONFIGURED'
      );
    }
    this.chatModel = chatModel;
    this.embeddingModel = embeddingModel;
    this.dimensions = dimensions;
    this.client = client || new OpenAI({ apiKey, maxRetries: 2, timeout: 45000 });
  }

  async generateEmbeddings(texts = []) {
    if (!Array.isArray(texts) || texts.length === 0) {
      return [];
    }

    const allEmbeddings = [];

    for (let i = 0; i < texts.length; i += EMBEDDING_BATCH_SIZE) {
      const batch = texts.slice(i, i + EMBEDDING_BATCH_SIZE).map((t) => String(t || ' ').slice(0, 28000));
      try {
        const response = await this.client.embeddings.create({
          model: this.embeddingModel,
          input: batch,
          dimensions: this.dimensions,
        });
        const sorted = [...response.data].sort((a, b) => a.index - b.index);
        for (const item of sorted) {
          allEmbeddings.push(item.embedding);
        }
      } catch (error) {
        if (error instanceof AppError) throw error;
        const status = error?.status === 401 ? 503 : error?.status === 429 ? 429 : 502;
        throw new AppError(
          `OpenAI embedding request failed: ${error?.message || 'Unknown error'}`,
          status,
          'AI_EMBEDDING_FAILED'
        );
      }
    }

    return allEmbeddings;
  }

  async generateChatCompletion({
    systemPrompt,
    messages = [],
    jsonMode = false,
    temperature = 0.2,
    maxTokens = 1800,
  }) {
    try {
      const response = await this.client.chat.completions.create({
        model: this.chatModel,
        temperature,
        max_tokens: maxTokens,
        ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
        messages: [
          { role: 'system', content: systemPrompt },
          ...messages.map((m) => ({ role: m.role, content: m.content })),
        ],
      });

      const rawContent = response.choices?.[0]?.message?.content || '';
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
        usage: response.usage || null,
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      const status = error?.status === 401 ? 503 : error?.status === 429 ? 429 : 502;
      throw new AppError(
        `OpenAI chat completion failed: ${error?.message || 'Unknown error'}`,
        status,
        'AI_COMPLETION_FAILED'
      );
    }
  }
}
