import { useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { RefreshCw } from 'lucide-react';
import { fetchSystemHealth } from '../features/system/systemSlice.js';
import { StatusBadge } from '../components/ui/StatusBadge.jsx';

export function SystemStatusPage() {
  const dispatch = useDispatch();
  const { health, status, error, lastCheckedAt } = useSelector((state) => state.system);

  useEffect(() => {
    dispatch(fetchSystemHealth());
  }, [dispatch]);

  const dependencies = health?.dependencies
    ? [
        { name: 'MongoDB Atlas', ...health.dependencies.mongodb },
        { name: 'Redis (BullMQ / Cache)', ...health.dependencies.redis },
      ]
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">System Readiness</h1>
          <p className="mt-1 text-sm text-slate-400">
            Live probe of `/api/v1/health` reporting MongoDB Atlas and Redis connectivity.
          </p>
        </div>
        <button
          type="button"
          onClick={() => dispatch(fetchSystemHealth())}
          disabled={status === 'loading'}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-sm font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${status === 'loading' ? 'animate-spin' : ''}`} />
          Refresh Status
        </button>
      </div>

      {status === 'loading' && !health && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 text-sm text-slate-300">
          Checking backend readiness...
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-5 text-sm text-rose-200">
          <p className="font-semibold">Backend API Unreachable</p>
          <p className="mt-1">{error}</p>
        </div>
      )}

      {health && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 grid gap-4 sm:grid-cols-4">
            <div>
              <p className="text-xs text-slate-400">Overall Status</p>
              <div className="mt-1.5">
                <StatusBadge status={health.status} label={health.status.toUpperCase()} />
              </div>
            </div>
            <div>
              <p className="text-xs text-slate-400">Environment</p>
              <p className="mt-1.5 font-mono text-sm text-slate-200">{health.environment}</p>
            </div>
            <div>
              <p className="text-xs text-slate-400">Configured AI Provider</p>
              <p className="mt-1.5 font-mono text-sm text-slate-200">{health.aiProvider}</p>
            </div>
            <div>
              <p className="text-xs text-slate-400">API Uptime</p>
              <p className="mt-1.5 font-mono text-sm text-slate-200">{health.uptimeSeconds}s</p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            {dependencies.map((dep) => (
              <div
                key={dep.name}
                className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold text-slate-100">{dep.name}</h2>
                  <StatusBadge status={dep.status} />
                </div>
                <div className="text-xs text-slate-400 space-y-1">
                  <p>
                    Configured:{' '}
                    <span className="font-mono text-slate-200">
                      {dep.configured ? 'yes' : 'no'}
                    </span>
                  </p>
                  {dep.latencyMs !== null && dep.latencyMs !== undefined && (
                    <p>
                      Ping Latency:{' '}
                      <span className="font-mono text-slate-200">{dep.latencyMs}ms</span>
                    </p>
                  )}
                  {dep.database && (
                    <p>
                      Database: <span className="font-mono text-slate-200">{dep.database}</span>
                    </p>
                  )}
                  {dep.detail && <p className="text-amber-300/90">{dep.detail}</p>}
                </div>
              </div>
            ))}
          </div>

          {lastCheckedAt && (
            <p className="text-xs text-slate-500">
              Last checked: <span className="font-mono">{lastCheckedAt}</span>
            </p>
          )}
        </div>
      )}
    </div>
  );
}
