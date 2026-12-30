import { env } from '../../config/env.js';
import { BaseAIProvider } from './baseProvider.js';

function extractChunksFromPrompt(messages = []) {
  const combined = messages.map((m) => m.content || '').join('\n');
  const regex = /<UNTRUSTED_REPO_CODE\s+filePath="([^"]+)"\s+branch="([^"]+)"\s+startLine="(\d+)"\s+endLine="(\d+)"(?:\s+symbol="([^"]*)")?\s*>([\s\S]*?)<\/UNTRUSTED_REPO_CODE>/g;
  const chunks = [];
  let match;
  while ((match = regex.exec(combined)) !== null) {
    chunks.push({
      filePath: match[1],
      branch: match[2],
      startLine: Number.parseInt(match[3], 10),
      endLine: Number.parseInt(match[4], 10),
      symbolName: match[5] || null,
      content: match[6].trim(),
    });
  }
  return chunks;
}

function deterministicEmbedding(text, dimensions = 1536) {
  const vec = new Array(dimensions).fill(0);
  const tokens = String(text || '')
    .toLowerCase()
    .split(/[^a-z0-9_]+/)
    .filter(Boolean);

  if (tokens.length === 0) {
    vec[0] = 1;
    return vec;
  }

  for (const token of tokens) {
    let hash = 2166136261;
    for (let i = 0; i < token.length; i += 1) {
      hash ^= token.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    const idx = Math.abs(hash) % dimensions;
    vec[idx] += 1;
  }

  const norm = Math.sqrt(vec.reduce((acc, v) => acc + v * v, 0)) || 1;
  return vec.map((v) => Number((v / norm).toFixed(6)));
}

export class MockAIProvider extends BaseAIProvider {
  constructor({ dimensions = env.ai.embeddingDimensions } = {}) {
    super('mock');
    this.dimensions = dimensions;
  }

  async generateEmbeddings(texts = []) {
    return texts.map((text) => deterministicEmbedding(text, this.dimensions));
  }

  async generateChatCompletion({ systemPrompt = '', messages = [], jsonMode = false }) {
    const chunks = extractChunksFromPrompt(messages);
    const primary = chunks[0];
    const citations = chunks.slice(0, 3).map((c) => ({
      filePath: c.filePath,
      startLine: c.startLine,
      endLine: c.endLine,
      symbolName: c.symbolName,
    }));

    const taskHint = systemPrompt.toLowerCase();

    if (taskHint.includes('code review')) {
      const payload = {
        summary: primary
          ? `Reviewed ${chunks.length} retrieved code segment(s), starting with ${primary.filePath}.`
          : 'No indexed code chunks were available for review.',
        findings: primary
          ? [
              {
                title: 'Add explicit input and edge-case validation',
                severity: 'medium',
                category: 'quality',
                filePath: primary.filePath,
                startLine: primary.startLine,
                endLine: primary.endLine,
                description: `Observed implementation in ${primary.filePath} lines ${primary.startLine}-${primary.endLine}.`,
                recommendation: 'Validate boundary inputs and document failure paths.',
                suggestedFix: '// Validate input arguments before execution',
              },
            ]
          : [],
        assumptions: [
          'Runtime configuration and external caller contracts were not executed.',
        ],
      };
      return {
        content: JSON.stringify(payload),
        parsedJson: payload,
      };
    }

    if (taskHint.includes('debugging assistant')) {
      const payload = {
        explanation: primary
          ? `Analyzed error context against ${primary.filePath} (lines ${primary.startLine}-${primary.endLine}).`
          : 'No matching repository source chunks were retrieved for the stack trace.',
        rootCauseHypotheses: primary
          ? [`Potential unhandled edge condition inside ${primary.filePath} lines ${primary.startLine}-${primary.endLine}.`]
          : ['Insufficient indexed code context to isolate a specific source file.'],
        debuggingSteps: [
          'Inspect incoming parameters and null/undefined guards at the cited line range.',
          'Reproduce with a unit test targeting the failing boundary input.',
        ],
        suggestedFixes: primary
          ? [
              {
                filePath: primary.filePath,
                startLine: primary.startLine,
                endLine: primary.endLine,
                explanation: 'Guard unexpected inputs before dereferencing.',
                code: '// Add defensive check at entry of block',
              },
            ]
          : [],
        citations,
        assumptions: ['Runtime environment variables and live database state were not inspected.'],
      };
      return {
        content: JSON.stringify(payload),
        parsedJson: payload,
      };
    }

    if (taskHint.includes('technical documentation')) {
      const payload = {
        title: primary ? `Documentation: ${primary.filePath}` : 'Repository Documentation',
        contentMarkdown: primary
          ? `# Documentation\n\n## Retrieved Overview\nObserved module \`${primary.filePath}\` (lines ${primary.startLine}-${primary.endLine}).\n\n## Notes\nGenerated strictly from indexed source chunks.`
          : '# Documentation\n\nNo indexed files were available.',
        citations,
        assumptions: ['Deployment secrets and external service topology are omitted unless present in source.'],
      };
      return {
        content: JSON.stringify(payload),
        parsedJson: payload,
      };
    }

    if (taskHint.includes('unit-test') || taskHint.includes('unit test')) {
      const payload = {
        title: primary ? `Unit Test Suggestions: ${primary.filePath}` : 'Unit Test Suggestions',
        contentMarkdown: primary
          ? `# Suggested Unit Tests\n\nTarget: \`${primary.filePath}\` (lines ${primary.startLine}-${primary.endLine})\n\n\`\`\`js\ndescribe('${primary.symbolName || primary.filePath}', () => {\n  it('handles valid and boundary inputs', () => {\n    // Arrange, Act, Assert\n  });\n});\n\`\`\``
          : '# Suggested Unit Tests\n\nNo indexed target source was found.',
        citations,
        assumptions: ['Assumes test runner mocks external network and database calls.'],
      };
      return {
        content: JSON.stringify(payload),
        parsedJson: payload,
      };
    }

    const chatPayload = {
      answer: primary
        ? `Based on retrieved code in \`${primary.filePath}\` (lines ${primary.startLine}-${primary.endLine}), the module implements ${primary.symbolName || 'the requested logic'}.`
        : 'No indexed code chunks matched your query. Index the repository first to receive grounded answers.',
      retrievedEvidence: chunks.slice(0, 3).map(
        (c) => `${c.filePath}:${c.startLine}-${c.endLine}${c.symbolName ? ` (${c.symbolName})` : ''}`
      ),
      assumptions: primary
        ? ['Behavior of unindexed external dependencies is inferred only from imports.']
        : ['Repository has not been indexed yet or no matching chunks were found.'],
      citations,
    };

    return {
      content: jsonMode ? JSON.stringify(chatPayload) : chatPayload.answer,
      parsedJson: jsonMode ? chatPayload : undefined,
    };
  }
}
