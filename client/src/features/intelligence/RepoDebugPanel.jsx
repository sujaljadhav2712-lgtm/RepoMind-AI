import { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Bug, FileCode2 } from 'lucide-react';
import { fetchDebugSessions, runDebugAnalysis } from './intelligenceSlice.js';

export function RepoDebugPanel({ workspaceId, repoId, branch, onOpenFile }) {
  const dispatch = useDispatch();
  const { debugSessions, loadingDebug } = useSelector((state) => state.intelligence);
  const [errorInput, setErrorInput] = useState('');

  useEffect(() => {
    dispatch(fetchDebugSessions({ workspaceId, repoId }));
  }, [dispatch, workspaceId, repoId]);

  const handleAnalyze = async (e) => {
    e.preventDefault();
    if (!errorInput.trim()) return;
    await dispatch(
      runDebugAnalysis({ workspaceId, repoId, branch, errorInput: errorInput.trim() })
    );
  };

  const latest = debugSessions[0] || null;

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <h2 className="text-base font-semibold text-white flex items-center gap-2">
          <Bug className="h-4 w-4 text-indigo-400" />
          Stack Trace &amp; Bug Debugging Assistant
        </h2>
        <form onSubmit={handleAnalyze} className="mt-4 space-y-3">
          <textarea
            rows={5}
            required
            value={errorInput}
            onChange={(e) => setErrorInput(e.target.value)}
            placeholder="Paste an error message, stack trace, or failing assertion..."
            className="w-full rounded-lg border border-slate-700 bg-slate-950 p-3 font-mono text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={loadingDebug}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            {loadingDebug ? 'Analyzing...' : 'Analyze Error'}
          </button>
        </form>
      </section>

      {latest && (
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-4">
          <div>
            <h3 className="text-base font-semibold text-white">Explanation</h3>
            <p className="mt-1 text-sm text-slate-300">{latest.explanation}</p>
          </div>

          {latest.parsedFrames?.length > 0 && (
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Parsed Stack Frames
              </h4>
              <div className="mt-2 flex flex-wrap gap-2">
                {latest.parsedFrames.map((frame, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => onOpenFile?.(frame.filePath)}
                    className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1 font-mono text-xs text-indigo-300 hover:border-indigo-500"
                  >
                    {frame.functionName ? `${frame.functionName} • ` : ''}
                    {frame.filePath}:{frame.line}
                  </button>
                ))}
              </div>
            </div>
          )}

          {latest.rootCauseHypotheses?.length > 0 && (
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-amber-300">
                Root-Cause Hypotheses
              </h4>
              <ul className="mt-1.5 list-disc pl-5 text-sm text-slate-300 space-y-1">
                {latest.rootCauseHypotheses.map((h, i) => (
                  <li key={i}>{h}</li>
                ))}
              </ul>
            </div>
          )}

          {latest.debuggingSteps?.length > 0 && (
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
                Suggested Debugging Steps
              </h4>
              <ol className="mt-1.5 list-decimal pl-5 text-sm text-slate-300 space-y-1">
                {latest.debuggingSteps.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ol>
            </div>
          )}

          {latest.suggestedFixes?.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-indigo-300">
                Suggested Fixes
              </h4>
              {latest.suggestedFixes.map((fix, idx) => (
                <div key={idx} className="rounded-lg border border-slate-800 bg-slate-950 p-3 space-y-2">
                  <button
                    type="button"
                    onClick={() => onOpenFile?.(fix.filePath)}
                    className="inline-flex items-center gap-1.5 font-mono text-xs text-indigo-300 hover:underline"
                  >
                    <FileCode2 className="h-3.5 w-3.5" />
                    {fix.filePath}:{fix.startLine}-{fix.endLine}
                  </button>
                  <p className="text-xs text-slate-300">{fix.explanation}</p>
                  {fix.code && (
                    <pre className="overflow-x-auto text-xs font-mono text-slate-200">{fix.code}</pre>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
