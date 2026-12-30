import path from 'node:path';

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
]);

const MANIFEST_SPEC_MAP = Object.freeze({
  'package.json': { ecosystem: 'npm', format: 'package.json', isLockfile: false },
  'package-lock.json': { ecosystem: 'npm', format: 'package-lock.json', isLockfile: true },
  'requirements.txt': { ecosystem: 'pypi', format: 'requirements.txt', isLockfile: false },
  'pyproject.toml': { ecosystem: 'pypi', format: 'pyproject.toml', isLockfile: false },
  'go.mod': { ecosystem: 'go', format: 'go.mod', isLockfile: false },
  'cargo.toml': { ecosystem: 'crates.io', format: 'Cargo.toml', isLockfile: false },
  'composer.json': { ecosystem: 'packagist', format: 'composer.json', isLockfile: false },
  gemfile: { ecosystem: 'rubygems', format: 'Gemfile', isLockfile: false },
});

export function detectDependencyManifest(filePath) {
  if (!filePath || typeof filePath !== 'string') return null;
  const normalized = filePath.replace(/\\/g, '/');
  const parts = normalized.split('/');
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (EXCLUDED_DIRS.has(parts[i].toLowerCase())) {
      return null;
    }
  }
  const baseName = parts[parts.length - 1].toLowerCase();
  if (MANIFEST_SPEC_MAP[baseName]) {
    return MANIFEST_SPEC_MAP[baseName];
  }
  // Support requirements-dev.txt, requirements/base.txt, etc.
  if (/^requirements[-_.]?[a-z0-9]*\.txt$/i.test(baseName)) {
    return { ecosystem: 'pypi', format: 'requirements.txt', isLockfile: false };
  }
  return null;
}

export function cleanVersionString(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || /^(workspace:|file:|link:|git\+|https?:|github:)/i.test(trimmed)) {
    return null;
  }
  const match = trimmed.match(/(\d+)\.(\d+)(?:\.(\d+))?(-[0-9A-Za-z.-]+)?/);
  if (!match) return null;
  const major = match[1];
  const minor = match[2];
  const patch = match[3] ?? '0';
  const pre = match[4] ?? '';
  return `${major}.${minor}.${patch}${pre}`;
}

export function parseSemver(raw) {
  const cleaned = cleanVersionString(raw);
  if (!cleaned) return null;
  const match = cleaned.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] || null,
    raw: cleaned,
  };
}

/**
 * Compares two semver strings. Returns -1 if a < b, 0 if equal, 1 if a > b, null if incomparable.
 */
export function compareSemver(aRaw, bRaw) {
  const a = parseSemver(aRaw);
  const b = parseSemver(bRaw);
  if (!a || !b) return null;

  for (const field of ['major', 'minor', 'patch']) {
    if (a[field] !== b[field]) {
      return a[field] < b[field] ? -1 : 1;
    }
  }
  if (a.prerelease && !b.prerelease) return -1;
  if (!a.prerelease && b.prerelease) return 1;
  if (a.prerelease && b.prerelease && a.prerelease !== b.prerelease) {
    return a.prerelease < b.prerelease ? -1 : 1;
  }
  return 0;
}

export function classifyVersionUpdate(currentRaw, latestRaw) {
  const cmp = compareSemver(currentRaw, latestRaw);
  if (cmp === null) {
    return { isOutdated: null, updateType: null };
  }
  if (cmp >= 0) {
    return { isOutdated: false, updateType: null };
  }
  const cur = parseSemver(currentRaw);
  const lat = parseSemver(latestRaw);
  if (lat.major > cur.major) return { isOutdated: true, updateType: 'major' };
  if (lat.minor > cur.minor) return { isOutdated: true, updateType: 'minor' };
  return { isOutdated: true, updateType: 'patch' };
}

function getPkgNameFromLockPath(lockKey) {
  if (!lockKey || typeof lockKey !== 'string') return null;
  const parts = lockKey.split('node_modules/');
  const tail = parts[parts.length - 1];
  return tail ? tail.trim() : null;
}

