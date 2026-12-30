import { DependencyAnalysis } from '../models/DependencyAnalysis.js';
import {
  classifyVersionUpdate,
  cleanVersionString,
  detectDependencyManifest,
  mergeManifestAndLockDependencies,
  parseDependencyFile,
} from '../parsers/dependencyParser.js';
import { logger } from '../config/logger.js';
import { publishWorkspaceEvent } from '../sockets/eventBus.js';
import { enqueueRepoAnalysisJob } from '../queues/analysisQueue.js';
import { defaultGitHubService } from './github.service.js';
import {
  getUserGitHubAccessToken,
  markGitHubTokenStatus,
} from './githubAccount.service.js';
import { findWorkspaceRepositoryOrThrow } from './repository.service.js';

const MAX_MANIFEST_FILES = 25;
const MAX_REGISTRY_CHECKS = 40;
const MAX_OSV_QUERIES = 100;
const EXTERNAL_FETCH_TIMEOUT_MS = 6000;

const OSV_ECOSYSTEM_MAP = Object.freeze({
  npm: 'npm',
  pypi: 'PyPI',
  go: 'Go',
  'crates.io': 'crates.io',
  packagist: 'Packagist',
  rubygems: 'RubyGems',
});

async function fetchJsonWithTimeout(fetchImpl, url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), EXTERNAL_FETCH_TIMEOUT_MS);
  try {
    const res = await fetchImpl(url, {
      ...options,
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'RepoMind-Dependency-Analyzer',
        ...(options.headers || {}),
      },
    });
    if (!res.ok) {
      return { ok: false, status: res.status, data: null };
    }
    const data = await res.json();
    return { ok: true, status: res.status, data };
  } catch (error) {
    return { ok: false, status: 0, data: null, error: error.message };
  } finally {
    clearTimeout(timer);
  }
}

function mapOsvSeverity(vuln) {
  const dbSeverity = String(vuln?.database_specific?.severity || '').toUpperCase();
  if (dbSeverity === 'CRITICAL') return 'critical';
  if (dbSeverity === 'HIGH') return 'high';
  if (dbSeverity === 'MODERATE' || dbSeverity === 'MEDIUM') return 'medium';
  if (dbSeverity === 'LOW') return 'low';

  const cvss = vuln?.severity?.[0]?.score;
  if (typeof cvss === 'number' || (typeof cvss === 'string' && /^\d/.test(cvss))) {
    const num = Number.parseFloat(cvss);
    if (num >= 9) return 'critical';
    if (num >= 7) return 'high';
    if (num >= 4) return 'medium';
    if (num > 0) return 'low';
  }
  return 'unknown';
}

function extractOsvFixedVersion(vuln) {
  for (const affected of vuln?.affected || []) {
    for (const range of affected?.ranges || []) {
      for (const evt of range?.events || []) {
        if (evt?.fixed) return String(evt.fixed);
      }
    }
  }
  return null;
}

async function resolveLatestVersionFromRegistry(dep, fetchImpl) {
  if (dep.ecosystem === 'npm') {
    const encoded = encodeURIComponent(dep.name);
    const res = await fetchJsonWithTimeout(fetchImpl, `https://registry.npmjs.org/${encoded}/latest`);
    if (res.ok && typeof res.data?.version === 'string') {
      return { ok: true, version: res.data.version };
    }
    return { ok: false, status: res.status, error: res.error };
  }

  if (dep.ecosystem === 'pypi') {
    const encoded = encodeURIComponent(dep.name);
    const res = await fetchJsonWithTimeout(fetchImpl, `https://pypi.org/pypi/${encoded}/json`);
    if (res.ok && typeof res.data?.info?.version === 'string') {
      return { ok: true, version: res.data.info.version };
    }
    return { ok: false, status: res.status, error: res.error };
  }

  return { ok: false, skipped: true };
}

