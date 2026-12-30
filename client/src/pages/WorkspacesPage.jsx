import { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link } from 'react-router-dom';
import { FolderGit2, Plus, Settings, Users } from 'lucide-react';
import { createWorkspace, fetchWorkspaces } from '../features/workspaces/workspaceSlice.js';

export function WorkspacesPage() {
  const dispatch = useDispatch();
  const { items, status, error } = useSelector((state) => state.workspaces);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState(null);

  useEffect(() => {
    dispatch(fetchWorkspaces());
  }, [dispatch]);

  const handleCreate = async (e) => {
    e.preventDefault();
    setCreating(true);
    setCreateError(null);
    const res = await dispatch(createWorkspace({ name, description }));
    if (createWorkspace.fulfilled.match(res)) {
      setName('');
      setDescription('');
    } else {
      setCreateError(res.payload || 'Failed to create workspace');
    }
    setCreating(false);
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">Workspaces</h1>
          <p className="mt-1 text-sm text-slate-400">
            Organize repositories and manage role-based team access.
          </p>
        </div>
      </div>

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
          <Plus className="h-4 w-4 text-indigo-400" />
          Create New Workspace
        </h2>
        {createError && (
          <div className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
            {createError}
          </div>
        )}
        <form onSubmit={handleCreate} className="mt-3 grid gap-3 sm:grid-cols-3">
          <input
            type="text"
            required
            minLength={2}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Workspace name (e.g. Core Platform)"
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
          />
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Short description (optional)"
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={creating}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            {creating ? 'Creating...' : 'Create Workspace'}
          </button>
        </form>
      </section>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">
          {error}
        </div>
      )}

      {status === 'loading' && items.length === 0 ? (
        <p className="text-sm text-slate-400">Loading workspaces...</p>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-800 bg-slate-900/30 p-8 text-center">
          <FolderGit2 className="mx-auto h-8 w-8 text-slate-500" />
          <h3 className="mt-3 text-base font-medium text-slate-200">No workspaces yet</h3>
          <p className="mt-1 text-sm text-slate-400">
            Create your first workspace above to start importing repositories.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((ws) => (
            <article
              key={ws._id}
              className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 flex flex-col justify-between gap-4 hover:border-slate-700 transition-colors"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <Link
                    to={`/workspaces/${ws._id}`}
                    className="text-base font-semibold text-white hover:text-indigo-300 truncate"
                  >
                    {ws.name}
                  </Link>
                  <span className="rounded-full border border-indigo-500/30 bg-indigo-500/15 px-2 py-0.5 text-[11px] font-medium capitalize text-indigo-300">
                    {ws.role}
                  </span>
                </div>
                <p className="mt-2 text-xs text-slate-400 line-clamp-2">
                  {ws.description || 'No workspace description provided.'}
                </p>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-800/80 text-xs text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <Users className="h-3.5 w-3.5" />
                  {ws.memberCount ?? 1} member(s)
                </span>
                <div className="flex items-center gap-3">
                  <Link
                    to={`/workspaces/${ws._id}/settings`}
                    className="inline-flex items-center gap-1 hover:text-slate-200"
                  >
                    <Settings className="h-3.5 w-3.5" />
                    Settings
                  </Link>
                  <Link
                    to={`/workspaces/${ws._id}`}
                    className="font-medium text-indigo-400 hover:text-indigo-300"
                  >
                    Open →
                  </Link>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
