import { Link } from 'react-router-dom';

export function NotFoundPage() {
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-8 text-center">
      <p className="font-mono text-sm text-indigo-400">404</p>
      <h1 className="mt-2 text-2xl font-bold text-white">Page Not Found</h1>
      <p className="mt-2 text-sm text-slate-400">
        The requested route is not available in this phase.
      </p>
      <Link
        to="/"
        className="mt-5 inline-flex items-center rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500"
      >
        Back to Overview
      </Link>
    </div>
  );
}
