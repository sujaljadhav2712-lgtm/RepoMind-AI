import { useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Activity,
  Cpu,
  FolderGit2,
  GitBranch,
  Layers,
  LogIn,
  LogOut,
  Menu,
  User,
  UserPlus,
  X,
} from 'lucide-react';
import { logoutUser } from '../../features/auth/authSlice.js';
import { NotificationBell } from '../../features/notifications/NotificationBell.jsx';

export function AppShell() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { user } = useSelector((state) => state.auth);

  const navItems = user
    ? [
        { to: '/', label: 'Platform Overview', icon: Layers, end: true },
        { to: '/workspaces', label: 'Workspaces', icon: FolderGit2, end: false },
        { to: '/settings/github', label: 'GitHub Connection', icon: GitBranch, end: false },
        { to: '/settings/profile', label: 'Profile & Security', icon: User, end: false },
        { to: '/status', label: 'System Readiness', icon: Activity, end: false },
      ]
    : [
        { to: '/', label: 'Platform Overview', icon: Layers, end: true },
        { to: '/login', label: 'Sign In', icon: LogIn, end: false },
        { to: '/register', label: 'Create Account', icon: UserPlus, end: false },
        { to: '/status', label: 'System Readiness', icon: Activity, end: false },
      ];

  const handleLogout = async () => {
    await dispatch(logoutUser());
    setMobileOpen(false);
    navigate('/login');
  };

  const navContent = (
    <div className="flex h-full flex-col justify-between p-4">
      <div>
        <div className="flex items-center gap-2.5 px-2 py-2">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600/20 border border-indigo-500/40 text-indigo-400">
            <Cpu className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-semibold tracking-tight text-slate-100">RepoMind</p>
            <p className="text-xs text-slate-400">Code Intelligence</p>
          </div>
        </div>

        <nav className="mt-6 space-y-1" aria-label="Primary Navigation">
          {navItems.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/30'
                    : 'text-slate-300 hover:bg-slate-800/70 hover:text-slate-100'
                }`
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
      </div>

      <div className="space-y-3">
        {user ? (
          <>
            <NotificationBell />
            <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3 text-xs">
            <p className="font-medium text-slate-100 truncate">{user.name}</p>
            <p className="text-slate-400 truncate">{user.email}</p>
            <div className="mt-2 flex items-center justify-between">
              <span
                className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] ${
                  user.github?.connected
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-slate-800 text-slate-400'
                }`}
              >
                {user.github?.connected ? `GH: @${user.github.username}` : 'GH: Not linked'}
              </span>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1 text-slate-400 hover:text-rose-300"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign out
              </button>
            </div>
            </div>
          </>
        ) : (
          <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3 text-xs text-slate-400">
            <p className="font-medium text-slate-200">RepoMind Platform</p>
            <p className="mt-1">AI-Powered Code Intelligence</p>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col md:flex-row">
      <header className="flex items-center justify-between border-b border-slate-800 bg-slate-900/80 px-4 py-3 md:hidden">
        <div className="flex items-center gap-2">
          <Cpu className="h-5 w-5 text-indigo-400" />
          <span className="font-semibold text-sm">RepoMind</span>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen((prev) => !prev)}
          aria-label="Toggle navigation menu"
          className="rounded-lg border border-slate-700 p-1.5 text-slate-300 hover:bg-slate-800"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </header>

      {mobileOpen && (
        <aside className="border-b border-slate-800 bg-slate-900 md:hidden">{navContent}</aside>
      )}

      <aside className="hidden md:block md:w-64 md:shrink-0 border-r border-slate-800 bg-slate-900/50">
        {navContent}
      </aside>

      <main className="flex-1 min-w-0">
        <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
