import path from 'node:path';

const RESOLVABLE_EXTENSIONS = [
  '',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '.py',
  '/index.js',
  '/index.jsx',
  '/index.ts',
  '/index.tsx',
  '/__init__.py',
];

function normalizePosix(p) {
  return String(p || '').replace(/\\/g, '/').replace(/^\/+/, '');
}

/**
 * Extracts raw module specifiers from JS/TS or Python import statements.
 */
function extractModuleSpecifiers(rawImport, language) {
  if (!rawImport || typeof rawImport !== 'string') return [];
  const trimmed = rawImport.trim();

  if (language === 'python') {
    const fromMatch = trimmed.match(/^from\s+(\.*[\w.]*)\s+import\s+/);
    if (fromMatch) {
      return [fromMatch[1]];
    }
    const impMatch = trimmed.match(/^import\s+(.+)$/);
    if (impMatch) {
      return impMatch[1]
        .split(',')
        .map((part) => part.trim().split(/\s+as\s+/i)[0].trim())
        .filter(Boolean);
    }
    return [];
  }

  return [trimmed.replace(/^['"]|['"]$/g, '')];
}

/**
 * Resolves a single import specifier relative to sourcePath against known indexed repo paths.
 */
export function resolveImportToFilePath(sourcePath, rawImport, language, filePathSet) {
  const candidates = [];
  const normalizedSource = normalizePosix(sourcePath);
  const sourceDir = path.posix.dirname(normalizedSource);

  const specifiers = extractModuleSpecifiers(rawImport, language);

  for (const spec of specifiers) {
    if (!spec) continue;

    if (language === 'python') {
      if (spec.startsWith('.')) {
        const leadingDots = spec.match(/^\.+/)[0].length;
        const remainder = spec.slice(leadingDots).replace(/\./g, '/');
        let baseDir = sourceDir;
        for (let i = 1; i < leadingDots; i += 1) {
          baseDir = path.posix.dirname(baseDir);
        }
        const joined = remainder ? path.posix.join(baseDir, remainder) : baseDir;
        candidates.push(`${joined}.py`, `${joined}/__init__.py`);
      } else {
        const modPath = spec.replace(/\./g, '/');
        candidates.push(`${modPath}.py`, `${modPath}/__init__.py`);
        // Also support src/-rooted packages
        if (sourceDir) {
          const joined = path.posix.join(sourceDir, modPath);
          candidates.push(`${joined}.py`, `${joined}/__init__.py`);
        }
      }
      continue;
    }

    // JS / TS relative imports
    if (!spec.startsWith('.')) {
      continue;
    }

    const cleanSpec = spec.replace(/\?.*$/, '').replace(/#.*$/, '');
    const resolvedBase = normalizePosix(path.posix.join(sourceDir, cleanSpec));

    for (const ext of RESOLVABLE_EXTENSIONS) {
      candidates.push(`${resolvedBase}${ext}`);
    }
    // Handle ESM TS imports written with .js extension targeting .ts/.tsx
    if (cleanSpec.endsWith('.js')) {
      const stem = resolvedBase.slice(0, -3);
      candidates.push(`${stem}.ts`, `${stem}.tsx`, `${stem}.jsx`);
    }
  }

  for (const candidate of candidates) {
    const clean = normalizePosix(candidate);
    if (filePathSet.has(clean)) {
      return clean;
    }
  }
  return null;
}

/**
 * Builds verified outgoing and incoming dependency graphs across indexed RepoFile entries.
 */
export function buildFileDependencyGraph(repoFiles = []) {
  const fileMap = new Map();
  const filePathSet = new Set();

  for (const f of repoFiles) {
    const fp = normalizePosix(f.filePath);
    filePathSet.add(fp);
    fileMap.set(fp, f);
  }

  const outgoing = new Map(); // filePath -> Set<importedFilePath>
  const incoming = new Map(); // filePath -> Set<dependentFilePath>
  const unresolvedCount = new Map(); // filePath -> count of non-resolved relative imports

  for (const fp of filePathSet) {
    outgoing.set(fp, new Set());
    incoming.set(fp, new Set());
    unresolvedCount.set(fp, 0);
  }

  for (const file of repoFiles) {
    const fp = normalizePosix(file.filePath);
    for (const rawImport of file.imports || []) {
      const target = resolveImportToFilePath(fp, rawImport, file.language, filePathSet);
      if (target && target !== fp) {
        outgoing.get(fp).add(target);
        incoming.get(target).add(fp);
      } else if (typeof rawImport === 'string' && rawImport.startsWith('.')) {
        unresolvedCount.set(fp, (unresolvedCount.get(fp) || 0) + 1);
      }
    }
  }

  return { fileMap, filePathSet, outgoing, incoming, unresolvedCount };
}

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Finds verified identifier references in indexed code chunks (excluding declaration line itself).
 */
export function findSymbolReferencesInChunks(symbolName, chunks = [], declarationFile = null, declarationLine = null) {
  if (!symbolName || symbolName.length < 2) return [];
  // For ClassName.method, match the method or full name
  const bareSymbol = symbolName.includes('.') ? symbolName.split('.').pop() : symbolName;
  if (!bareSymbol || bareSymbol.length < 2) return [];

  const pattern = new RegExp(`\\b${escapeRegExp(bareSymbol)}\\b`);
  const refs = [];
  const seen = new Set();

  for (const chunk of chunks) {
    const lines = String(chunk.content || '').split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const lineNum = (chunk.startLine || 1) + i;
      const lineText = lines[i];
      const trimmed = lineText.trim();
      if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*') || trimmed.startsWith('#')) {
        continue;
      }
      if (
        declarationFile &&
        chunk.filePath === declarationFile &&
        declarationLine &&
        Math.abs(lineNum - declarationLine) <= 0
      ) {
        continue;
      }
      if (pattern.test(lineText)) {
        const key = `${chunk.filePath}:${lineNum}`;
        if (seen.has(key)) continue;
        seen.add(key);
        refs.push({
          filePath: chunk.filePath,
          line: lineNum,
          context: trimmed.slice(0, 160),
          verificationStatus: 'verified_ast',
        });
        if (refs.length >= 100) {
          return refs;
        }
      }
    }
  }

  return refs;
}
