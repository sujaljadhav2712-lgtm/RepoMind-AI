import { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link, useParams } from 'react-router-dom';
import {
  FileCode2,
  Folder,
  GitBranch,
  GitCommit,
  RefreshCw,
} from 'lucide-react';
import { StatusBadge } from '../components/ui/StatusBadge.jsx';
import { IndexingStatusBar } from '../features/intelligence/IndexingStatusBar.jsx';
import {
  applyIndexingSocketEvent,
  fetchIndexingStatus,
} from '../features/intelligence/intelligenceSlice.js';
import { RepoChatPanel } from '../features/intelligence/RepoChatPanel.jsx';
import { RepoDebugPanel } from '../features/intelligence/RepoDebugPanel.jsx';
import { RepoDocsTestsPanel } from '../features/intelligence/RepoDocsTestsPanel.jsx';
import { RepoReviewPanel } from '../features/intelligence/RepoReviewPanel.jsx';
import { RepoPullRequestsPanel } from '../features/pullRequests/RepoPullRequestsPanel.jsx';
import { RepoAnalyticsPanel } from '../features/repoIntelligence/RepoAnalyticsPanel.jsx';
import { RepoDependenciesPanel } from '../features/repoIntelligence/RepoDependenciesPanel.jsx';
import { RepoImpactPanel } from '../features/repoIntelligence/RepoImpactPanel.jsx';
import {
  fetchDependencyAnalysis,
  fetchRepoAnalytics,
} from '../features/repoIntelligence/repoIntelligenceSlice.js';
import {
  fetchRepositoryBranches,
  fetchRepositoryCommits,
  fetchRepositoryContents,
  fetchRepositoryDetails,
  selectRepositoryBranch,
  triggerRepositorySync,
} from '../features/repositories/repositorySlice.js';
import { createWorkspaceSocket } from '../services/socket.js';

const TABS = [
  { id: 'explorer', label: 'Code Explorer' },
  { id: 'commits', label: 'Commit History' },
  { id: 'pulls', label: 'Pull Requests' },
  { id: 'dependencies', label: 'Dependencies' },
  { id: 'impact', label: 'Impact Analysis' },
  { id: 'analytics', label: 'Analytics' },
  { id: 'chat', label: 'AI Chat' },
  { id: 'review', label: 'Code Review' },
  { id: 'debug', label: 'Debug Assistant' },
  { id: 'docs', label: 'Docs & Tests' },
];

