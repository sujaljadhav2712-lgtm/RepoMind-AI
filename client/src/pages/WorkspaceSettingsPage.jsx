import { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Trash2, UserPlus } from 'lucide-react';
import {
  addWorkspaceMember,
  deleteWorkspace,
  fetchWorkspaceById,
  fetchWorkspaceMembers,
  removeWorkspaceMember,
  updateWorkspace,
  updateWorkspaceMemberRole,
} from '../features/workspaces/workspaceSlice.js';

export function WorkspaceSettingsPage() {
  const { workspaceId } = useParams();
  const dispatch = useDispatch();
  const navigate = useNavigate();

  const { currentWorkspace, members } = useSelector((state) => state.workspaces);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [memberEmail, setMemberEmail] = useState('');
  const [memberRole, setMemberRole] = useState('developer');
  const [notice, setNotice] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    dispatch(fetchWorkspaceById(workspaceId));
    dispatch(fetchWorkspaceMembers({ workspaceId }));
  }, [dispatch, workspaceId]);

  useEffect(() => {
    if (currentWorkspace) {
      setName(currentWorkspace.name || '');
      setDescription(currentWorkspace.description || '');
    }
  }, [currentWorkspace]);

  const canManage = currentWorkspace?.role === 'owner' || currentWorkspace?.role === 'admin';
  const isOwner = currentWorkspace?.role === 'owner';

  const handleUpdate = async (e) => {
    e.preventDefault();
    setNotice(null);
    setError(null);
    const res = await dispatch(updateWorkspace({ workspaceId, name, description }));
    if (updateWorkspace.fulfilled.match(res)) {
      setNotice('Workspace details updated.');
    } else {
      setError(res.payload || 'Failed to update workspace.');
    }
  };

  const handleAddMember = async (e) => {
    e.preventDefault();
    setNotice(null);
    setError(null);
    const res = await dispatch(
      addWorkspaceMember({ workspaceId, email: memberEmail, role: memberRole })
    );
    if (addWorkspaceMember.fulfilled.match(res)) {
      setMemberEmail('');
      setNotice('Member added to workspace.');
    } else {
      setError(res.payload || 'Failed to add member.');
    }
  };

  const handleRoleChange = async (userId, role) => {
    setError(null);
    const res = await dispatch(updateWorkspaceMemberRole({ workspaceId, userId, role }));
    if (!updateWorkspaceMemberRole.fulfilled.match(res)) {
      setError(res.payload || 'Failed to change member role.');
    }
  };

  const handleRemoveMember = async (userId) => {
    setError(null);
    const res = await dispatch(removeWorkspaceMember({ workspaceId, userId }));
    if (!removeWorkspaceMember.fulfilled.match(res)) {
      setError(res.payload || 'Failed to remove member.');
    }
  };

  const handleDeleteWorkspace = async () => {
    const res = await dispatch(deleteWorkspace(workspaceId));
    if (deleteWorkspace.fulfilled.match(res)) {
      navigate('/workspaces');
    } else {
      setError(res.payload || 'Failed to delete workspace.');
    }
  };

  return (
    <div className="space-y-8 max-w-3xl">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">Workspace Settings</h1>
          <p className="mt-1 text-sm text-slate-400">
            Configure workspace metadata and role-based member access.
          </p>
        </div>
        <Link
          to={`/workspaces/${workspaceId}`}
          className="text-sm text-indigo-400 hover:text-indigo-300"
        >
          ← Back to Workspace
        </Link>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-200">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-sm text-rose-200">
          {error}
        </div>
      )}

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
        <h2 className="text-base font-semibold text-white">General Details</h2>
        <form onSubmit={handleUpdate} className="mt-4 space-y-4">
          <div>
            <label htmlFor="ws-name" className="block text-sm font-medium text-slate-300">
              Workspace Name
            </label>
            <input
              id="ws-name"
              type="text"
              required
              disabled={!canManage}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 disabled:opacity-60"
            />
          </div>
          <div>
            <label htmlFor="ws-desc" className="block text-sm font-medium text-slate-300">
              Description
            </label>
            <textarea
              id="ws-desc"
              rows={2}
              disabled={!canManage}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 disabled:opacity-60"
            />
          </div>
          {canManage && (
            <button
              type="submit"
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500"
            >
              Save Changes
            </button>
          )}
        </form>
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 space-y-5">
        <h2 className="text-base font-semibold text-white">Workspace Members</h2>

        {canManage && (
          <form onSubmit={handleAddMember} className="grid gap-3 sm:grid-cols-4">
            <input
              type="email"
              required
              value={memberEmail}
              onChange={(e) => setMemberEmail(e.target.value)}
              placeholder="Registered user email"
              className="sm:col-span-2 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
            />
            <select
              value={memberRole}
              onChange={(e) => setMemberRole(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
            >
              <option value="developer">Developer</option>
              <option value="admin">Admin</option>
              {isOwner && <option value="owner">Owner</option>}
            </select>
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-500"
            >
              <UserPlus className="h-4 w-4" />
              Add Member
            </button>
          </form>
        )}

        <ul className="divide-y divide-slate-800">
          {members.map((member) => (
            <li key={member.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-slate-100">{member.user?.name}</p>
                <p className="text-xs text-slate-400">{member.user?.email}</p>
              </div>
              <div className="flex items-center gap-2">
                {canManage ? (
                  <>
                    <select
                      aria-label={`Role for ${member.user?.email}`}
                      value={member.role}
                      onChange={(e) => handleRoleChange(member.user.id, e.target.value)}
                      className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-200"
                    >
                      <option value="developer">developer</option>
                      <option value="admin">admin</option>
                      <option value="owner">owner</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => handleRemoveMember(member.user.id)}
                      className="rounded border border-rose-500/30 px-2.5 py-1 text-xs text-rose-300 hover:bg-rose-500/10"
                    >
                      Remove
                    </button>
                  </>
                ) : (
                  <span className="rounded bg-slate-800 px-2.5 py-1 text-xs capitalize text-slate-300">
                    {member.role}
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
      </section>

      {isOwner && (
        <section className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-rose-300">Danger Zone</h2>
            <p className="mt-1 text-xs text-slate-400">
              Permanently deletes this workspace, memberships, and imported repository links.
            </p>
          </div>
          <button
            type="button"
            onClick={handleDeleteWorkspace}
            className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-sm font-medium text-white hover:bg-rose-500"
          >
            <Trash2 className="h-4 w-4" />
            Delete Workspace
          </button>
        </section>
      )}
    </div>
  );
}