export function parsePackageJson(content, filePath) {
  const data = JSON.parse(content);
  const dependencies = [];
  const sections = [
    { key: 'dependencies', type: 'direct' },
    { key: 'devDependencies', type: 'dev' },
    { key: 'peerDependencies', type: 'peer' },
    { key: 'optionalDependencies', type: 'optional' },
  ];

  for (const { key, type } of sections) {
    const map = data[key];
    if (!map || typeof map !== 'object' || Array.isArray(map)) continue;
    for (const [name, spec] of Object.entries(map)) {
      if (typeof spec !== 'string') continue;
      dependencies.push({
        name,
        ecosystem: 'npm',
        manifestPath: filePath,
        specVersion: spec,
        resolvedVersion: null,
        dependencyType: type,
        parentPackages: [],
      });
    }
  }

  return {
    manifest: {
      filePath,
      ecosystem: 'npm',
      format: 'package.json',
      isLockfile: false,
      name: typeof data.name === 'string' ? data.name : null,
      version: typeof data.version === 'string' ? data.version : null,
      dependencyCount: dependencies.length,
      parseError: null,
    },
    dependencies,
    edges: dependencies.map((d) => ({
      from: data.name || path.dirname(filePath) || 'root',
      to: d.name,
      manifestPath: filePath,
    })),
  };
}

export function parsePackageLockJson(content, filePath) {
  const data = JSON.parse(content);
  const lockVersion = Number(data.lockfileVersion || 1);
  const dependencies = [];
  const edges = [];

  if (lockVersion >= 2 && data.packages && typeof data.packages === 'object') {
    const rootPkg = data.packages[''] || {};
    const directSet = new Set([
      ...Object.keys(rootPkg.dependencies || {}),
      ...Object.keys(rootPkg.optionalDependencies || {}),
    ]);
    const devDirectSet = new Set(Object.keys(rootPkg.devDependencies || {}));
    const peerDirectSet = new Set(Object.keys(rootPkg.peerDependencies || {}));
    const resolvedByKey = new Map();

    for (const [pkgKey, meta] of Object.entries(data.packages)) {
      if (!pkgKey || !meta || typeof meta !== 'object') continue;
      const name = meta.name || getPkgNameFromLockPath(pkgKey);
      if (!name) continue;
      const depth = (pkgKey.match(/node_modules\//g) || []).length;
      const isTopLevel = depth === 1;
      let depType = 'transitive';
      if (isTopLevel) {
        if (directSet.has(name)) depType = 'direct';
        else if (devDirectSet.has(name)) depType = 'dev';
        else if (peerDirectSet.has(name)) depType = 'peer';
      }

      resolvedByKey.set(pkgKey, name);
      dependencies.push({
        name,
        ecosystem: 'npm',
        manifestPath: filePath,
        specVersion: '',
        resolvedVersion: typeof meta.version === 'string' ? meta.version : null,
        dependencyType: depType,
        parentPackages: [],
      });

      const subDeps = {
        ...(meta.dependencies || {}),
        ...(meta.optionalDependencies || {}),
      };
      for (const childName of Object.keys(subDeps)) {
        edges.push({ from: name, to: childName, manifestPath: filePath });
      }
    }
  } else if (data.dependencies && typeof data.dependencies === 'object') {
    // Lockfile v1 recursive tree
    const walkV1 = (depsMap, parentName = null, depth = 1) => {
      for (const [name, meta] of Object.entries(depsMap || {})) {
        if (!meta || typeof meta !== 'object') continue;
        dependencies.push({
          name,
          ecosystem: 'npm',
          manifestPath: filePath,
          specVersion: '',
          resolvedVersion: typeof meta.version === 'string' ? meta.version : null,
          dependencyType: depth === 1 ? (meta.dev ? 'dev' : 'direct') : 'transitive',
          parentPackages: parentName ? [parentName] : [],
        });
        if (parentName) {
          edges.push({ from: parentName, to: name, manifestPath: filePath });
        }
        if (meta.requires && typeof meta.requires === 'object') {
          for (const reqName of Object.keys(meta.requires)) {
            edges.push({ from: name, to: reqName, manifestPath: filePath });
          }
        }
        if (meta.dependencies && typeof meta.dependencies === 'object') {
          walkV1(meta.dependencies, name, depth + 1);
        }
      }
    };
    walkV1(data.dependencies, null, 1);
  }

  return {
    manifest: {
      filePath,
      ecosystem: 'npm',
      format: 'package-lock.json',
      isLockfile: true,
      name: typeof data.name === 'string' ? data.name : null,
      version: typeof data.version === 'string' ? data.version : null,
      dependencyCount: dependencies.length,
      parseError: null,
    },
    dependencies,
    edges,
  };
}

export function parseRequirementsTxt(content, filePath) {
  const dependencies = [];
  const lines = String(content || '').split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.split('#')[0].trim();
    if (!line || line.startsWith('-')) continue;
    // Strip environment markers (; python_version < ...)
    const reqPart = line.split(';')[0].trim();
    const match = reqPart.match(/^([A-Za-z0-9][A-Za-z0-9._-]*)(?:\[[^\]]+\])?\s*(.*)$/);
    if (!match) continue;
    const name = match[1];
    const spec = (match[2] || '').trim();
    const pinnedMatch = spec.match(/^==\s*([0-9A-Za-z.+_-]+)/);
    dependencies.push({
      name,
      ecosystem: 'pypi',
      manifestPath: filePath,
      specVersion: spec,
      resolvedVersion: pinnedMatch ? pinnedMatch[1] : null,
      dependencyType: 'direct',
      parentPackages: [],
    });
  }

  return {
    manifest: {
      filePath,
      ecosystem: 'pypi',
      format: 'requirements.txt',
      isLockfile: false,
      name: null,
      version: null,
      dependencyCount: dependencies.length,
      parseError: null,
    },
    dependencies,
    edges: dependencies.map((d) => ({
      from: path.dirname(filePath) || 'root',
      to: d.name,
      manifestPath: filePath,
    })),
  };
}

