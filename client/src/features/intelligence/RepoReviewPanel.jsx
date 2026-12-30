import { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { AlertTriangle, FileCode2, ShieldAlert } from 'lucide-react';
import { fetchCodeReviews, runRepoCodeReview } from './intelligenceSlice.js';

const SEVERITY_BADGES = {
  critical: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
  high: 'bg-orange-500/20 text-orange-300 border-orange-500/40',
  medium: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
  low: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
  info: 'bg-slate-700/40 text-slate-300 border-slate-600/40',
};

export function RepoReviewPanel({ workspaceId, repoId, branch, onOpenFile }) {
  const dispatch = useDispatch();
  const { reviews, loadingReview } = useSelector((state) => state.intelligence);

  const [targetPath, setTargetPath] = useState('');
  const [focus, setFocus] = useState('general');
  const [severityFilter, setSeverityFilter] = useState('all');

  useEffect(() => {
    dispatch(fetchCodeReviews({ workspaceId, repoId }));
  }, [dispatch, workspaceId, repoId]);

  const handleRunReview = async (e) => {
    e.preventDefault();
    await dispatch(
      runRepoCodeReview({
        workspaceId,
        repoId,
        branch,
        targetPath: targetPath.trim() || undefined,
        focus,
      })
    );
  };

  const latestReview = reviews[0] || null;
  const filteredFindings = (latestReview?.findings || []).filter(
    (f) => severityFilter === 'all' || f.severity === severityFilter
  );

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <h2 className="text-base font-semibold text-white flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-indigo-400" />
          Run AI Code Review
        </h2>
        <form onSubmit={handleRunReview} className="mt-4 grid gap-3 sm:grid-cols-4">
          <input
            type="text"
            value={targetPath}
            onChange={(e) => setTargetPath(e.target.value)}
            placeholder="Optional path prefix (e.g. src/auth)"
            className="sm:col-span-2 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
          />
          <select
            value={focus}
            onChange={(e) => setFocus(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
          >
            <option value="general">General Quality</option>
            <option value="security">Security Review</option>
            <option value="bugs">Potential Bugs</option>
            <option value="performance">Performance</option>
            <option value="quality">Maintainability</option>
          </select>
          <button
            type="submit"
            disabled={loadingReview}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            {loadingReview ? 'Reviewing...' : 'Run Review'}
          </button>
        </form>
      </section>

      {!latestReview ? (
        <div className="rounded-xl border border-dashed border-slate-800 bg-slate-900/30 p-8 text-center text-sm text-slate-400">
          No AI code reviews generated yet for this repository.
        </div>
      ) : (
        <section className="space-y-4">
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-white">Latest Review Summary</h3>
              <span className="text-xs text-slate-400 font-mono">
                {latestReview.targetPath || 'repository'} • {latestReview.focus}
              </span>
            </div>
            <p className="text-sm text-slate-300">{latestReview.summary}</p>
            <div className="flex flex-wrap gap-2 pt-1">
              {['all', 'critical', 'high', 'medium', 'low', 'info'].map((sev) => (
                <button
                  key={sev}
                  type="button"
                  onClick={() => setSeverityFilter(sev)}
                  className={`rounded-full px-3 py-1 text-xs capitalize border ${
                    severityFilter === sev
                      ? 'border-indigo-500 bg-indigo-600/20 text-indigo-200'
                      : 'border-slate-700 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {sev}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            {filteredFindings.length === 0 ? (
              <p className="text-sm text-slate-400">No findings match this severity filter.</p>
            ) : (
              filteredFindings.map((finding, idx) => (
                <article
                  key={finding._id || idx}
                  className="rounded-xl border border-slate-800 bg-slate-900/70 p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-sm font-semibold text-white flex items-center gap-2">
                      <AlertTriangle className="h-4 w-4 text-amber-400" />
                      {finding.title}
                    </h4>
                    <div className="flex items-center gap-2 text-xs">
                      <span
                        className={`rounded-full border px-2.5 py-0.5 capitalize ${
                          SEVERITY_BADGES[finding.severity] || SEVERITY_BADGES.medium
                        }`}
                      >
                        {finding.severity}
                      </span>
                      <span className="rounded bg-slate-800 px-2 py-0.5 text-slate-300">
                        {finding.category}
                      </span>
                      <span className="rounded bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 text-[11px] text-amber-200">
                        {finding.verificationStatus}
                      </span>
                    </div>
                  </div>

                  <p className="text-sm text-slate-300">{finding.description}</p>
                  <p className="text-xs text-emerald-300">
                    Recommendation: {finding.recommendation}
                  </p>

                  {finding.suggestedFix && (
                    <pre className="overflow-x-auto rounded-lg bg-slate-950 border border-slate-800 p-3 font-mono text-xs text-slate-200">
                      {finding.suggestedFix}
                    </pre>
                  )}

                  <button
                    type="button"
                    onClick={() => onOpenFile?.(finding.filePath)}
                    className="inline-flex items-center gap-1.5 text-xs font-mono text-indigo-300 hover:underline"
                  >
                    <FileCode2 className="h-3.5 w-3.5" />
                    {finding.filePath}:{finding.startLine}-{finding.endLine}
                  </button>
                </article>
              ))
            )}
          </div>
        </section>
      )}
    </div>
  );
}