async function checkRegistryVersions(dependencies, fetchImpl) {
  // Prioritize direct/dev/peer/optional packages for registry lookups
  const eligible = dependencies.filter(
    (d) =>
      (d.ecosystem === 'npm' || d.ecosystem === 'pypi') &&
      d.dependencyType !== 'transitive' &&
      (d.resolvedVersion || cleanVersionString(d.specVersion))
  );

  if (eligible.length === 0) {
    return {
      status: 'skipped',
      note: 'No supported direct npm/PyPI dependencies eligible for registry version lookup.',
    };
  }

  const batch = eligible.slice(0, MAX_REGISTRY_CHECKS);
  let verifiedCount = 0;
  let failedCount = 0;

  // Deduplicate identical ecosystem+name lookups
  const uniqueMap = new Map();
  for (const dep of batch) {
    const k = `${dep.ecosystem}::${dep.name}`;
    if (!uniqueMap.has(k)) uniqueMap.set(k, dep);
  }
  const uniqueEntries = Array.from(uniqueMap.entries());

  const lookupResults = new Map();
  await Promise.all(
    uniqueEntries.map(async ([k, dep]) => {
      const result = await resolveLatestVersionFromRegistry(dep, fetchImpl);
      lookupResults.set(k, result);
    })
  );

  for (const dep of batch) {
    const k = `${dep.ecosystem}::${dep.name}`;
    const res = lookupResults.get(k);
    if (res?.ok && res.version) {
      dep.latestVersion = res.version;
      dep.registryVerified = true;
      const currentVer = dep.resolvedVersion || cleanVersionString(dep.specVersion);
      const { isOutdated, updateType } = classifyVersionUpdate(currentVer, res.version);
      dep.isOutdated = isOutdated;
      dep.updateType = updateType;
      verifiedCount += 1;
    } else if (!res?.skipped) {
      failedCount += 1;
    }
  }

  if (verifiedCount === 0) {
    return {
      status: 'unavailable',
      note: 'Registry version checks could not be completed (network unavailable, rate-limited, or registry unreachable). Outdated counts exclude unverified packages.',
    };
  }

  if (failedCount > 0 || eligible.length > MAX_REGISTRY_CHECKS) {
    return {
      status: 'partial',
      note: `Verified latest versions for ${verifiedCount} of ${eligible.length} direct package(s) from public registries.`,
    };
  }

  return {
    status: 'verified',
    note: `Verified latest versions for ${verifiedCount} direct package(s) from public registries (npm/PyPI).`,
  };
}

async function checkVulnerabilitiesWithOsv(dependencies, fetchImpl) {
  const candidates = [];
  for (const dep of dependencies) {
    const osvEco = OSV_ECOSYSTEM_MAP[dep.ecosystem];
    const ver = dep.resolvedVersion || cleanVersionString(dep.specVersion);
    if (!osvEco || !ver) continue;
    candidates.push({ dep, query: { package: { name: dep.name, ecosystem: osvEco }, version: ver } });
    if (candidates.length >= MAX_OSV_QUERIES) break;
  }

  if (candidates.length === 0) {
    return {
      status: 'skipped',
      note: 'No packages with pinned or resolved versions were available for OSV.dev advisory lookup.',
    };
  }

  const batchRes = await fetchJsonWithTimeout(fetchImpl, 'https://api.osv.dev/v1/querybatch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ queries: candidates.map((c) => c.query) }),
  });

  if (!batchRes.ok || !Array.isArray(batchRes.data?.results)) {
    return {
      status: 'unavailable',
      note: 'Vulnerability verification via OSV.dev is currently unavailable. No vulnerabilities are reported or fabricated.',
    };
  }

  // Gather unique vuln IDs so we can hydrate severity/summary/fixedVersion from OSV.dev
  const vulnIds = new Set();
  batchRes.data.results.forEach((result) => {
    for (const v of result?.vulns || []) {
      if (v?.id) vulnIds.add(v.id);
    }
  });

  const detailMap = new Map();
  const detailIds = Array.from(vulnIds).slice(0, 30);
  await Promise.all(
    detailIds.map(async (id) => {
      const detailRes = await fetchJsonWithTimeout(
        fetchImpl,
        `https://api.osv.dev/v1/vulns/${encodeURIComponent(id)}`
      );
      if (detailRes.ok && detailRes.data) {
        detailMap.set(id, detailRes.data);
      }
    })
  );

  batchRes.data.results.forEach((result, idx) => {
    const target = candidates[idx]?.dep;
    if (!target || !Array.isArray(result?.vulns) || result.vulns.length === 0) return;
    target.vulnerabilities = result.vulns
      .filter((v) => v?.id)
      .map((v) => {
        const detail = detailMap.get(v.id);
        return {
          id: v.id,
          source: 'osv.dev',
          severity: detail ? mapOsvSeverity(detail) : 'unknown',
          summary: detail?.summary || detail?.details?.slice(0, 200) || `Advisory ${v.id}`,
          fixedVersion: detail ? extractOsvFixedVersion(detail) : null,
          url: `https://osv.dev/vulnerability/${encodeURIComponent(v.id)}`,
          verified: true,
        };
      });
  });

  const totalWithVersion = dependencies.filter(
    (d) => OSV_ECOSYSTEM_MAP[d.ecosystem] && (d.resolvedVersion || cleanVersionString(d.specVersion))
  ).length;

  if (candidates.length < totalWithVersion) {
    return {
      status: 'partial',
      note: `Checked ${candidates.length} of ${totalWithVersion} versioned package(s) against OSV.dev.`,
    };
  }

  return {
    status: 'verified',
    note: `Verified ${candidates.length} package(s) against OSV.dev vulnerability database.`,
  };
}