export function RepositoryExplorerPage() {
  const { workspaceId, repoId } = useParams();
  const dispatch = useDispatch();

  const {
    currentRepo,
    branches,
    contents,
    commits,
    commitsEmptyRepo,
    contentsStatus,
    commitsStatus,
    error: repoError,
  } = useSelector((state) => state.repositories);

  const { indexing, error: intelError } = useSelector((state) => state.intelligence);

  const [activeTab, setActiveTab] = useState('explorer');
  const [currentPath, setCurrentPath] = useState('');
  const [syncNotice, setSyncNotice] = useState(null);

  useEffect(() => {
    dispatch(fetchRepositoryDetails({ workspaceId, repoId }));
    dispatch(fetchRepositoryBranches({ workspaceId, repoId }));
    dispatch(fetchIndexingStatus({ workspaceId, repoId }));
  }, [dispatch, workspaceId, repoId]);

  // Real-time Socket.IO subscription for indexing progress
  useEffect(() => {
    if (!workspaceId || !repoId) return undefined;
    const handleEvent = (payload) => {
      if (payload?.repositoryId === repoId) {
        dispatch(applyIndexingSocketEvent(payload));
      }
    };
    const cleanup = createWorkspaceSocket(workspaceId, {
      onIndexingProgress: handleEvent,
      onIndexingCompleted: handleEvent,
      onIndexingFailed: handleEvent,
      onIndexingCancelled: handleEvent,
      onAnalysisUpdated: (payload) => {
        if (payload?.repositoryId !== repoId) return;
        if (payload.type === 'dependencies') {
          dispatch(fetchDependencyAnalysis({ workspaceId, repoId, branch: payload.branch }));
        } else if (payload.type === 'analytics') {
          dispatch(fetchRepoAnalytics({ workspaceId, repoId, branch: payload.branch }));
        }
      },
    });
    return cleanup;
  }, [dispatch, workspaceId, repoId]);

  // Polling fallback while indexing is queued/active
  const indexingStatus = indexing?.indexingStatus;
  useEffect(() => {
    if (indexingStatus !== 'queued' && indexingStatus !== 'indexing') {
      return undefined;
    }
    const timer = setInterval(() => {
      dispatch(fetchIndexingStatus({ workspaceId, repoId }));
    }, 3000);
    return () => clearInterval(timer);
  }, [dispatch, workspaceId, repoId, indexingStatus]);

  const activeBranch = currentRepo?.selectedBranch || currentRepo?.defaultBranch;

  useEffect(() => {
    if (!activeBranch) return;
    if (activeTab === 'explorer') {
      dispatch(
        fetchRepositoryContents({
          workspaceId,
          repoId,
          branch: activeBranch,
          path: currentPath,
        })
      );
    } else if (activeTab === 'commits') {
      dispatch(
        fetchRepositoryCommits({
          workspaceId,
          repoId,
          branch: activeBranch,
          page: 1,
        })
      );
    }
  }, [dispatch, workspaceId, repoId, activeBranch, activeTab, currentPath]);

  const handleBranchChange = async (e) => {
    const nextBranch = e.target.value;
    setCurrentPath('');
    await dispatch(selectRepositoryBranch({ workspaceId, repoId, branch: nextBranch }));
  };

  const handleSync = async () => {
    setSyncNotice(null);
    const res = await dispatch(triggerRepositorySync({ workspaceId, repoId, branch: activeBranch }));
    if (triggerRepositorySync.fulfilled.match(res)) {
      setSyncNotice(`Sync queued (Job: ${res.payload.job.jobId})`);
    }
  };

  const handleOpenFile = (filePath) => {
    if (!filePath) return;
    setCurrentPath(filePath);
    setActiveTab('explorer');
  };

  const pathSegments = currentPath ? currentPath.split('/').filter(Boolean) : [];
  const combinedError = intelError || repoError;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            to={`/workspaces/${workspaceId}`}
            className="text-xs text-indigo-400 hover:text-indigo-300"
          >
            ← Back to Workspace
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold text-white">
              {currentRepo?.fullName || 'Repository Explorer'}
            </h1>
            {currentRepo && (
              <StatusBadge
                status={
                  currentRepo.syncStatus === 'completed'
                    ? 'connected'
                    : currentRepo.syncStatus === 'failed'
                      ? 'error'
                      : 'loading'
                }
                label={currentRepo.syncStatus}
              />
            )}
          </div>
          {currentRepo?.lastSyncedAt && (
            <p className="mt-1 text-xs text-slate-400">
              Last synced: {new Date(currentRepo.lastSyncedAt).toLocaleString()}
              {currentRepo.lastCommitSha ? ` • ${currentRepo.lastCommitSha.slice(0, 7)}` : ''}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <GitBranch className="h-4 w-4 text-slate-400" />
            <select
              aria-label="Select branch"
              value={activeBranch || ''}
              onChange={handleBranchChange}
              className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm font-mono text-slate-100"
            >
              {branches.length > 0 ? (
                branches.map((b) => (
                  <option key={b.name} value={b.name}>
                    {b.name}
                  </option>
                ))
              ) : (
                <option value={activeBranch || 'main'}>{activeBranch || 'main'}</option>
              )}
            </select>
          </div>

          <button
            type="button"
            onClick={handleSync}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-sm font-medium text-white hover:bg-indigo-500"
          >
            <RefreshCw className="h-4 w-4" />
            Sync Now
          </button>
        </div>
      </div>

      <IndexingStatusBar
        workspaceId={workspaceId}
        repoId={repoId}
        branch={activeBranch}
        onOpenFile={handleOpenFile}
      />

      {syncNotice && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-200">
          {syncNotice}
        </div>
      )}

      {combinedError && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {combinedError}
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap border-b border-slate-800 gap-4">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`pb-2.5 text-sm font-medium border-b-2 transition-colors ${
              activeTab === tab.id
                ? 'border-indigo-500 text-indigo-300'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'explorer' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-1.5 text-xs font-mono text-slate-400">
            <button
              type="button"
              onClick={() => setCurrentPath('')}
              className="hover:text-indigo-300 text-indigo-400"
            >
              root
            </button>
            {pathSegments.map((seg, idx) => {
              const target = pathSegments.slice(0, idx + 1).join('/');
              return (
                <span key={target} className="flex items-center gap-1.5">
                  <span>/</span>
                  <button
                    type="button"
                    onClick={() => setCurrentPath(target)}
                    className="hover:text-indigo-300 text-slate-200"
                  >
                    {seg}
                  </button>
                </span>
              );
            })}
          </div>

          {contentsStatus === 'loading' ? (
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 text-sm text-slate-400">
              Loading repository contents...
            </div>
          ) : contents?.isEmptyRepository ? (
            <div className="rounded-xl border border-dashed border-slate-800 bg-slate-900/40 p-8 text-center text-sm text-slate-400">
              This repository is currently empty.
            </div>
          ) : contents?.type === 'dir' ? (
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 divide-y divide-slate-800">
              {contents.entries.length === 0 ? (
                <div className="p-6 text-sm text-slate-400">Directory is empty.</div>
              ) : (
                contents.entries.map((entry) => (
                  <button
                    key={entry.path}
                    type="button"
                    onClick={() => setCurrentPath(entry.path)}
                    className="w-full px-4 py-2.5 flex items-center justify-between text-left hover:bg-slate-800/60 transition-colors"
                  >
                    <span className="flex items-center gap-2.5 text-sm text-slate-200">
                      {entry.type === 'dir' ? (
                        <Folder className="h-4 w-4 text-indigo-400" />
                      ) : (
                        <FileCode2 className="h-4 w-4 text-slate-400" />
                      )}
                      <span className="font-mono">{entry.name}</span>
                    </span>
                    <span className="text-xs text-slate-500 font-mono">
                      {entry.type === 'file' ? `${entry.size} B` : 'dir'}
                    </span>
                  </button>
                ))
              )}
            </div>
          ) : contents?.type === 'file' ? (
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 overflow-hidden">
              <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5 text-xs text-slate-300 font-mono">
                <span>{contents.path}</span>
                <span>
                  {contents.size} bytes
                  {contents.lineCount ? ` • ${contents.lineCount} lines` : ''}
                </span>
              </div>
              {contents.isBinary ? (
                <div className="p-6 text-sm text-amber-300">
                  Binary file detected — inline preview is disabled for safety.
                </div>
              ) : contents.isTooLarge ? (
                <div className="p-6 text-sm text-amber-300">
                  File exceeds inline viewer limit (512 KB).
                </div>
              ) : (
                <pre className="overflow-x-auto p-4 text-xs font-mono text-slate-200 leading-relaxed">
                  {contents.content}
                </pre>
              )}
            </div>
          ) : null}
        </div>
      )}

      {activeTab === 'commits' && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 divide-y divide-slate-800">
          {commitsStatus === 'loading' ? (
            <div className="p-6 text-sm text-slate-400">Loading commit history...</div>
          ) : commitsEmptyRepo || commits.length === 0 ? (
            <div className="p-6 text-sm text-slate-400">
              No commits found on branch <span className="font-mono">{activeBranch}</span>.
            </div>
          ) : (
            commits.map((commit) => (
              <div key={commit.sha} className="p-4 flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-100">
                    {commit.message.split('\n')[0]}
                  </p>
                  <p className="mt-1 text-xs text-slate-400">
                    {commit.authorName} •{' '}
                    {commit.date ? new Date(commit.date).toLocaleString() : 'Unknown date'}
                  </p>
                </div>
                <span className="inline-flex items-center gap-1 rounded bg-slate-800 px-2.5 py-1 font-mono text-xs text-indigo-300 shrink-0">
                  <GitCommit className="h-3.5 w-3.5" />
                  {commit.shortSha}
                </span>
              </div>
            ))
          )}
        </div>
      )}

      {activeTab === 'pulls' && (
        <RepoPullRequestsPanel workspaceId={workspaceId} repoId={repoId} />
      )}

      {activeTab === 'dependencies' && (
        <RepoDependenciesPanel
          workspaceId={workspaceId}
          repoId={repoId}
          branch={activeBranch}
        />
      )}

      {activeTab === 'impact' && (
        <RepoImpactPanel
          workspaceId={workspaceId}
          repoId={repoId}
          branch={activeBranch}
          onOpenFile={handleOpenFile}
        />
      )}

      {activeTab === 'analytics' && (
        <RepoAnalyticsPanel
          workspaceId={workspaceId}
          repoId={repoId}
          branch={activeBranch}
        />
      )}

      {activeTab === 'chat' && (
        <RepoChatPanel
          workspaceId={workspaceId}
          repoId={repoId}
          branch={activeBranch}
          onOpenFile={handleOpenFile}
        />
      )}

      {activeTab === 'review' && (
        <RepoReviewPanel
          workspaceId={workspaceId}
          repoId={repoId}
          branch={activeBranch}
          onOpenFile={handleOpenFile}
        />
      )}

      {activeTab === 'debug' && (
        <RepoDebugPanel
          workspaceId={workspaceId}
          repoId={repoId}
          branch={activeBranch}
          onOpenFile={handleOpenFile}
        />
      )}

      {activeTab === 'docs' && (
        <RepoDocsTestsPanel workspaceId={workspaceId} repoId={repoId} branch={activeBranch} />
      )}
    </div>
  );
}
