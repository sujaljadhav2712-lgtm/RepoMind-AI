import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';
import { GeminiProvider } from './providers/geminiProvider.js';
import { MockAIProvider } from './providers/mockProvider.js';
import { OpenAIProvider } from './providers/openaiProvider.js';

/**
 * Resolves the active AI provider (OpenAI, Gemini, Mock for tests, extensible for Anthropic).
 */
export function createAIProvider({ provider = env.ai.provider, ...options } = {}) {
  switch (provider) {
    case 'openai':
      return new OpenAIProvider(options);
    case 'gemini':
      return new GeminiProvider(options);
    case 'mock':
      return new MockAIProvider(options);
    case 'anthropic':
      throw new AppError(
        `AI provider '${provider}' adapter is reserved for future configuration. Set AI_PROVIDER=openai or AI_PROVIDER=gemini.`,
        501,
        'AI_PROVIDER_NOT_IMPLEMENTED'
      );
    default:
      throw new AppError(`Unsupported AI_PROVIDER: ${provider}`, 400, 'INVALID_AI_PROVIDER');
  }
}
