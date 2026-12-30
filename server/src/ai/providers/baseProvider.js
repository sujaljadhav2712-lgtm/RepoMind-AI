export class BaseAIProvider {
  constructor(name) {
    this.name = name;
  }

  /**
   * @param {string[]} _texts
   * @returns {Promise<number[][]>}
   */
  async generateEmbeddings(_texts) {
    throw new Error('generateEmbeddings must be implemented by AI provider');
  }

  /**
   * @param {{ systemPrompt: string, messages: Array<{role: string, content: string}>, jsonMode?: boolean, temperature?: number, maxTokens?: number }} _params
   * @returns {Promise<{ content: string, parsedJson?: any, usage?: any }>}
   */
  async generateChatCompletion(_params) {
    throw new Error('generateChatCompletion must be implemented by AI provider');
  }
}
