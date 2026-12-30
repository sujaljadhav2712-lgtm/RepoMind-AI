import { useEffect, useMemo, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { FileCode2, GitFork, Sparkles } from 'lucide-react';
import {
  fetchImpactHistory,
  fetchImpactTargets,
  runImpactScan,
  setActiveImpact,
} from './repoIntelligenceSlice.js';

const SEVERITY_BADGES = {
  critical: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
  high: 'bg-orange-500/20 text-orange-300 border-orange-500/40',
  medium: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
  low: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
  none: 'bg-slate-700/40 text-slate-300 border-slate-600/40',
  info: 'bg-slate-700/40 text-slate-300 border-slate-600/40',
};

export function RepoImpactPanel({ workspaceId, repoId, branch, onOpenFile }) {
  const dispatch = useDispatch();
  const {
    impactTargets,
    impactIndexedFileCount,
    impactHistory,
    activeImpact,
    loadingImpactTargets,
    runningImpact,
    error,
  } = useSelector((state) => state.repoIntelligence);

  const [targetType, setTargetType] = useState('file');
  const [targetPath, setTargetPath] = useState('');
  const [targetSymbol, setTargetSymbol] = useState('');
  const [includeAi, setIncludeAi] = useState(false);

  useEffect(() => {
    dispatch(fetchImpactTargets({ workspaceId, repoId, branch }));
    dispatch(fetchImpactHistory({ workspaceId, repoId }));
  }, [dispatch, workspaceId, repoId, branch]);

  useEffect(() => {
    if (!targetPath && impactTargets.length > 0) {
      setTargetPath(impactTargets[0].filePath);
    }
  }, [impactTargets, targetPath]);

  const selectedFileMeta = useMemo(
    () => impactTargets.find((f) => f.filePath === targetPath) || null,
    [impactTargets, targetPath]
  );

  const handleAnalyze = (e) => {
    e.preventDefault();
    if (!targetPath) return;
    dispatch(
      runImpactScan({
        workspaceId,
        repoId,
        branch,
        targetType,
        targetPath,
        targetSymbol: targetType === 'symbol' ? targetSymbol : null,
        includeAi,
      })
    );
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <GitFork className="h-4 w-4 text-indigo-400" />
            Code Impact Analysis
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Traces verified Tree-sitter AST imports, exports, references, and transitive dependents
            across indexed files. Optional AI hypotheses are visually separated from verified AST
            facts.
          </p>
        </div>

        {loadingImpactTargets && impactTargets.length === 0 ? (
          <p className="text-xs text-slate-400">Loading indexed files &amp; symbols...</p>
        ) : impactIndexedFileCount === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-700 bg-slate-950/60 p-4 text-xs text-slate-400">
            No indexed files are available for branch <span className="font-mono">{branch}</span>.
            Run repository indexing first to enable AST-based impact analysis.
          </div>
        ) : (
          <form onSubmit={handleAnalyze} className="space-y-3">
            <div className="grid gap-3 md:grid-cols-4">
              <select
                aria-label="Target type"
                value={targetType}
                onChange={(e) => {
                  setTargetType(e.target.value);
                  setTargetSymbol('');
                }}
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
              >
                <option value="file">File</option>
                <option value="symbol">Function / Symbol</option>
              </select>

              <select
                aria-label="Target file"
                value={targetPath}
                onChange={(e) => {
                  setTargetPath(e.target.value);
                  setTargetSymbol('');
                }}
                className="md:col-span-2 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono text-slate-100"
              >
                {impactTargets.map((f) => (
                  <option key={f.filePath} value={f.filePath}>
                    {f.filePath} ({f.directDependentCount} dependent(s))
                  </option>
                ))}
              </select>

              <button
                type="submit"
                disabled={runningImpact || !targetPath || (targetType === 'symbol' && !targetSymbol)}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
              >
                {runningImpact ? 'Analyzing...' : 'Analyze Impact'}
              </button>
            </div>

            {targetType === 'symbol' && (
              <div className="grid gap-3 md:grid-cols-2">
                {selectedFileMeta?.symbols?.length > 0 ? (
                  <select
                    aria-label="Target symbol"
                    value={targetSymbol}
                    onChange={(e) => setTargetSymbol(e.target.value)}
                    className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono text-slate-100"
                  >
                    <option value="">Select a symbol...</option>
                    {selectedFileMeta.symbols.map((s) => (
                      <option key={`${s.name}-${s.startLine}`} value={s.name}>
                        {s.type}: {s.name} (L{s.startLine}-{s.endLine})
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={targetSymbol}
                    onChange={(e) => setTargetSymbol(e.target.value)}
                    placeholder="Enter symbol/function name..."
                    className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono text-slate-100"
                  />
                )}
              </div>
            )}

            <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={includeAi}
                onChange={(e) => setIncludeAi(e.target.checked)}
                className="rounded border-slate-700 bg-slate-950 text-indigo-600"
              />
              <Sparkles className="h-3.5 w-3.5 text-amber-300" />
              Include AI-inferred behavioral impact hypotheses (labeled separately)
            </label>
          </form>
        )}
      </section>

      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {activeImpact && (
        <div className="space-y-4">
          <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-white font-mono">
                {activeImpact.targetPath}
                {activeImpact.targetSymbol ? `#${activeImpact.targetSymbol}` : ''}
              </h3>
              <span
                className={`rounded-full border px-2.5 py-0.5 text-xs capitalize ${
                  SEVERITY_BADGES[activeImpact.overallSeverity] || SEVERITY_BADGES.none
                }`}
              >
                {activeImpact.overallSeverity} impact
              </span>
            </div>
            <p className="text-sm text-slate-300">{activeImpact.summary}</p>
            <div className="grid gap-3 sm:grid-cols-4 text-xs">
              <Metric label="Direct Dependents" value={activeImpact.stats?.directDependents ?? 0} />
              <Metric label="Transitive Dependents" value={activeImpact.stats?.transitiveDependents ?? 0} />
              <Metric label="Verified References" value={activeImpact.stats?.referenceCount ?? 0} />
              <Metric label="Max Graph Depth" value={activeImpact.stats?.maxDepth ?? 0} />
            </div>

            {(activeImpact.exports?.length > 0 || activeImpact.imports?.length > 0) && (
              <div className="grid gap-3 sm:grid-cols-2 pt-2 border-t border-slate-800 text-xs">
                <div>
                  <p className="text-slate-400 font-medium mb-1">Exports</p>
                  <div className="flex flex-wrap gap-1.5">
                    {activeImpact.exports?.length > 0 ? (
                      activeImpact.exports.map((exp) => (
                        <span
                          key={exp}
                          className="rounded bg-slate-800 px-2 py-0.5 font-mono text-emerald-300"
                        >
                          {exp}
                        </span>
                      ))
                    ) : (
                      <span className="text-slate-500">None detected</span>
                    )}
                  </div>
                </div>
                <div>
                  <p className="text-slate-400 font-medium mb-1">Imports</p>
                  <div className="flex flex-wrap gap-1.5">
                    {activeImpact.imports?.length > 0 ? (
                      activeImpact.imports.slice(0, 12).map((imp) => (
                        <span
                          key={imp}
                          className="rounded bg-slate-800 px-2 py-0.5 font-mono text-indigo-300"
                        >
                          {imp}
                        </span>
                      ))
                    ) : (
                      <span className="text-slate-500">None detected</span>
                    )}
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Verified AST Relationships */}
          <section className="rounded-xl border border-emerald-500/20 bg-slate-900/60 p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-white">Verified Affected Files &amp; Dependents</h3>
              <span className="rounded bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[11px] text-emerald-300">
                verified_ast
              </span>
            </div>

            {activeImpact.dependentFiles?.length === 0 ? (
              <p className="text-xs text-slate-400">
                No direct or transitive dependents resolved from indexed AST imports.
              </p>
            ) : (
              <div className="space-y-2">
                {activeImpact.dependentFiles.map((dep, idx) => (
                  <div
                    key={`${dep.filePath}-${idx}`}
                    className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 flex flex-wrap items-start justify-between gap-2 text-xs"
                  >
                    <div className="space-y-1 min-w-0">
                      <button
                        type="button"
                        onClick={() => onOpenFile?.(dep.filePath)}
                        className="inline-flex items-center gap-1.5 font-mono text-indigo-300 hover:underline"
                      >
                        <FileCode2 className="h-3.5 w-3.5 shrink-0" />
                        {dep.filePath}
                      </button>
                      <p className="text-slate-400">{dep.reason}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="rounded bg-slate-800 px-2 py-0.5 text-slate-300">
                        {dep.relationshipType} (d{dep.depth})
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 capitalize ${
                          SEVERITY_BADGES[dep.impactSeverity] || SEVERITY_BADGES.low
                        }`}
                      >
                        {dep.impactSeverity}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {activeImpact.references?.length > 0 && (
              <div className="pt-3 border-t border-slate-800 space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Verified Symbol References ({activeImpact.references.length})
                </h4>
                <div className="max-h-56 overflow-y-auto space-y-1.5">
                  {activeImpact.references.map((ref, idx) => (
                    <button
                      key={`${ref.filePath}-${ref.line}-${idx}`}
                      type="button"
                      onClick={() => onOpenFile?.(ref.filePath)}
                      className="w-full text-left rounded border border-slate-800 bg-slate-950 px-3 py-1.5 hover:border-indigo-500/40 text-xs"
                    >
                      <span className="font-mono text-indigo-300">
                        {ref.filePath}:{ref.line}
                      </span>
                      <span className="ml-2 font-mono text-slate-400 truncate">{ref.context}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* AI-Inferred Potential Impacts */}
          <section className="rounded-xl border border-dashed border-amber-500/30 bg-slate-900/50 p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-white flex items-center gap-1.5">
                <Sparkles className="h-4 w-4 text-amber-300" />
                AI-Inferred Potential Impacts
              </h3>
              <span className="rounded bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 text-[11px] text-amber-200">
                ai_inferred
              </span>
            </div>
            <p className="text-xs text-slate-400">{activeImpact.aiNote}</p>
            {activeImpact.aiInferredImpacts?.length > 0 && (
              <div className="space-y-2">
                {activeImpact.aiInferredImpacts.map((item, idx) => (
                  <div
                    key={idx}
                    className="rounded-lg border border-amber-500/20 bg-slate-950/70 p-3 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-amber-200">{item.component}</span>
                      <span
                        className={`rounded-full border px-2 py-0.5 capitalize ${
                          SEVERITY_BADGES[item.severity] || SEVERITY_BADGES.medium
                        }`}
                      >
                        {item.severity}
                      </span>
                    </div>
                    <p className="text-slate-300">{item.explanation}</p>
                    {item.filePath && (
                      <p className="font-mono text-[11px] text-slate-500">{item.filePath}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {impactHistory.length > 1 && (
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Recent Impact Analyses
          </h3>
          <div className="flex flex-wrap gap-2">
            {impactHistory.slice(0, 8).map((item) => (
              <button
                key={item._id}
                type="button"
                onClick={() => dispatch(setActiveImpact(item))}
                className={`rounded-lg border px-3 py-1.5 text-xs font-mono ${
                  activeImpact?._id === item._id
                    ? 'border-indigo-500 bg-indigo-600/20 text-indigo-200'
                    : 'border-slate-700 bg-slate-950 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {item.targetPath}
                {item.targetSymbol ? `#${item.targetSymbol}` : ''}
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function Metric({ label, value }) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
      <p className="text-[11px] text-slate-400">{label}</p>
      <p className="mt-0.5 text-base font-semibold text-white">{value}</p>
    </div>
  );
}