export function parsePyprojectToml(content, filePath) {
  const dependencies = [];
  let section = '';
  let inArray = false;
  let arrayDepType = 'direct';
  let projectName = null;
  let projectVersion = null;

  for (const rawLine of String(content || '').split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;

    const secMatch = line.match(/^\[([^\]]+)\]$/);
    if (secMatch) {
      section = secMatch[1].trim().toLowerCase();
      inArray = false;
      continue;
    }

    if (section === 'project') {
      const nameMatch = line.match(/^name\s*=\s*["']([^"']+)["']/);
      if (nameMatch) projectName = nameMatch[1];
      const verMatch = line.match(/^version\s*=\s*["']([^"']+)["']/);
      if (verMatch) projectVersion = verMatch[1];
      if (/^dependencies\s*=\s*\[/.test(line)) {
        inArray = !line.includes(']');
        arrayDepType = 'direct';
        const items = line.match(/["']([^"']+)["']/g) || [];
        for (const quoted of items) {
          pushPyDep(dependencies, quoted.slice(1, -1), filePath, arrayDepType);
        }
        continue;
      }
    }

    if (inArray) {
      const items = line.match(/["']([^"']+)["']/g) || [];
      for (const quoted of items) {
        pushPyDep(dependencies, quoted.slice(1, -1), filePath, arrayDepType);
      }
      if (line.includes(']')) inArray = false;
      continue;
    }

    if (section === 'project.optional-dependencies' && line.includes('[')) {
      inArray = !line.includes(']');
      arrayDepType = 'optional';
      const items = line.match(/["']([^"']+)["']/g) || [];
      for (const quoted of items) {
        pushPyDep(dependencies, quoted.slice(1, -1), filePath, arrayDepType);
      }
      continue;
    }

    if (
      section === 'tool.poetry.dependencies' ||
      section === 'tool.poetry.dev-dependencies' ||
      section.startsWith('tool.poetry.group.')
    ) {
      const kvMatch = line.match(/^([A-Za-z0-9._-]+)\s*=\s*(.+)$/);
      if (!kvMatch || kvMatch[1].toLowerCase() === 'python') continue;
      const spec = kvMatch[2].replace(/^["']|["']$/g, '').trim();
      const verFromTable = spec.match(/version\s*=\s*["']([^"']+)["']/);
      const finalSpec = verFromTable ? verFromTable[1] : spec;
      dependencies.push({
        name: kvMatch[1],
        ecosystem: 'pypi',
        manifestPath: filePath,
        specVersion: finalSpec,
        resolvedVersion: null,
        dependencyType: section.includes('dev') ? 'dev' : 'direct',
        parentPackages: [],
      });
    }
  }

  return {
    manifest: {
      filePath,
      ecosystem: 'pypi',
      format: 'pyproject.toml',
      isLockfile: false,
      name: projectName,
      version: projectVersion,
      dependencyCount: dependencies.length,
      parseError: null,
    },
    dependencies,
    edges: dependencies.map((d) => ({
      from: projectName || path.dirname(filePath) || 'root',
      to: d.name,
      manifestPath: filePath,
    })),
  };
}

function pushPyDep(target, rawReq, filePath, dependencyType) {
  const reqPart = rawReq.split(';')[0].trim();
  const match = reqPart.match(/^([A-Za-z0-9][A-Za-z0-9._-]*)(?:\[[^\]]+\])?\s*(.*)$/);
  if (!match) return;
  target.push({
    name: match[1],
    ecosystem: 'pypi',
    manifestPath: filePath,
    specVersion: (match[2] || '').trim(),
    resolvedVersion: null,
    dependencyType,
    parentPackages: [],
  });
}

export function parseGoMod(content, filePath) {
  const dependencies = [];
  let moduleName = null;
  let inRequireBlock = false;

  for (const rawLine of String(content || '').split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('//')) continue;

    if (!moduleName) {
      const modMatch = trimmed.match(/^module\s+(\S+)/);
      if (modMatch) {
        moduleName = modMatch[1];
        continue;
      }
    }

    if (/^require\s*\($/.test(trimmed)) {
      inRequireBlock = true;
      continue;
    }
    if (inRequireBlock && trimmed === ')') {
      inRequireBlock = false;
      continue;
    }

    const lineToParse = inRequireBlock
      ? trimmed
      : trimmed.startsWith('require ')
        ? trimmed.slice('require '.length).trim()
        : null;

    if (!lineToParse) continue;
    const isIndirect = /\/\/\s*indirect\b/i.test(lineToParse);
    const cleaned = lineToParse.split('//')[0].trim();
    const match = cleaned.match(/^(\S+)\s+(v?\S+)$/);
    if (!match) continue;
    dependencies.push({
      name: match[1],
      ecosystem: 'go',
      manifestPath: filePath,
      specVersion: match[2],
      resolvedVersion: match[2].replace(/^v/, ''),
      dependencyType: isIndirect ? 'transitive' : 'direct',
      parentPackages: [],
    });
  }

  return {
    manifest: {
      filePath,
      ecosystem: 'go',
      format: 'go.mod',
      isLockfile: false,
      name: moduleName,
      version: null,
      dependencyCount: dependencies.length,
      parseError: null,
    },
    dependencies,
    edges: dependencies.map((d) => ({
      from: moduleName || path.dirname(filePath) || 'root',
      to: d.name,
      manifestPath: filePath,
    })),
  };
}

export function parseCargoToml(content, filePath) {
  const dependencies = [];
  let section = '';
  let crateName = null;
  let crateVersion = null;

  for (const rawLine of String(content || '').split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;

    const secMatch = line.match(/^\[([^\]]+)\]$/);
    if (secMatch) {
      section = secMatch[1].trim().toLowerCase();
      continue;
    }

    if (section === 'package') {
      const n = line.match(/^name\s*=\s*["']([^"']+)["']/);
      if (n) crateName = n[1];
      const v = line.match(/^version\s*=\s*["']([^"']+)["']/);
      if (v) crateVersion = v[1];
      continue;
    }

    if (
      section === 'dependencies' ||
      section === 'dev-dependencies' ||
      section === 'build-dependencies'
    ) {
      const kv = line.match(/^([A-Za-z0-9._-]+)\s*=\s*(.+)$/);
      if (!kv) continue;
      const verMatch = kv[2].match(/version\s*=\s*["']([^"']+)["']/);
      const spec = verMatch ? verMatch[1] : kv[2].replace(/^["']|["']$/g, '').trim();
      dependencies.push({
        name: kv[1],
        ecosystem: 'crates.io',
        manifestPath: filePath,
        specVersion: spec,
        resolvedVersion: null,
        dependencyType: section === 'dev-dependencies' ? 'dev' : 'direct',
        parentPackages: [],
      });
    }
  }

  return {
    manifest: {
      filePath,
      ecosystem: 'crates.io',
      format: 'Cargo.toml',
      isLockfile: false,
      name: crateName,
      version: crateVersion,
      dependencyCount: dependencies.length,
      parseError: null,
    },
    dependencies,
    edges: dependencies.map((d) => ({
      from: crateName || path.dirname(filePath) || 'root',
      to: d.name,
      manifestPath: filePath,
    })),
  };
}

export function parseComposerJson(content, filePath) {
  const data = JSON.parse(content);
  const dependencies = [];
  for (const [key, type] of [
    ['require', 'direct'],
    ['require-dev', 'dev'],
  ]) {
    const map = data[key];
    if (!map || typeof map !== 'object') continue;
    for (const [name, spec] of Object.entries(map)) {
      if (name === 'php' || name.startsWith('ext-')) continue;
      dependencies.push({
        name,
        ecosystem: 'packagist',
        manifestPath: filePath,
        specVersion: String(spec),
        resolvedVersion: null,
        dependencyType: type,
        parentPackages: [],
      });
    }
  }
  return {
    manifest: {
      filePath,
      ecosystem: 'packagist',
      format: 'composer.json',
      isLockfile: false,
      name: typeof data.name === 'string' ? data.name : null,
      version: typeof data.version === 'string' ? data.version : null,
      dependencyCount: dependencies.length,
      parseError: null,
    },
    dependencies,
    edges: dependencies.map((d) => ({
      from: data.name || path.dirname(filePath) || 'root',
      to: d.name,
      manifestPath: filePath,
    })),
  };
}

export function parseGemfile(content, filePath) {
  const dependencies = [];
  for (const rawLine of String(content || '').split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    const match = line.match(/^gem\s+["']([^"']+)["'](?:\s*,\s*["']([^"']+)["'])?/);
    if (!match) continue;
    dependencies.push({
      name: match[1],
      ecosystem: 'rubygems',
      manifestPath: filePath,
      specVersion: match[2] || '',
      resolvedVersion: null,
      dependencyType: 'direct',
      parentPackages: [],
    });
  }
  return {
    manifest: {
      filePath,
      ecosystem: 'rubygems',
      format: 'Gemfile',
      isLockfile: false,
      name: null,
      version: null,
      dependencyCount: dependencies.length,
      parseError: null,
    },
    dependencies,
    edges: dependencies.map((d) => ({
      from: path.dirname(filePath) || 'root',
      to: d.name,
      manifestPath: filePath,
    })),
  };
}

export function parseDependencyFile(filePath, content) {
  const spec = detectDependencyManifest(filePath);
  if (!spec) return null;

  try {
    switch (spec.format) {
      case 'package.json':
        return parsePackageJson(content, filePath);
      case 'package-lock.json':
        return parsePackageLockJson(content, filePath);
      case 'requirements.txt':
        return parseRequirementsTxt(content, filePath);
      case 'pyproject.toml':
        return parsePyprojectToml(content, filePath);
      case 'go.mod':
        return parseGoMod(content, filePath);
      case 'Cargo.toml':
        return parseCargoToml(content, filePath);
      case 'composer.json':
        return parseComposerJson(content, filePath);
      case 'Gemfile':
        return parseGemfile(content, filePath);
      default:
        return null;
    }
  } catch (error) {
    return {
      manifest: {
        filePath,
        ecosystem: spec.ecosystem,
        format: spec.format,
        isLockfile: spec.isLockfile,
        name: null,
        version: null,
        dependencyCount: 0,
        parseError: `Failed to parse ${spec.format}: ${error.message}`,
      },
      dependencies: [],
      edges: [],
    };
  }
}

/**
 * Merges manifest & lockfile dependency results so direct deps receive resolved versions
 * and transitive dependencies from lockfiles are retained without duplicates.
 */
export function mergeManifestAndLockDependencies(parsedResults = []) {
  const manifests = [];
  const edges = [];
  const depMap = new Map();
  const parentsMap = new Map();

  // Process manifests first, then lockfiles so direct types take precedence
  const ordered = [...parsedResults].sort(
    (a, b) => Number(Boolean(a.manifest.isLockfile)) - Number(Boolean(b.manifest.isLockfile))
  );

  for (const res of ordered) {
    manifests.push(res.manifest);
    edges.push(...(res.edges || []));

    const manifestDir = path.posix.dirname(res.manifest.filePath.replace(/\\/g, '/'));
    const scopeKey = manifestDir === '.' ? '' : manifestDir;

    for (const edge of res.edges || []) {
      const childKey = `${res.manifest.ecosystem}::${scopeKey}::${edge.to}`;
      if (!parentsMap.has(childKey)) {
        parentsMap.set(childKey, new Set());
      }
      if (edge.from && edge.from !== edge.to) {
        parentsMap.get(childKey).add(edge.from);
      }
    }

    for (const dep of res.dependencies || []) {
      const key = `${dep.ecosystem}::${scopeKey}::${dep.name}`;
      if (!depMap.has(key)) {
        depMap.set(key, {
          ...dep,
          parentPackages: [...(dep.parentPackages || [])],
          vulnerabilities: [],
          latestVersion: null,
          isOutdated: null,
          updateType: null,
          registryVerified: false,
        });
      } else {
        const existing = depMap.get(key);
        if (!existing.resolvedVersion && dep.resolvedVersion) {
          existing.resolvedVersion = dep.resolvedVersion;
        }
        if (!existing.specVersion && dep.specVersion) {
          existing.specVersion = dep.specVersion;
        }
        if (existing.dependencyType === 'transitive' && dep.dependencyType !== 'transitive') {
          existing.dependencyType = dep.dependencyType;
          existing.manifestPath = dep.manifestPath;
        }
      }
    }
  }

  const dependencies = [];
  for (const [key, dep] of depMap.entries()) {
    const parents = parentsMap.get(key);
    if (parents && parents.size > 0) {
      dep.parentPackages = Array.from(new Set([...dep.parentPackages, ...parents])).slice(0, 12);
    }
    dependencies.push(dep);
  }

  // Keep unique edges capped at 1000 for document size safety
  const seenEdges = new Set();
  const dedupedEdges = [];
  for (const e of edges) {
    const k = `${e.manifestPath}::${e.from}->${e.to}`;
    if (seenEdges.has(k)) continue;
    seenEdges.add(k);
    dedupedEdges.push(e);
    if (dedupedEdges.length >= 1000) break;
  }

  return { manifests, dependencies, edges: dedupedEdges };
}