function buildDependencyStats(manifests, dependencies) {
  const ecosystems = new Set();
  let directCount = 0;
  let devCount = 0;
  let peerCount = 0;
  let optionalCount = 0;
  let transitiveCount = 0;
  let outdatedCount = 0;
  let vulnerabilityCount = 0;
  let vulnerablePackageCount = 0;

  for (const m of manifests) {
    if (m.ecosystem) ecosystems.add(m.ecosystem);
  }
  for (const d of dependencies) {
    if (d.ecosystem) ecosystems.add(d.ecosystem);
    if (d.dependencyType === 'direct') directCount += 1;
    else if (d.dependencyType === 'dev') devCount += 1;
    else if (d.dependencyType === 'peer') peerCount += 1;
    else if (d.dependencyType === 'optional') optionalCount += 1;
    else if (d.dependencyType === 'transitive') transitiveCount += 1;

    if (d.isOutdated === true) outdatedCount += 1;
    if (Array.isArray(d.vulnerabilities) && d.vulnerabilities.length > 0) {
      vulnerablePackageCount += 1;
      vulnerabilityCount += d.vulnerabilities.length;
    }
  }

  return {
    totalManifests: manifests.filter((m) => !m.isLockfile).length,
    totalLockfiles: manifests.filter((m) => m.isLockfile).length,
    totalDependencies: dependencies.length,
    directCount,
    devCount,
    peerCount,
    optionalCount,
    transitiveCount,
    outdatedCount,
    vulnerabilityCount,
    vulnerablePackageCount,
    ecosystems: Array.from(ecosystems).sort(),
  };
}

export async function getDependencyAnalysis({ workspaceId, repoId, branch }) {
  const repoDoc = await findWorkspaceRepositoryOrThrow(workspaceId, repoId);
  const targetBranch = branch?.trim() || repoDoc.selectedBranch || repoDoc.defaultBranch;

  const doc = await DependencyAnalysis.findOne({
    workspaceId: repoDoc.workspaceId,
    repositoryId: repoDoc._id,
    branch: targetBranch,
  }).lean();

  if (!doc) {
    return {
      hasAnalysis: false,
      branch: targetBranch,
      analysis: null,
    };
  }

  return {
    hasAnalysis: true,
    branch: targetBranch,
    analysis: doc,
  };
}

