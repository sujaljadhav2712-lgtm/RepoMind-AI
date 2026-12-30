/**
 * Extracts file paths and line numbers from common Node.js, browser, Python, and Java stack traces.
 */
export function parseStackTraceFrames(errorText = '') {
  if (!errorText || typeof errorText !== 'string') {
    return [];
  }

  const frames = [];
  const seen = new Set();
  const lines = errorText.split(/\r?\n/);

  const patterns = [
    // JS/Node: at fnName (path/to/file.js:42:15) or at path/to/file.js:42:15
    /at\s+(?:([^\s(]+)\s+\()?((?:[A-Za-z]:)?[^():\s]+\.[A-Za-z0-9]+):(\d+)(?::(\d+))?\)?/,
    // Python: File "path/to/file.py", line 42, in func_name
    /File\s+["']([^"']+)["'],\s+line\s+(\d+)(?:,\s+in\s+([^\s]+))?/,
    // Generic path:line(:col)
    /\b([a-zA-Z0-9_./-]+\.[a-zA-Z0-9]{1,8}):(\d+)(?::(\d+))?\b/,
  ];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    let match = patterns[0].exec(line);
    if (match) {
      const filePath = normalizeFramePath(match[2]);
      const lineNum = Number.parseInt(match[3], 10);
      const colNum = match[4] ? Number.parseInt(match[4], 10) : null;
      const key = `${filePath}:${lineNum}`;
      if (filePath && !seen.has(key)) {
        seen.add(key);
        frames.push({
          functionName: match[1] || null,
          filePath,
          line: lineNum,
          column: colNum,
        });
      }
      continue;
    }

    match = patterns[1].exec(line);
    if (match) {
      const filePath = normalizeFramePath(match[1]);
      const lineNum = Number.parseInt(match[2], 10);
      const key = `${filePath}:${lineNum}`;
      if (filePath && !seen.has(key)) {
        seen.add(key);
        frames.push({
          functionName: match[3] || null,
          filePath,
          line: lineNum,
          column: null,
        });
      }
      continue;
    }

    match = patterns[2].exec(line);
    if (match) {
      const filePath = normalizeFramePath(match[1]);
      const lineNum = Number.parseInt(match[2], 10);
      const key = `${filePath}:${lineNum}`;
      if (filePath && !seen.has(key)) {
        seen.add(key);
        frames.push({
          functionName: null,
          filePath,
          line: lineNum,
          column: match[3] ? Number.parseInt(match[3], 10) : null,
        });
      }
    }
  }

  return frames;
}

function normalizeFramePath(rawPath = '') {
  const cleaned = rawPath.replace(/\\/g, '/').replace(/^file:\/\/\/?/, '');
  if (cleaned.includes('node:internal') || cleaned.includes('/node_modules/')) {
    return cleaned;
  }
  return cleaned.replace(/^\/+/, '');
}
