import { useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link } from 'react-router-dom';
import { Activity, ArrowRight, Database, Server, ShieldCheck } from 'lucide-react';
import { StatusBadge } from '../components/ui/StatusBadge.jsx';
import { fetchSystemHealth } from '../features/system/systemSlice.js';

const ARCHITECTURE_CARDS = [
  {
    title: 'API & Real-Time Layer',
    description:
      'Node.js ESM + Express API with Socket.IO, Zod validation, and structured Winston logging.',
    icon: Server,
  },
  {
    title: 'MongoDB Atlas + Vector Search',
    description:
      'Operational store and $vectorSearch index configured for workspace-isolated semantic retrieval.',
    icon: Database,
  },
  {
    title: 'Security & Isolation',
    description:
      'HttpOnly cookie auth, Double-Submit CSRF, AES-256-GCM GitHub token encryption, and workspace RBAC.',
    icon: ShieldCheck,
  },
];

export function OverviewPage() {
  const dispatch = useDispatch();
  const { health, status, error } = useSelector((state) => state.system);
  const { user } = useSelector((state) => state.auth);

  useEffect(() => {
    if (status === 'idle') {
      dispatch(fetchSystemHealth());
    }
  }, [dispatch, status]);

  return (
    <div className="space-y-8">
      <section className="rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-900 to-indigo-950/30 p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-2 max-w-2xl">
            <span className="inline-flex items-center rounded-md bg-indigo-500/10 px-2.5 py-1 text-xs font-medium text-indigo-300 border border-indigo-500/20">
              Batch 1 — Auth, Workspaces &amp; GitHub Integration
            </span>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
              RepoMind AI Code Intelligence Platform
            </h1>
            <p className="text-sm sm:text-base text-slate-300">
              Connect GitHub repositories, manage role-based workspaces, inspect branches and
              commits, and browse source trees safely.
            </p>
            <div className="pt-2 flex flex-wrap gap-3">
              {user ? (
                <Link
                  to="/workspaces"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500"
                >
                  Open Workspaces <ArrowRight className="h-4 w-4" />
                </Link>
              ) : (
                <>
                  <Link
                    to="/login"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500"
                  >
                    Sign In <ArrowRight className="h-4 w-4" />
                  </Link>
                  <Link
                    to="/register"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-sm font-medium text-slate-200 hover:bg-slate-800"
                  >
                    Create Account
                  </Link>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-col items-start sm:items-end gap-2">
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <Activity className="h-4 w-4 text-slate-400" />
              <span>API Readiness:</span>
              {status === 'loading' ? (
                <StatusBadge status="loading" label="Checking..." />
              ) : health ? (
                <StatusBadge status={health.status} label={health.status.toUpperCase()} />
              ) : (
                <StatusBadge status="disconnected" label="Unreachable" />
              )}
            </div>
            <Link
              to="/status"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-sm font-medium text-slate-200 hover:bg-slate-800 transition-colors"
            >
              Inspect System Health
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>

        {error && (
          <div className="mt-4 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
            Could not reach backend API: {error}
          </div>
        )}
      </section>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {ARCHITECTURE_CARDS.map(({ title, description, icon: Icon }) => (
          <article
            key={title}
            className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 flex flex-col gap-3"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-800 text-indigo-400">
              <Icon className="h-5 w-5" />
            </div>
            <h2 className="text-base font-semibold text-slate-100">{title}</h2>
            <p className="text-sm text-slate-400 leading-relaxed">{description}</p>
          </article>
        ))}
      </section>
    </div>
  );
}
