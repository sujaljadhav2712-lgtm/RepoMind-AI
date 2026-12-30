import path from 'node:path';

export const MAX_INDEX_FILE_BYTES = 200 * 1024; // 200 KB per source file
export const MAX_INDEX_FILES_PER_RUN = 400;

const EXCLUDED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'coverage',
  '.next',
  '.nuxt',
  'out',
  'vendor',
  '__pycache__',
  '.venv',
  'venv',
  'target',
  '.idea',
  '.vscode',
  '.cache',
  'tmp',
]);

const EXCLUDED_FILENAMES = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'npm-shrinkwrap.json',
  'cargo.lock',
  'poetry.lock',
  'composer.lock',
  'gemfile.lock',
  'pipfile.lock',
  '.ds_store',
  'thumbs.db',
  '.npmrc',
  '.pypirc',
  '.netrc',
  'credentials.json',
  'id_rsa',
  'id_dsa',
  'id_ecdsa',
  'id_ed25519',
]);

const EXCLUDED_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.ico', '.bmp', '.tiff',
  '.pdf', '.zip', '.gz', '.tar', '.7z', '.rar', '.jar', '.war',
  '.exe', '.dll', '.so', '.dylib', '.bin', '.dat', '.wasm',
  '.woff', '.woff2', '.ttf', '.otf', '.eot',
  '.mp3', '.mp4', '.wav', '.mov', '.avi', '.mkv', '.webm',
  '.sqlite', '.db', '.pyc', '.pyo', '.class',
  '.pem', '.key', '.p12', '.pfx', '.crt', '.cer', '.jks', '.keystore',
  '.map',
]);

const EXTENSION_LANGUAGE_MAP = Object.freeze({
  '.js': 'javascript',
  '.mjs': 'javascript',
  '.cjs': 'javascript',
  '.jsx': 'javascript',
  '.ts': 'typescript',
  '.mts': 'typescript',
  '.cts': 'typescript',
  '.tsx': 'tsx',
  '.py': 'python',
  '.java': 'java',
  '.go': 'go',
  '.rs': 'rust',
  '.rb': 'ruby',
  '.php': 'php',
  '.cs': 'csharp',
  '.cpp': 'cpp',
  '.c': 'c',
  '.h': 'c',
  '.hpp': 'cpp',
  '.json': 'json',
  '.yml': 'yaml',
  '.yaml': 'yaml',
  '.md': 'markdown',
  '.markdown': 'markdown',
  '.sql': 'sql',
  '.sh': 'shell',
  '.ps1': 'powershell',
  '.html': 'html',
  '.css': 'css',
  '.scss': 'scss',
  '.dockerfile': 'dockerfile',
});

export function detectLanguage(filePath) {
  const baseName = path.basename(filePath || '').toLowerCase();
  if (baseName === 'dockerfile') {
    return 'dockerfile';
  }
  if (baseName === '.env.example' || baseName === '.env.sample' || baseName === '.env.template') {
    return 'dotenv';
  }
  const ext = path.extname(baseName);
  return EXTENSION_LANGUAGE_MAP[ext] || null;
}

/**
 * Evaluates whether a Git tree entry should be indexed.
 * Excludes binaries, lockfiles, generated/minified bundles, secrets, and oversized files.
 */
export function evaluateFileForIndexing(entry) {
  if (!entry || entry.type !== 'blob' || !entry.path) {
    return { allowed: false, reason: 'not_a_blob' };
  }

  const normalizedPath = entry.path.replace(/\\/g, '/');
  const segments = normalizedPath.split('/');
  const fileName = segments[segments.length - 1].toLowerCase();

  for (let i = 0; i < segments.length - 1; i += 1) {
    if (EXCLUDED_DIRS.has(segments[i].toLowerCase())) {
      return { allowed: false, reason: 'excluded_directory' };
    }
  }

  if (EXCLUDED_FILENAMES.has(fileName)) {
    return { allowed: false, reason: 'excluded_filename' };
  }

  // Exclude .env files while allowing .env.example / .env.template
  if (
    (fileName === '.env' || fileName.startsWith('.env.')) &&
    !fileName.endsWith('.example') &&
    !fileName.endsWith('.sample') &&
    !fileName.endsWith('.template')
  ) {
    return { allowed: false, reason: 'sensitive_env_file' };
  }

  if (/service[-_]?account.*\.json$/i.test(fileName) || /\.secret\./i.test(fileName)) {
    return { allowed: false, reason: 'sensitive_secret_file' };
  }

  if (fileName.endsWith('.min.js') || fileName.endsWith('.min.css') || fileName.endsWith('.bundle.js')) {
    return { allowed: false, reason: 'minified_generated_file' };
  }

  const ext = path.extname(fileName);
  if (EXCLUDED_EXTENSIONS.has(ext)) {
    return { allowed: false, reason: 'excluded_binary_or_secret_extension' };
  }

  if (typeof entry.size === 'number' && entry.size > MAX_INDEX_FILE_BYTES) {
    return { allowed: false, reason: 'file_too_large' };
  }

  const language = detectLanguage(normalizedPath);
  if (!language) {
    return { allowed: false, reason: 'unsupported_extension' };
  }

  return {
    allowed: true,
    language,
  };
}
