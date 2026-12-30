import { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link, useParams } from 'react-router-dom';
import {
  FolderGit2,
  GitBranch,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Trash2,
} from 'lucide-react';
import { StatusBadge } from '../components/ui/StatusBadge.jsx';
import {
  fetchGitHubRepositories,
  fetchWorkspaceRepositories,
  importWorkspaceRepository,
  removeWorkspaceRepository,
  triggerRepositorySync,
} from '../features/repositories/repositorySlice.js';
import { fetchWorkspaceById } from '../features/workspaces/workspaceSlice.js';

export function WorkspaceDashboardPage() {
  const { workspaceId } = useParams();
  const dispatch = useDispatch();

  const { user } = useSelector((state) => state.auth);
  const { currentWorkspace } = useSelector((state) => state.workspaces);
  const { workspaceRepos, githubRepos, status, error } = useSelector(
    (state) => state.repositories
  );

  const [search, setSearch] = useState('');
  const [ownerInput, setOwnerInput] = useState('');
  const [repoInput, setRepoInput] = useState('');
  const [ghFilter, setGhFilter] = useState('');
  const [actionError, setActionError] = useState(null);
  const [importingKey, setImportingKey] = useState(null);

  useEffect(() => {
    dispatch(fetchWorkspaceById(workspaceId));
    dispatch(fetchWorkspaceRepositories({ workspaceId }));
    if (user?.github?.connected && user?.github?.tokenStatus === 'active') {
      dispatch(fetchGitHubRepositories({ page: 1, limit: 30 }));
    }
  }, [dispatch, workspaceId, user?.github?.connected, user?.github?.tokenStatus]);

  const handleSearch = (e) => {
    e.preventDefault();
    dispatch(fetchWorkspaceRepositories({ workspaceId, search }));
  };

  const handleDirectImport = async (e) => {
    e.preventDefault();
    setActionError(null);
    setImportingKey('direct');
    const res = await dispatch(
      importWorkspaceRepository({
        workspaceId,
        owner: ownerInput.trim(),
        repo: repoInput.trim(),
      })
    );
    if (importWorkspaceRepository.fulfilled.match(res)) {
      setOwnerInput('');
      setRepoInput('');
    } else {
      setActionError(res.payload || 'Failed to import repository.');
    }
    setImportingKey(null);
  };

  const handleQuickImport = async (ghRepo) => {
    setActionError(null);
    setImportingKey(ghRepo.fullName);
    const res = await dispatch(
      importWorkspaceRepository({
        workspaceId,
        owner: ghRepo.owner,
        repo: ghRepo.name,
        branch: ghRepo.defaultBranch,
      })
    );
    if (!importWorkspaceRepository.fulfilled.match(res)) {
      setActionError(res.payload || 'Failed to import repository.');
    }
    setImportingKey(null);
  };

  const handleRemove = async (repoId) => {
    setActionError(null);
    const res = await dispatch(removeWorkspaceRepository({ workspaceId, repoId }));
    if (!removeWorkspaceRepository.fulfilled.match(res)) {
      setActionError(res.payload || 'Failed to remove repository.');
    }
  };

  const handleSync = async (repoId) => {
    setActionError(null);
    const res = await dispatch(triggerRepositorySync({ workspaceId, repoId }));
    if (!triggerRepositorySync.fulfilled.match(res)) {
      setActionError(res.payload || 'Failed to queue sync job.');
    }
  };

  const importedFullNames = new Set(workspaceRepos.map((r) => r.fullName));
  const filteredGhRepos = githubRepos.filter((r) =>
    ghFilter.trim() ? r.fullName.toLowerCase().includes(ghFilter.toLowerCase()) : true
  );
  const canDelete = currentWorkspace?.role === 'owner' || currentWorkspace?.role === 'admin';

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold text-white">
              {currentWorkspace?.name || 'Workspace'}
            </h1>
            {currentWorkspace?.role && (
              <span className="rounded-full border border-indigo-500/30 bg-indigo-500/15 px-2.5 py-0.5 text-xs capitalize text-indigo-300">
                {currentWorkspace.role}
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-slate-400">
            {currentWorkspace?.description || 'Import and explore GitHub repositories.'}
          </p>
        </div>

        <Link
          to={`/workspaces/${workspaceId}/settings`}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-sm font-medium text-slate-200 hover:bg-slate-800"
        >
          <Settings className="h-4 w-4" />
          Workspace Settings
        </Link>
      </div>

      {(actionError || error) && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {actionError || error}
        </div>
      )}

      {/* Import Repository Section */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <Plus className="h-4 w-4 text-indigo-400" />
            Import by Owner &amp; Repository
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Import any public repository, or private repositories authorized by your GitHub link.
          </p>
          <form onSubmit={handleDirectImport} className="mt-4 grid gap-3 sm:grid-cols-3">
            <input
              type="text"
              required
              value={ownerInput}
              onChange={(e) => setOwnerInput(e.target.value)}
              placeholder="Owner (e.g. expressjs)"
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
            />
            <input
              type="text"
              required
              value={repoInput}
              onChange={(e) => setRepoInput(e.target.value)}
              placeholder="Repo (e.g. express)"
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={importingKey === 'direct'}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              {importingKey === 'direct' ? 'Importing...' : 'Import Repo'}
            </button>
          </form>
        </section>

        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <GitBranch className="h-4 w-4 text-indigo-400" />
              Quick Import from Connected GitHub
            </h2>
            {!user?.github?.connected && (
              <Link to="/settings/github" className="text-xs text-indigo-400 hover:underline">
                Connect GitHub →
              </Link>
            )}
          </div>

          {!user?.github?.connected ? (
            <p className="mt-3 text-xs text-slate-400">
              Connect your GitHub account in settings to browse and import your repositories with one
              click.
            </p>
          ) : (
            <div className="mt-3 space-y-3">
              <input
                type="text"
                value={ghFilter}
                onChange={(e) => setGhFilter(e.target.value)}
                placeholder="Filter GitHub repositories..."
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
              <div className="max-h-40 overflow-y-auto divide-y divide-slate-800">
                {filteredGhRepos.map((ghRepo) => {
                  const alreadyImported = importedFullNames.has(ghRepo.fullName);
                  return (
                    <div
                      key={ghRepo.githubRepoId}
                      className="py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="text-slate-200 truncate">{ghRepo.fullName}</span>
                      <button
                        type="button"
                        disabled={alreadyImported || importingKey === ghRepo.fullName}
                        onClick={() => handleQuickImport(ghRepo)}
                        className="rounded border border-slate-700 px-2.5 py-1 text-slate-200 hover:bg-slate-800 disabled:opacity-50"
                      >
                        {alreadyImported
                          ? 'Imported'
                          : importingKey === ghRepo.fullName
                            ? 'Importing...'
                            : 'Import'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Imported Repositories List */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-white">Imported Repositories</h2>
          <form onSubmit={handleSearch} className="flex items-center gap-2">
            <div className="relative">
              <Search className="h-4 w-4 text-slate-500 absolute left-3 top-2.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search workspace repos..."
                className="rounded-lg border border-slate-700 bg-slate-950 pl-9 pr-3 py-1.5 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-800"
            >
              Filter
            </button>
          </form>
        </div>

        {status === 'loading' && workspaceRepos.length === 0 ? (
          <p className="text-sm text-slate-400">Loading workspace repositories...</p>
        ) : workspaceRepos.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-800 bg-slate-900/30 p-8 text-center">
            <FolderGit2 className="mx-auto h-8 w-8 text-slate-500" />
            <p className="mt-2 text-sm text-slate-300">No repositories imported yet.</p>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {workspaceRepos.map((repo) => (
              <article
                key={repo._id}
                className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <Link
                      to={`/workspaces/${workspaceId}/repositories/${repo._id}`}
                      className="text-base font-semibold text-white hover:text-indigo-300 truncate"
                    >
                      {repo.fullName}
                    </Link>
                    <StatusBadge
                      status={
                        repo.syncStatus === 'completed'
                          ? 'connected'
                          : repo.syncStatus === 'failed'
                            ? 'error'
                            : 'loading'
                      }
                      label={repo.syncStatus}
                    />
                  </div>
                  <p className="mt-1.5 text-xs text-slate-400 line-clamp-2">
                    {repo.description || 'No description'}
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                    <span className="rounded bg-slate-800 px-2 py-0.5 text-slate-300">
                      {repo.language}
                    </span>
                    <span className="rounded bg-slate-800 px-2 py-0.5 text-slate-300 font-mono">
                      {repo.selectedBranch}
                    </span>
                    <span>{repo.isPrivate ? 'Private' : 'Public'}</span>
                  </div>
                </div>

                <div className="flex items-center justify-between border-t border-slate-800 pt-3 text-xs">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleSync(repo._id)}
                      className="inline-flex items-center gap-1 rounded border border-slate-700 px-2.5 py-1 text-slate-300 hover:bg-slate-800"
                    >
                      <RefreshCw className="h-3 w-3" />
                      Sync
                    </button>
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => handleRemove(repo._id)}
                        className="inline-flex items-center gap-1 rounded border border-rose-500/30 px-2.5 py-1 text-rose-300 hover:bg-rose-500/10"
                      >
                        <Trash2 className="h-3 w-3" />
                        Remove
                      </button>
                    )}
                  </div>
                  <Link
                    to={`/workspaces/${workspaceId}/repositories/${repo._id}`}
                    className="font-medium text-indigo-400 hover:text-indigo-300"
                  >
                    Explore Code →
                  </Link>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
