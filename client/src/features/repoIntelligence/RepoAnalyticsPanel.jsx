import { useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Activity, BarChart3, FolderTree, RefreshCw, Users } from 'lucide-react';
import { StatusBadge } from '../../components/ui/StatusBadge.jsx';
import { fetchRepoAnalytics } from './repoIntelligenceSlice.js';

function formatBytes(bytes = 0) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const HEALTH_BADGE = {
  healthy: { status: 'connected', label: 'healthy' },
  needs_attention: { status: 'degraded', label: 'needs attention' },
  at_risk: { status: 'error', label: 'at risk' },
  insufficient_data: { status: 'unconfigured', label: 'insufficient data' },
};

const FACTOR_BADGE = {
  good: 'connected',
  warning: 'degraded',
  critical: 'error',
  unavailable: 'unconfigured',
};

export function RepoAnalyticsPanel({ workspaceId, repoId, branch }) {
  const dispatch = useDispatch();
  const { analytics, analyticsCached, loadingAnalytics, error } = useSelector(
    (state) => state.repoIntelligence
  );

  useEffect(() => {
    dispatch(fetchRepoAnalytics({ workspaceId, repoId, branch, refresh: false }));
  }, [dispatch, workspaceId, repoId, branch]);

  const handleRefresh = () => {
    dispatch(fetchRepoAnalytics({ workspaceId, repoId, branch, refresh: true }));
  };

  const summary = analytics?.summary;
  const indexingStats = analytics?.indexingStats;
  const commitActivity = analytics?.commitActivity;
  const health = analytics?.health;
  const healthMeta = HEALTH_BADGE[health?.status] || HEALTH_BADGE.insufficient_data;
  const maxWeeklyCount = Math.max(
    1,
    ...(commitActivity?.weekly || []).map((w) => w.count || 0)
  );

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-indigo-400" />
            Repository Analytics
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Codebase metrics from indexed AST files, indexing jobs, and live GitHub commit history.
            Unavailable signals are explicitly marked instead of estimated.
            {analyticsCached && analytics?.computedAt ? ' • Showing cached snapshot' : ''}
          </p>
        </div>
        <button
          type="button"
          disabled={loadingAnalytics}
          onClick={handleRefresh}
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${loadingAnalytics ? 'animate-spin' : ''}`} />
          {loadingAnalytics ? 'Refreshing...' : 'Refresh Analytics'}
        </button>
      </section>

      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {loadingAnalytics && !analytics ? (
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 text-sm text-slate-400">
          Computing repository analytics...
        </div>
      ) : !analytics ? (
        <div className="rounded-xl border border-dashed border-slate-800 bg-slate-900/30 p-8 text-center text-sm text-slate-400">
          No analytics snapshot available yet.
        </div>
      ) : (
        <>
          {/* KPI Cards */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Kpi label="Indexed Files" value={summary?.indexedFiles ?? 0} />
            <Kpi label="Lines of Code" value={(summary?.totalLines ?? 0).toLocaleString()} />
            <Kpi label="Code Size" value={formatBytes(summary?.totalCodeBytes ?? 0)} />
            <Kpi label="Directories / Depth" value={`${summary?.totalDirectories ?? 0} / ${summary?.maxDirectoryDepth ?? 0}`} />
            <Kpi label="AST Chunks" value={summary?.totalChunks ?? 0} />
          </div>

          {/* Health Summary */}
          <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                  <Activity className="h-4 w-4 text-emerald-400" />
                  Repository Health Summary
                </h3>
                <p className="mt-1 text-xs text-slate-400">{health?.summary}</p>
              </div>
              <div className="flex items-center gap-3">
                {health?.score !== null && health?.score !== undefined && (
                  <span className="text-2xl font-bold text-white font-mono">
                    {health.score}/100
                  </span>
                )}
                <StatusBadge status={healthMeta.status} label={healthMeta.label} />
              </div>
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              {(health?.factors || []).map((f) => (
                <div
                  key={f.key}
                  className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 flex items-start justify-between gap-3 text-xs"
                >
                  <div>
                    <p className="font-medium text-slate-200">{f.label}</p>
                    <p className="mt-0.5 text-slate-400">{f.detail}</p>
                  </div>
                  <StatusBadge status={FACTOR_BADGE[f.status] || 'unconfigured'} label={f.status} />
                </div>
              ))}
            </div>

            {health?.unavailableSignals?.length > 0 && (
              <p className="text-[11px] text-slate-500">
                Not available / excluded from score: {health.unavailableSignals.join(', ')}.
              </p>
            )}
          </section>

          <div className="grid gap-6 lg:grid-cols-2">
            {/* Language Distribution */}
            <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-3">
              <h3 className="text-sm font-semibold text-white">Language Distribution</h3>
              {analytics.languageDistribution?.length === 0 ? (
                <p className="text-xs text-slate-400">
                  Index this branch to populate language distribution.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {analytics.languageDistribution.map((lang) => (
                    <div key={lang.language} className="space-y-1 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-slate-200">{lang.language}</span>
                        <span className="text-slate-400">
                          {lang.fileCount} file(s) • {lang.lineCount.toLocaleString()} LOC •{' '}
                          {lang.percentage}%
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-indigo-500 rounded-full"
                          style={{ width: `${Math.max(2, lang.percentage)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Directory Breakdown */}
            <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-3">
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <FolderTree className="h-4 w-4 text-indigo-400" />
                Top Directories
              </h3>
              {analytics.directoryBreakdown?.length === 0 ? (
                <p className="text-xs text-slate-400">No indexed directories yet.</p>
              ) : (
                <div className="max-h-64 overflow-y-auto divide-y divide-slate-800 text-xs">
                  {analytics.directoryBreakdown.map((dir) => (
                    <div key={dir.directory} className="py-2 flex items-center justify-between gap-2">
                      <span className="font-mono text-slate-200 truncate">{dir.directory}</span>
                      <span className="text-slate-400 shrink-0">
                        {dir.fileCount} file(s) • {dir.lineCount.toLocaleString()} LOC •{' '}
                        {formatBytes(dir.sizeBytes)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            {/* Commit Activity */}
            <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-white">Weekly Commit Activity</h3>
                <span className="text-xs text-slate-400">
                  {commitActivity?.available ? `${commitActivity.sampledCommits} sampled` : 'unavailable'}
                </span>
              </div>
              <p className="text-xs text-slate-400">{commitActivity?.note}</p>
              {commitActivity?.weekly?.length > 0 && (
                <div className="flex items-end gap-1.5 h-32 pt-3">
                  {commitActivity.weekly.map((w) => (
                    <div key={w.weekStart} className="flex-1 flex flex-col items-center gap-1">
                      <span className="text-[10px] font-mono text-slate-400">{w.count}</span>
                      <div
                        className="w-full rounded-t bg-indigo-500/80"
                        style={{ height: `${Math.max(8, Math.round((w.count / maxWeeklyCount) * 80))}px` }}
                        title={`${w.weekStart}: ${w.count} commit(s)`}
                      />
                      <span className="text-[9px] font-mono text-slate-500 -rotate-45 origin-top-left whitespace-nowrap">
                        {w.weekStart.slice(5)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Contributors & Indexing Jobs */}
            <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                  <Users className="h-4 w-4 text-indigo-400" />
                  Contributors (Sampled Commits)
                </h3>
                {analytics.contributors?.length > 0 ? (
                  <div className="mt-2 space-y-2 text-xs">
                    {analytics.contributors.slice(0, 8).map((c) => (
                      <div key={`${c.login || c.name}`} className="flex items-center justify-between gap-2">
                        <span className="text-slate-200 truncate">
                          {c.name}
                          {c.login ? <span className="text-slate-500"> (@{c.login})</span> : null}
                        </span>
                        <span className="font-mono text-slate-400 shrink-0">
                          {c.commits} ({c.percentage}%)
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-slate-400">
                    {commitActivity?.available
                      ? 'No commits recorded on this branch.'
                      : 'Contributor stats unavailable without GitHub commit access.'}
                  </p>
                )}
              </div>

              <div className="border-t border-slate-800 pt-3 text-xs flex flex-wrap gap-4 text-slate-400">
                <span>Indexing Jobs: <strong className="text-slate-200">{indexingStats?.totalJobs ?? 0}</strong></span>
                <span>Completed: <strong className="text-emerald-300">{indexingStats?.completedJobs ?? 0}</strong></span>
                <span>Failed: <strong className="text-rose-300">{indexingStats?.failedJobs ?? 0}</strong></span>
                <span>Cancelled: <strong className="text-slate-300">{indexingStats?.cancelledJobs ?? 0}</strong></span>
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}

function Kpi({ label, value }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
      <p className="text-xs text-slate-400">{label}</p>
      <p className="mt-1 text-xl font-bold text-white">{value}</p>
    </div>
  );
}
