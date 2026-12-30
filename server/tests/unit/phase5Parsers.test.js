import { describe, expect, it } from '@jest/globals';
import {
  classifyVersionUpdate,
  compareSemver,
  detectDependencyManifest,
  mergeManifestAndLockDependencies,
  parseDependencyFile,
} from '../../src/parsers/dependencyParser.js';
import {
  buildFileDependencyGraph,
  findSymbolReferencesInChunks,
  resolveImportToFilePath,
} from '../../src/parsers/importResolver.js';

describe('Phase 5 Batch 1 Parsers (Dependencies & Import Resolver)', () => {
  it('detects supported manifests and excludes node_modules/dist paths', () => {
    expect(detectDependencyManifest('package.json')?.format).toBe('package.json');
    expect(detectDependencyManifest('client/package-lock.json')?.isLockfile).toBe(true);
    expect(detectDependencyManifest('requirements-dev.txt')?.ecosystem).toBe('pypi');
    expect(detectDependencyManifest('services/api/go.mod')?.ecosystem).toBe('go');
    expect(detectDependencyManifest('node_modules/express/package.json')).toBeNull();
    expect(detectDependencyManifest('dist/package.json')).toBeNull();
  });

  it('compares semver and classifies major/minor/patch updates safely', () => {
    expect(compareSemver('^1.2.3', '1.2.3')).toBe(0);
    expect(compareSemver('1.2.3', '2.0.0')).toBe(-1);
    expect(classifyVersionUpdate('1.2.3', '2.0.0')).toEqual({ isOutdated: true, updateType: 'major' });
    expect(classifyVersionUpdate('1.2.3', '1.4.0')).toEqual({ isOutdated: true, updateType: 'minor' });
    expect(classifyVersionUpdate('1.2.3', '1.2.9')).toEqual({ isOutdated: true, updateType: 'patch' });
    expect(classifyVersionUpdate('1.2.3', '1.2.3')).toEqual({ isOutdated: false, updateType: null });
    expect(classifyVersionUpdate('workspace:*', '1.0.0')).toEqual({ isOutdated: null, updateType: null });
  });

  it('parses package.json + package-lock.json v2 and merges transitive edges', () => {
    const pkg = parseDependencyFile(
      'package.json',
      JSON.stringify({
        name: 'demo-app',
        version: '1.0.0',
        dependencies: { express: '^4.18.2' },
        devDependencies: { jest: '^29.7.0' },
      })
    );
    const lock = parseDependencyFile(
      'package-lock.json',
      JSON.stringify({
        name: 'demo-app',
        lockfileVersion: 3,
        packages: {
          '': { name: 'demo-app', dependencies: { express: '^4.18.2' }, devDependencies: { jest: '^29.7.0' } },
          'node_modules/express': { version: '4.18.2', dependencies: { 'body-parser': '1.20.2' } },
          'node_modules/body-parser': { version: '1.20.2' },
          'node_modules/jest': { version: '29.7.0' },
        },
      })
    );

    const merged = mergeManifestAndLockDependencies([pkg, lock]);
    expect(merged.manifests).toHaveLength(2);
    const express = merged.dependencies.find((d) => d.name === 'express');
    const bodyParser = merged.dependencies.find((d) => d.name === 'body-parser');
    expect(express.dependencyType).toBe('direct');
    expect(express.resolvedVersion).toBe('4.18.2');
    expect(bodyParser.dependencyType).toBe('transitive');
    expect(bodyParser.parentPackages).toContain('express');
  });

  it('parses requirements.txt, pyproject.toml, go.mod, Cargo.toml, composer.json, Gemfile', () => {
    const req = parseDependencyFile('requirements.txt', '# comment\nrequests==2.31.0\nflask>=3.0\n-r base.txt\n');
    expect(req.dependencies).toHaveLength(2);
    expect(req.dependencies[0].resolvedVersion).toBe('2.31.0');

    const pyproj = parseDependencyFile(
      'pyproject.toml',
      '[project]\nname = "svc"\nversion = "0.1.0"\ndependencies = [\n  "fastapi>=0.110.0",\n  "uvicorn[standard]>=0.27"\n]\n'
    );
    expect(pyproj.dependencies).toHaveLength(2);

    const gomod = parseDependencyFile(
      'go.mod',
      'module example.com/app\n\nrequire (\n\tgithub.com/gin-gonic/gin v1.9.1\n\tgolang.org/x/net v0.17.0 // indirect\n)\n'
    );
    expect(gomod.dependencies.find((d) => d.name.includes('gin')).dependencyType).toBe('direct');
    expect(gomod.dependencies.find((d) => d.name.includes('net')).dependencyType).toBe('transitive');

    const cargo = parseDependencyFile('Cargo.toml', '[package]\nname = "cli"\n[dependencies]\nserde = "1.0"\n');
    expect(cargo.dependencies[0].name).toBe('serde');

    const composer = parseDependencyFile(
      'composer.json',
      JSON.stringify({ require: { php: '^8.2', 'laravel/framework': '^11.0' } })
    );
    expect(composer.dependencies).toHaveLength(1);

    const gem = parseDependencyFile('Gemfile', "source 'https://rubygems.org'\ngem 'rails', '~> 7.1'\n");
    expect(gem.dependencies[0].name).toBe('rails');

    const broken = parseDependencyFile('package.json', '{ invalid json');
    expect(broken.manifest.parseError).toContain('Failed to parse');
  });

  it('resolves JS/TS/Python imports and extracts verified symbol references', () => {
    const files = [
      { filePath: 'src/utils/math.js', language: 'javascript', imports: [], exports: ['add'] },
      { filePath: 'src/services/calc.js', language: 'javascript', imports: ['../utils/math'], exports: ['compute'] },
      { filePath: 'src/index.ts', language: 'typescript', imports: ['./services/calc.js'], exports: [] },
      { filePath: 'py/helpers.py', language: 'python', imports: [], exports: [] },
      { filePath: 'py/main.py', language: 'python', imports: ['from .helpers import run'], exports: [] },
    ];
    const pathSet = new Set(files.map((f) => f.filePath));
    expect(resolveImportToFilePath('src/services/calc.js', '../utils/math', 'javascript', pathSet)).toBe('src/utils/math.js');
    expect(resolveImportToFilePath('py/main.py', 'from .helpers import run', 'python', pathSet)).toBe('py/helpers.py');

    const graph = buildFileDependencyGraph(files);
    expect(graph.incoming.get('src/utils/math.js').has('src/services/calc.js')).toBe(true);
    expect(graph.incoming.get('src/services/calc.js').has('src/index.ts')).toBe(true);

    const refs = findSymbolReferencesInChunks(
      'add',
      [
        { filePath: 'src/utils/math.js', startLine: 1, content: 'export function add(a, b) {\n  return a + b;\n}' },
        { filePath: 'src/services/calc.js', startLine: 1, content: "import { add } from '../utils/math';\n// add comment\nexport const compute = (x) => add(x, 1);" },
      ],
      'src/utils/math.js',
      1
    );
    expect(refs).toHaveLength(2);
    expect(refs.every((r) => r.verificationStatus === 'verified_ast')).toBe(true);
  });
});
