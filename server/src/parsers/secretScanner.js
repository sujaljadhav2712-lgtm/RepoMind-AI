const SECRET_PATTERNS = [
  {
    name: 'private_key_block',
    regex: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
    replace: () => '[REDACTED_PRIVATE_KEY]',
  },
  {
    name: 'aws_access_key',
    regex: /\bAKIA[0-9A-Z]{16}\b/g,
    replace: () => '[REDACTED_AWS_KEY]',
  },
  {
    name: 'github_token',
    regex: /\b(gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g,
    replace: () => '[REDACTED_GITHUB_TOKEN]',
  },
  {
    name: 'openai_key',
    regex: /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/g,
    replace: () => '[REDACTED_API_KEY]',
  },
  {
    name: 'slack_token',
    regex: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,
    replace: () => '[REDACTED_SLACK_TOKEN]',
  },
  {
    name: 'db_connection_credentials',
    regex: /(mongodb(?:\+srv)?:\/\/|rediss?:\/\/|postgres(?:ql)?:\/\/)([^:@\s"']+):([^@\s"']+)@/gi,
    replace: (_m, scheme) => `${scheme}***:***@`,
  },
  {
    name: 'generic_secret_assignment',
    regex: /\b(api[_-]?key|secret[_-]?key|auth[_-]?token|client[_-]?secret|password|jwt[_-]?secret)\b(\s*[:=]\s*['"`])([^'"`\n]{8,})(['"`])/gi,
    replace: (_m, key, sep, _val, quote) => `${key}${sep}[REDACTED_SECRET]${quote}`,
  },
];

/**
 * Scans source text for accidental secrets and replaces them before chunking, storage, or LLM calls.
 */
export function redactSecretsInCode(content = '') {
  if (!content || typeof content !== 'string') {
    return { sanitizedContent: '', redactionCount: 0, matchedTypes: [] };
  }

  let sanitizedContent = content;
  let redactionCount = 0;
  const matchedTypes = new Set();

  for (const pattern of SECRET_PATTERNS) {
    sanitizedContent = sanitizedContent.replace(pattern.regex, (...args) => {
      redactionCount += 1;
      matchedTypes.add(pattern.name);
      return pattern.replace(...args);
    });
  }

  return {
    sanitizedContent,
    redactionCount,
    matchedTypes: Array.from(matchedTypes),
  };
}
