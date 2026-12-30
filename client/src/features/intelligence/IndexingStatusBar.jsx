import { useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Database, Play, RotateCcw, Search, Square } from 'lucide-react';
import { StatusBadge } from '../../components/ui/StatusBadge.jsx';
import {
  cancelRepoIndexing,
  runSemanticSearch,
  startRepoIndexing,
} from './intelligenceSlice.js';

export function IndexingStatusBar({ workspaceId, repoId, branch, onOpenFile }) {
  const dispatch = useDispatch();
  const { indexing, searchResults } = useSelector((state) => state.intelligence);

  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);

  const status = indexing?.indexingStatus || 'idle';
  const progress = indexing?.indexingProgress ?? 0;
  const stage = indexing?.indexingStage || null;
  const stats = indexing?.indexingStats;
  const isActive = status === 'queued' || status === 'indexing';

  const handleStart = (mode) => {
    dispatch(startRepoIndexing({ workspaceId, repoId, branch, mode }));
  };

  const handleCancel = () => {
    dispatch(cancelRepoIndexing({ workspaceId, repoId }));
  };

  const handleSearch = async (e) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setSearching(true);
    setHasSearched(false);
    await dispatch(
      runSemanticSearch({ workspaceId, repoId, query: searchQuery.trim(), branch })
    );
    setHasSearched(true);
    setSearching(false);
  };

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <Database className="h-4 w-4 text-indigo-400" />
            <h2 className="text-sm font-semibold text-white">RAG Index &amp; Semantic Search</h2>
            <StatusBadge
              status={
                status === 'completed'
                  ? 'connected'
                  : status === 'failed'
                    ? 'error'
                    : isActive
                      ? 'loading'
                      : 'unconfigured'
              }
              label={status}
            />
          </div>
          <p className="text-xs text-slate-400">
            {stats?.totalChunks
              ? `${stats.indexedFiles} file(s) indexed • ${stats.totalChunks} code chunk(s)`
              : 'Index this branch with Tree-sitter AST & OpenAI embeddings to enable RAG features.'}
            {stage ? ` • Stage: ${stage}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isActive ? (
            <button
              type="button"
              onClick={handleCancel}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-500/25"
            >
              <Square className="h-3.5 w-3.5" />
              Cancel Indexing
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => handleStart('incremental')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
              >
                <Play className="h-3.5 w-3.5" />
                {status === 'completed' ? 'Incremental Re-Index' : 'Index Repository'}
              </button>
              <button
                type="button"
                onClick={() => handleStart('full')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Full Re-Index
              </button>
            </>
          )}
        </div>
      </div>

      {isActive && (
        <div className="space-y-1">
          <div className="flex justify-between text-xs text-slate-400">
            <span>Progress</span>
            <span className="font-mono">{progress}%</span>
          </div>
          <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-indigo-500 transition-all duration-300"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
      )}

      {indexing?.indexingError && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
          Indexing error: {indexing.indexingError}
        </div>
      )}

      {status === 'completed' && (
        <div className="pt-2 border-t border-slate-800/80 space-y-2">
          <form onSubmit={handleSearch} className="flex gap-2">
            <div className="relative flex-1">
              <Search className="h-3.5 w-3.5 text-slate-500 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Semantic code search (e.g. authentication middleware or payment validation)..."
                className="w-full rounded-lg border border-slate-700 bg-slate-950 pl-8 pr-3 py-1.5 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={searching}
              className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-slate-700 disabled:opacity-50"
            >
              {searching ? 'Searching...' : 'Search'}
            </button>
          </form>

          {hasSearched && !searching && searchResults.length === 0 && (
            <p className="text-xs text-slate-400 px-1">
              No matching code chunks found for this query on branch <span className="font-mono">{branch}</span>.
            </p>
          )}

          {searchResults.length > 0 && (
            <div className="grid gap-2 sm:grid-cols-2">
              {searchResults.map((chunk) => (
                <button
                  key={`${chunk.filePath}-${chunk.chunkIndex}`}
                  type="button"
                  onClick={() => onOpenFile?.(chunk.filePath)}
                  className="text-left rounded-lg border border-slate-800 bg-slate-950/70 p-2.5 hover:border-indigo-500/50 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono text-indigo-300 truncate">{chunk.filePath}</span>
                    <span className="font-mono text-[11px] text-slate-500 shrink-0">
                      L{chunk.startLine}-{chunk.endLine}
                    </span>
                  </div>
                  {chunk.symbolName && (
                    <p className="mt-1 text-[11px] text-slate-400 font-mono">
                      {chunk.symbolType}: {chunk.symbolName}
                    </p>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
