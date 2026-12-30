import { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useSearchParams } from 'react-router-dom';
import { ExternalLink, GitBranch, RefreshCw, Unlink } from 'lucide-react';
import { StatusBadge } from '../components/ui/StatusBadge.jsx';
import { disconnectGitHub, fetchCurrentUser } from '../features/auth/authSlice.js';
import { fetchGitHubRepositories } from '../features/repositories/repositorySlice.js';
import { apiClient, extractApiError } from '../services/apiClient.js';

export function GitHubSettingsPage() {
  const dispatch = useDispatch();
  const [searchParams] = useSearchParams();
  const { user } = useSelector((state) => state.auth);
  const { githubRepos } = useSelector((state) => state.repositories);

  const [actionError, setActionError] = useState(null);
  const [loadingRepos, setLoadingRepos] = useState(false);
  const [connecting, setConnecting] = useState(false);

  const oauthStatus = searchParams.get('status');
  const oauthReason = searchParams.get('reason');
  const gh = user?.github;

  useEffect(() => {
    if (oauthStatus === 'connected') {
      dispatch(fetchCurrentUser());
    }
  }, [dispatch, oauthStatus]);

  useEffect(() => {
    if (gh?.connected && gh?.tokenStatus === 'active') {
      setLoadingRepos(true);
      dispatch(fetchGitHubRepositories({ page: 1, limit: 20 }))
        .unwrap()
        .catch((err) => setActionError(err))
        .finally(() => setLoadingRepos(false));
    }
  }, [dispatch, gh?.connected, gh?.tokenStatus]);

  const handleConnect = async () => {
    setConnecting(true);
    setActionError(null);
    try {
      const res = await apiClient.get('/github/oauth/start', {
        params: { redirectTo: '/settings/github' },
      });
      window.location.assign(res.data.data.authorizeUrl);
    } catch (err) {
      setActionError(extractApiError(err));
      setConnecting(false);
    }
  };

  const handleDisconnect = async () => {
    setActionError(null);
    const res = await dispatch(disconnectGitHub());
    if (!disconnectGitHub.fulfilled.match(res)) {
      setActionError(res.payload || 'Failed to disconnect GitHub.');
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold text-white">GitHub Connection</h1>
        <p className="mt-1 text-sm text-slate-400">
          Link your GitHub account via OAuth to browse private repositories and sync codebases.
          Tokens are encrypted server-side and never exposed to the browser.
        </p>
      </div>

      {oauthStatus === 'connected' && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
          GitHub account connected successfully.
        </div>
      )}

      {(oauthStatus === 'error' || actionError) && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {actionError || oauthReason || 'GitHub authorization failed.'}
        </div>
      )}

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            {gh?.avatarUrl ? (
              <img
                src={gh.avatarUrl}
                alt={gh.username}
                className="h-12 w-12 rounded-full border border-slate-700"
              />
            ) : (
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-800 text-slate-400">
                <GitBranch className="h-5 w-5" />
              </div>
            )}
            <div>
              <div className="flex items-center gap-2.5">
                <h2 className="text-base font-semibold text-white">
                  {gh?.connected ? `@${gh.username}` : 'No GitHub Account Connected'}
                </h2>
                <StatusBadge
                  status={
                    gh?.connected
                      ? gh.tokenStatus === 'active'
                        ? 'connected'
                        : 'error'
                      : 'unconfigured'
                  }
                  label={gh?.connected ? gh.tokenStatus : 'disconnected'}
                />
              </div>
              <p className="mt-1 text-xs text-slate-400">
                {gh?.connected
                  ? `Connected ${gh.connectedAt ? new Date(gh.connectedAt).toLocaleDateString() : ''}`
                  : 'Connect GitHub to list your public & private repositories.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {gh?.connected && gh?.profileUrl && (
              <a
                href={gh.profileUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
              >
                Profile <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
            {gh?.connected ? (
              <>
                <button
                  type="button"
                  onClick={handleConnect}
                  disabled={connecting}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-600/20 px-3.5 py-2 text-xs font-medium text-indigo-200 hover:bg-indigo-600/30"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Reconnect
                </button>
                <button
                  type="button"
                  onClick={handleDisconnect}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2 text-xs font-medium text-rose-200 hover:bg-rose-500/20"
                >
                  <Unlink className="h-3.5 w-3.5" />
                  Disconnect
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={handleConnect}
                disabled={connecting}
                className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
              >
                <GitBranch className="h-4 w-4" />
                {connecting ? 'Redirecting...' : 'Connect GitHub'}
              </button>
            )}
          </div>
        </div>
      </section>

      {gh?.connected && (
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
          <h2 className="text-base font-semibold text-white">Accessible GitHub Repositories</h2>
          {loadingRepos ? (
            <p className="mt-3 text-sm text-slate-400">Loading repositories from GitHub...</p>
          ) : githubRepos.length === 0 ? (
            <p className="mt-3 text-sm text-slate-400">No accessible repositories found.</p>
          ) : (
            <ul className="mt-4 divide-y divide-slate-800">
              {githubRepos.map((repo) => (
                <li key={repo.githubRepoId} className="py-3 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-100 truncate">{repo.fullName}</p>
                    <p className="text-xs text-slate-400 truncate">
                      {repo.description || 'No description'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 text-xs">
                    <span className="rounded bg-slate-800 px-2 py-0.5 text-slate-300">
                      {repo.language}
                    </span>
                    <span
                      className={`rounded px-2 py-0.5 ${
                        repo.isPrivate
                          ? 'bg-amber-500/15 text-amber-300'
                          : 'bg-emerald-500/15 text-emerald-300'
                      }`}
                    >
                      {repo.isPrivate ? 'Private' : 'Public'}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