export async function runDependencyAnalysis(
  {
    workspaceId,
    repoId,
    userId,
    branch,
    checkRegistry = true,
    checkVulnerabilities = true,
  },
  {
    githubService = defaultGitHubService,
    fetchImpl = globalThis.fetch,
  } = {}
) {
  const repoDoc = await findWorkspaceRepositoryOrThrow(workspaceId, repoId);
  const targetBranch = branch?.trim() || repoDoc.selectedBranch || repoDoc.defaultBranch;

  let tokenOwnerId = userId;
  let token = userId ? await getUserGitHubAccessToken(userId, { required: false }) : null;
  if (!token && repoDoc.importedBy) {
    tokenOwnerId = repoDoc.importedBy.toString();
    token = await getUserGitHubAccessToken(tokenOwnerId, { required: false });
  }

  await DependencyAnalysis.findOneAndUpdate(
    { workspaceId: repoDoc.workspaceId, repositoryId: repoDoc._id, branch: targetBranch },
    {
      $set: {
        status: 'running',
        errorMessage: null,
        analyzedBy: userId || null,
      },
    },
    { upsert: true, new: true }
  );

  try {
    const treeResult = await githubService.getGitTree(
      token,
      repoDoc.owner,
      repoDoc.name,
      targetBranch
    );

    const manifestEntries = [];
    for (const entry of treeResult.tree || []) {
      if (entry.type !== 'blob' || !entry.path) continue;
      if (detectDependencyManifest(entry.path)) {
        manifestEntries.push(entry);
        if (manifestEntries.length >= MAX_MANIFEST_FILES) break;
      }
    }

    const parsedResults = [];
    for (const entry of manifestEntries) {
      try {
        const blob = await githubService.getBlobContent(
          token,
          repoDoc.owner,
          repoDoc.name,
          entry.sha,
          entry.path
        );
        if (blob.isBinary || typeof blob.content !== 'string') continue;
        const parsed = parseDependencyFile(entry.path.replace(/\\/g, '/'), blob.content);
        if (parsed) {
          parsedResults.push(parsed);
        }
      } catch (err) {
        if (err?.code === 'GITHUB_TOKEN_INVALID') {
          throw err;
        }
        logger.warn('Failed to fetch/parse dependency manifest', {
          repositoryId: repoDoc._id.toString(),
          filePath: entry.path,
          error: err.message,
        });
      }
    }

    const { manifests, dependencies, edges } = mergeManifestAndLockDependencies(parsedResults);

    let registryResult = {
      status: 'skipped',
      note: 'Registry outdated-version checks were skipped by request.',
    };
    if (checkRegistry && dependencies.length > 0 && typeof fetchImpl === 'function') {
      registryResult = await checkRegistryVersions(dependencies, fetchImpl);
    }

    let vulnResult = {
      status: 'skipped',
      note: 'Vulnerability verification was skipped by request.',
    };
    if (checkVulnerabilities && dependencies.length > 0 && typeof fetchImpl === 'function') {
      vulnResult = await checkVulnerabilitiesWithOsv(dependencies, fetchImpl);
    }

    const stats = buildDependencyStats(manifests, dependencies);

    const saved = await DependencyAnalysis.findOneAndUpdate(
      { workspaceId: repoDoc.workspaceId, repositoryId: repoDoc._id, branch: targetBranch },
      {
        $set: {
          analyzedBy: userId || null,
          treeSha: treeResult.sha || null,
          status: 'completed',
          errorMessage: null,
          manifests,
          dependencies,
          edges,
          stats,
          registryCheckStatus: registryResult.status,
          registryCheckNote: registryResult.note,
          vulnerabilityCheckStatus: vulnResult.status,
          vulnerabilityCheckNote: vulnResult.note,
          analyzedAt: new Date(),
        },
      },
      { upsert: true, new: true }
    ).lean();

    await publishWorkspaceEvent(workspaceId, 'repo:analysis:updated', {
      repositoryId: repoDoc._id.toString(),
      branch: targetBranch,
      type: 'dependencies',
      status: 'completed',
    });

    return saved;
  } catch (error) {
    if (error?.code === 'GITHUB_TOKEN_INVALID' && tokenOwnerId) {
      await markGitHubTokenStatus(tokenOwnerId, 'revoked');
    }

    await DependencyAnalysis.findOneAndUpdate(
      { workspaceId: repoDoc.workspaceId, repositoryId: repoDoc._id, branch: targetBranch },
      {
        $set: {
          status: 'failed',
          errorMessage: error.message,
        },
      },
      { upsert: true }
    );

    await publishWorkspaceEvent(workspaceId, 'repo:analysis:failed', {
      repositoryId: repoDoc._id.toString(),
      branch: targetBranch,
      type: 'dependencies',
      error: error.message,
    });

    throw error;
  }
}

export async function queueDependencyAnalysis(
  {
    workspaceId,
    repoId,
    userId,
    branch,
    checkRegistry = true,
    checkVulnerabilities = true,
  },
  { enqueueAnalysisJob = enqueueRepoAnalysisJob } = {}
) {
  const repoDoc = await findWorkspaceRepositoryOrThrow(workspaceId, repoId);
  const targetBranch = branch?.trim() || repoDoc.selectedBranch || repoDoc.defaultBranch;

  const jobMeta = await enqueueAnalysisJob({
    jobType: 'dependency-analysis',
    repositoryId: repoDoc._id,
    workspaceId: repoDoc.workspaceId,
    userId,
    branch: targetBranch,
    options: { checkRegistry, checkVulnerabilities },
  });

  const analysis = await DependencyAnalysis.findOneAndUpdate(
    { workspaceId: repoDoc.workspaceId, repositoryId: repoDoc._id, branch: targetBranch },
    {
      $set: {
        status: 'queued',
        errorMessage: null,
        analyzedBy: userId || null,
      },
    },
    { upsert: true, new: true }
  ).lean();

  return { job: jobMeta, analysis };
}
