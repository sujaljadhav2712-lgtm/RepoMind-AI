import { useEffect, useMemo, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import {
  AlertTriangle,
  ExternalLink,
  Package,
  RefreshCw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { StatusBadge } from '../../components/ui/StatusBadge.jsx';
import {
  fetchDependencyAnalysis,
  runDependencyScan,
} from './repoIntelligenceSlice.js';

const CHECK_STATUS_BADGE = {
  verified: { status: 'connected', label: 'verified' },
  partial: { status: 'degraded', label: 'partial' },
  skipped: { status: 'unconfigured', label: 'skipped' },
  unavailable: { status: 'error', label: 'unavailable' },
};

const VULN_BADGE_CLASSES = {
  critical: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
  high: 'bg-orange-500/20 text-orange-300 border-orange-500/40',
  medium: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
  low: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
  unknown: 'bg-slate-700/40 text-slate-300 border-slate-600/40',
};

export function RepoDependenciesPanel({ workspaceId, repoId, branch }) {
  const dispatch = useDispatch();
  const {
    dependencies: analysis,
    hasDependencyAnalysis,
    loadingDependencies,
    runningDependencies,
    error,
  } = useSelector((state) => state.repoIntelligence);

  const [checkRegistry, setCheckRegistry] = useState(true);
  const [checkVulnerabilities, setCheckVulnerabilities] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [ecosystemFilter, setEcosystemFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  useEffect(() => {
    dispatch(fetchDependencyAnalysis({ workspaceId, repoId, branch }));
  }, [dispatch, workspaceId, repoId, branch]);

  const handleAnalyze = () => {
    dispatch(
      runDependencyScan({
        workspaceId,
        repoId,
        branch,
        checkRegistry,
        checkVulnerabilities,
      })
    );
  };

  const filteredDeps = useMemo(() => {
    const list = analysis?.dependencies || [];
    return list.filter((d) => {
      if (searchTerm.trim() && !d.name.toLowerCase().includes(searchTerm.toLowerCase())) {
        return false;
      }
      if (typeFilter !== 'all' && d.dependencyType !== typeFilter) return false;
      if (ecosystemFilter !== 'all' && d.ecosystem !== ecosystemFilter) return false;
      if (statusFilter === 'outdated' && d.isOutdated !== true) return false;
      if (statusFilter === 'vulnerable' && (!d.vulnerabilities || d.vulnerabilities.length === 0)) {
        return false;
      }
      return true;
    });
  }, [analysis, searchTerm, typeFilter, ecosystemFilter, statusFilter]);

  const stats = analysis?.stats;
  const regBadge = CHECK_STATUS_BADGE[analysis?.registryCheckStatus] || CHECK_STATUS_BADGE.skipped;
  const vulnBadge =
    CHECK_STATUS_BADGE[analysis?.vulnerabilityCheckStatus] || CHECK_STATUS_BADGE.skipped;

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <Package className="h-4 w-4 text-indigo-400" />
              Dependency Analysis
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Parses package.json, package-lock.json, requirements.txt, pyproject.toml, go.mod,
              Cargo.toml, composer.json, and Gemfile. Versions &amp; CVEs are reported only when
              externally verified.
            </p>
          </div>
          <button
            type="button"
            disabled={runningDependencies}
            onClick={handleAnalyze}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${runningDependencies ? 'animate-spin' : ''}`} />
            {runningDependencies
              ? 'Analyzing...'
              : hasDependencyAnalysis
                ? 'Re-analyze Dependencies'
                : 'Analyze Dependencies'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={checkRegistry}
              onChange={(e) => setCheckRegistry(e.target.checked)}
              className="rounded border-slate-700 bg-slate-950 text-indigo-600"
            />
            Check latest versions (npm / PyPI)
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={checkVulnerabilities}
              onChange={(e) => setCheckVulnerabilities(e.target.checked)}
              className="rounded border-slate-700 bg-slate-950 text-indigo-600"
            />
            Verify advisories (OSV.dev)
          </label>
        </div>
      </section>

      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {loadingDependencies && !analysis ? (
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 text-sm text-slate-400">
          Loading dependency analysis...
        </div>
      ) : !hasDependencyAnalysis || !analysis ? (
        <div className="rounded-xl border border-dashed border-slate-800 bg-slate-900/30 p-8 text-center text-sm text-slate-400">
          No dependency scan has been run on branch <span className="font-mono">{branch}</span> yet.
          Click <span className="text-slate-200 font-medium">Analyze Dependencies</span> to scan
          manifests and lockfiles.
        </div>
      ) : (
        <>
          {/* Summary KPI Cards */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <StatCard label="Manifests / Locks" value={`${stats?.totalManifests ?? 0} / ${stats?.totalLockfiles ?? 0}`} />
            <StatCard label="Total Dependencies" value={stats?.totalDependencies ?? 0} />
            <StatCard label="Direct / Dev" value={`${stats?.directCount ?? 0} / ${stats?.devCount ?? 0}`} />
            <StatCard label="Transitive" value={stats?.transitiveCount ?? 0} />
            <StatCard
              label="Outdated / Vulns"
              value={`${stats?.outdatedCount ?? 0} / ${stats?.vulnerabilityCount ?? 0}`}
              highlight={(stats?.vulnerabilityCount ?? 0) > 0 ? 'danger' : undefined}
            />
          </div>

          {/* Honest Verification Banners */}
          <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-3.5 text-xs space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-200">Registry Version Verification</span>
                <StatusBadge status={regBadge.status} label={regBadge.label} />
              </div>
              <p className="text-slate-400">{analysis.registryCheckNote}</p>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-3.5 text-xs space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-200 flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-indigo-400" />
                  Vulnerability Verification (OSV.dev)
                </span>
                <StatusBadge status={vulnBadge.status} label={vulnBadge.label} />
              </div>
              <p className="text-slate-400">{analysis.vulnerabilityCheckNote}</p>
            </div>
          </div>

          {/* Parsed Manifests */}
          {analysis.manifests?.length > 0 && (
            <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Detected Manifests &amp; Lockfiles
              </h3>
              <div className="flex flex-wrap gap-2">
                {analysis.manifests.map((m) => (
                  <div
                    key={m.filePath}
                    className="rounded-lg border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs font-mono text-slate-200"
                  >
                    <span className="text-indigo-300">{m.filePath}</span>
                    <span className="text-slate-500">
                      {' '}
                      ({m.format} • {m.dependencyCount})
                    </span>
                    {m.parseError && (
                      <span className="ml-2 text-rose-400">Parse error: {m.parseError}</span>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Filters */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="h-3.5 w-3.5 text-slate-500 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Filter packages by name..."
                className="w-full rounded-lg border border-slate-700 bg-slate-950 pl-8 pr-3 py-1.5 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <select
              aria-label="Filter dependency type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200"
            >
              <option value="all">All Types</option>
              <option value="direct">Direct</option>
              <option value="dev">Dev</option>
              <option value="peer">Peer</option>
              <option value="optional">Optional</option>
              <option value="transitive">Transitive</option>
            </select>
            <select
              aria-label="Filter ecosystem"
              value={ecosystemFilter}
              onChange={(e) => setEcosystemFilter(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200"
            >
              <option value="all">All Ecosystems</option>
              {(stats?.ecosystems || []).map((eco) => (
                <option key={eco} value={eco}>
                  {eco}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200"
            >
              <option value="all">All Status</option>
              <option value="outdated">Outdated Only</option>
              <option value="vulnerable">With Verified Advisories</option>
            </select>
          </div>

          {/* Dependencies Table */}
          <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900/60">
            <table className="min-w-full divide-y divide-slate-800 text-xs">
              <thead className="bg-slate-950/60 text-slate-400">
                <tr>
                  <th className="px-4 py-2.5 text-left font-medium">Package</th>
                  <th className="px-4 py-2.5 text-left font-medium">Type</th>
                  <th className="px-4 py-2.5 text-left font-medium">Current</th>
                  <th className="px-4 py-2.5 text-left font-medium">Latest</th>
                  <th className="px-4 py-2.5 text-left font-medium">Advisories</th>
                  <th className="px-4 py-2.5 text-left font-medium">Manifest / Parents</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {filteredDeps.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-6 text-center text-slate-400">
                      No dependencies match the current filters.
                    </td>
                  </tr>
                ) : (
                  filteredDeps.slice(0, 150).map((dep, idx) => (
                    <tr key={`${dep.ecosystem}-${dep.manifestPath}-${dep.name}-${idx}`} className="hover:bg-slate-800/30">
                      <td className="px-4 py-2.5">
                        <div className="font-mono text-slate-100">{dep.name}</div>
                        <div className="text-[11px] text-slate-500">{dep.ecosystem}</div>
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="rounded bg-slate-800 px-2 py-0.5 capitalize text-slate-300">
                          {dep.dependencyType}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-300">
                        {dep.resolvedVersion || dep.specVersion || '—'}
                      </td>
                      <td className="px-4 py-2.5 font-mono">
                        {dep.registryVerified && dep.latestVersion ? (
                          <span className={dep.isOutdated ? 'text-amber-300' : 'text-emerald-300'}>
                            {dep.latestVersion}
                            {dep.isOutdated && dep.updateType ? ` (${dep.updateType})` : ''}
                          </span>
                        ) : (
                          <span className="text-slate-500">unverified</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        {dep.vulnerabilities?.length > 0 ? (
                          <div className="flex flex-col gap-1">
                            {dep.vulnerabilities.map((v) => (
                              <a
                                key={v.id}
                                href={v.url || '#'}
                                target="_blank"
                                rel="noreferrer"
                                className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 w-fit ${
                                  VULN_BADGE_CLASSES[v.severity] || VULN_BADGE_CLASSES.unknown
                                }`}
                                title={v.summary}
                              >
                                <AlertTriangle className="h-3 w-3 shrink-0" />
                                <span className="font-mono">{v.id}</span>
                                <span className="capitalize">({v.severity})</span>
                                <ExternalLink className="h-2.5 w-2.5" />
                              </a>
                            ))}
                          </div>
                        ) : analysis.vulnerabilityCheckStatus === 'verified' ||
                          analysis.vulnerabilityCheckStatus === 'partial' ? (
                          <span className="text-slate-500">None found</span>
                        ) : (
                          <span className="text-slate-500">Not verified</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-slate-400">
                        <div className="font-mono text-[11px] truncate max-w-[220px]">
                          {dep.manifestPath}
                        </div>
                        {dep.parentPackages?.length > 0 && (
                          <div className="text-[11px] text-slate-500 truncate max-w-[220px]">
                            via: {dep.parentPackages.slice(0, 3).join(', ')}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            {filteredDeps.length > 150 && (
              <p className="border-t border-slate-800 px-4 py-2 text-[11px] text-slate-500">
                Showing first 150 of {filteredDeps.length} matching dependencies.
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function StatCard({ label, value, highlight }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
      <p className="text-xs text-slate-400">{label}</p>
      <p
        className={`mt-1 text-xl font-bold ${
          highlight === 'danger' ? 'text-rose-300' : 'text-white'
        }`}
      >
        {value}
      </p>
    </div>
  );
}
