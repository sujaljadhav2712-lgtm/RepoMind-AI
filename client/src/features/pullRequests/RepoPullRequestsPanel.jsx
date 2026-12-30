import { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import {
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  GitPullRequest,
  MessageSquare,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { StatusBadge } from '../../components/ui/StatusBadge.jsx';
import {
  addRepoComment,
  clearPrMessages,
  clearSelectedPr,
  fetchPullRequestDetails,
  fetchPullRequests,
  fetchRepoComments,
  publishPrFindingToGitHub,
  removeRepoComment,
  submitGitHubPrReview,
  triggerAiPrReview,
  updatePrFindingStatus,
  updateRepoComment,
} from './pullRequestSlice.js';

const SEVERITY_BADGES = {
  critical: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
  high: 'bg-orange-500/20 text-orange-300 border-orange-500/40',
  medium: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
  low: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
  info: 'bg-slate-700/40 text-slate-300 border-slate-600/40',
};

const VERIFICATION_BADGES = {
  verified_diff: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  verified_ast: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
  ai_inferred: 'bg-amber-500/15 text-amber-200 border-amber-500/30',
};

export function RepoPullRequestsPanel({ workspaceId, repoId }) {
  const dispatch = useDispatch();
  const { user } = useSelector((state) => state.auth);
  const {
    list,
    stateFilter,
    page,
    loadingList,
    selectedPr,
    prFiles,
    githubReviews,
    aiReviews,
    loadingDetails,
    runningAiReview,
    publishing,
    comments,
    error,
    notice,
  } = useSelector((state) => state.pullRequests);

  const [reviewEvent, setReviewEvent] = useState('COMMENT');
  const [reviewBody, setReviewBody] = useState('');
  const [commentText, setCommentText] = useState('');
  const [expandedFile, setExpandedFile] = useState(null);

  useEffect(() => {
    dispatch(fetchPullRequests({ workspaceId, repoId, state: 'open', page: 1 }));
    return () => {
      dispatch(clearSelectedPr());
      dispatch(clearPrMessages());
    };
  }, [dispatch, workspaceId, repoId]);

  useEffect(() => {
    if (selectedPr?.number) {
      dispatch(
        fetchRepoComments({ workspaceId, repoId, targetType: 'pr', pullNumber: selectedPr.number })
      );
    }
  }, [dispatch, workspaceId, repoId, selectedPr?.number]);

  const handleFilterChange = (nextState) => {
    dispatch(fetchPullRequests({ workspaceId, repoId, state: nextState, page: 1 }));
  };

  const handleSelectPr = (pullNumber) => {
    setExpandedFile(null);
    dispatch(fetchPullRequestDetails({ workspaceId, repoId, pullNumber }));
  };

  const handleRunAiReview = () => {
    if (!selectedPr?.number) return;
    dispatch(triggerAiPrReview({ workspaceId, repoId, pullNumber: selectedPr.number }));
  };

  const handlePublishFinding = (reviewId, findingId) => {
    if (!selectedPr?.number) return;
    dispatch(
      publishPrFindingToGitHub({
        workspaceId,
        repoId,
        pullNumber: selectedPr.number,
        reviewId,
        findingId,
      })
    );
  };

  const handleFindingStatus = (reviewId, findingId, resolutionStatus) => {
    if (!selectedPr?.number) return;
    dispatch(
      updatePrFindingStatus({
        workspaceId,
        repoId,
        pullNumber: selectedPr.number,
        reviewId,
        findingId,
        resolutionStatus,
      })
    );
  };

  const handleSubmitGitHubReview = async (e) => {
    e.preventDefault();
    if (!selectedPr?.number) return;
    const res = await dispatch(
      submitGitHubPrReview({
        workspaceId,
        repoId,
        pullNumber: selectedPr.number,
        event: reviewEvent,
        body: reviewBody,
        commitId: selectedPr.headSha,
        reviewId: aiReviews[0]?._id || null,
      })
    );
    if (submitGitHubPrReview.fulfilled.match(res)) {
      setReviewBody('');
    }
  };

  const handleAddComment = async (e) => {
    e.preventDefault();
    if (!commentText.trim() || !selectedPr?.number) return;
    const res = await dispatch(
      addRepoComment({
        workspaceId,
        repoId,
        targetType: 'pr',
        pullNumber: selectedPr.number,
        body: commentText.trim(),
      })
    );
    if (addRepoComment.fulfilled.match(res)) {
      setCommentText('');
    }
  };

  const latestAiReview = aiReviews[0] || null;

  return (
    <div className="space-y-6">
      {notice && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
          {error}
        </div>
      )}

      {!selectedPr ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <GitPullRequest className="h-4 w-4 text-indigo-400" />
              GitHub Pull Requests
            </h2>
            <div className="flex gap-2">
              {['open', 'closed', 'all'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => handleFilterChange(st)}
                  className={`rounded-full border px-3 py-1 text-xs capitalize ${
                    stateFilter === st
                      ? 'border-indigo-500 bg-indigo-600/20 text-indigo-200'
                      : 'border-slate-700 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {loadingList ? (
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 text-sm text-slate-400">
              Loading pull requests from GitHub...
            </div>
          ) : list.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-800 bg-slate-900/30 p-8 text-center text-sm text-slate-400">
              No {stateFilter === 'all' ? '' : stateFilter} pull requests found.
            </div>
          ) : (
            <div className="divide-y divide-slate-800 rounded-xl border border-slate-800 bg-slate-900/60">
              {list.map((pr) => (
                <button
                  key={pr.number}
                  type="button"
                  onClick={() => handleSelectPr(pr.number)}
                  className="w-full p-4 text-left hover:bg-slate-800/40 transition-colors flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs text-indigo-400">#{pr.number}</span>
                      <span className="text-sm font-medium text-white truncate">{pr.title}</span>
                    </div>
                    <p className="text-xs text-slate-400 font-mono">
                      @{pr.authorLogin} • {pr.headBranch} → {pr.baseBranch}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 text-xs shrink-0">
                    {pr.aiReview && (
                      <span className="rounded bg-indigo-500/15 border border-indigo-500/30 px-2 py-0.5 text-indigo-300">
                        AI: {pr.aiReview.findingCount} finding(s)
                      </span>
                    )}
                    <StatusBadge
                      status={pr.merged ? 'connected' : pr.state === 'open' ? 'loading' : 'unconfigured'}
                      label={pr.merged ? 'merged' : pr.state}
                    />
                  </div>
                </button>
              ))}
            </div>
          )}

          {list.length > 0 && (
            <div className="flex justify-end gap-2 text-xs">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() =>
                  dispatch(fetchPullRequests({ workspaceId, repoId, state: stateFilter, page: page - 1 }))
                }
                className="rounded border border-slate-700 px-3 py-1 text-slate-300 disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={list.length < 20}
                onClick={() =>
                  dispatch(fetchPullRequests({ workspaceId, repoId, state: stateFilter, page: page + 1 }))
                }
                className="rounded border border-slate-700 px-3 py-1 text-slate-300 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => dispatch(clearSelectedPr())}
                className="inline-flex items-center gap-1 text-xs text-indigo-400 hover:text-indigo-300"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to Pull Requests
              </button>
              <h2 className="text-lg font-bold text-white">
                #{selectedPr.number} {selectedPr.title}
              </h2>
              <p className="text-xs text-slate-400 font-mono">
                @{selectedPr.authorLogin} • {selectedPr.headBranch} → {selectedPr.baseBranch} • +
                {selectedPr.additions} / -{selectedPr.deletions} ({selectedPr.changedFiles} file(s))
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {selectedPr.htmlUrl && (
                <a
                  href={selectedPr.htmlUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
                >
                  Open on GitHub <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
              <button
                type="button"
                disabled={runningAiReview}
                onClick={handleRunAiReview}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {runningAiReview ? 'Analyzing PR...' : 'Run AI PR Review'}
              </button>
            </div>
          </div>

          {loadingDetails ? (
            <p className="text-sm text-slate-400">Loading PR diff and review history...</p>
          ) : (
            <>
              {/* AI Review Findings (never auto-published) */}
              <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-white">AI PR Review Findings</h3>
                    <p className="text-xs text-slate-400">
                      Findings are never posted to GitHub automatically. Inspect and publish
                      explicitly.
                    </p>
                  </div>
                  {latestAiReview && (
                    <span className="text-[11px] font-mono text-slate-400">
                      {latestAiReview.findings?.length || 0} finding(s) •{' '}
                      {latestAiReview.duplicateSkippedCount || 0} duplicate(s) skipped
                    </span>
                  )}
                </div>

                {!latestAiReview ? (
                  <p className="text-xs text-slate-400">
                    No AI review run yet for this pull request.
                  </p>
                ) : (
                  <div className="space-y-3">
                    <p className="text-xs text-slate-300">{latestAiReview.summary}</p>
                    {latestAiReview.findings?.map((f) => (
                      <article
                        key={f._id}
                        className="rounded-lg border border-slate-800 bg-slate-950/70 p-4 space-y-2 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-white">{f.title}</span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className={`rounded-full border px-2 py-0.5 capitalize ${SEVERITY_BADGES[f.severity] || SEVERITY_BADGES.medium}`}>
                              {f.severity}
                            </span>
                            <span className="rounded bg-slate-800 px-2 py-0.5 text-slate-300">
                              {f.category}
                            </span>
                            <span className={`rounded border px-2 py-0.5 text-[11px] ${VERIFICATION_BADGES[f.verificationStatus] || VERIFICATION_BADGES.ai_inferred}`}>
                              {f.verificationStatus}
                            </span>
                          </div>
                        </div>
                        <p className="font-mono text-[11px] text-indigo-300">
                          {f.filePath}:{f.startLine}-{f.endLine}
                        </p>
                        <p className="text-slate-300">{f.explanation}</p>
                        {f.recommendation && (
                          <p className="text-emerald-300">Recommendation: {f.recommendation}</p>
                        )}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
                          <div className="flex items-center gap-2">
                            <select
                              aria-label={`Resolution status for ${f.title}`}
                              value={f.resolutionStatus}
                              onChange={(e) =>
                                handleFindingStatus(latestAiReview._id, f._id, e.target.value)
                              }
                              className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-200"
                            >
                              <option value="open">open</option>
                              <option value="resolved">resolved</option>
                              <option value="dismissed">dismissed</option>
                            </select>
                          </div>
                          {f.publishedToGitHub ? (
                            <span className="inline-flex items-center gap-1 text-emerald-300">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Published to GitHub
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={publishing}
                              onClick={() => handlePublishFinding(latestAiReview._id, f._id)}
                              className="inline-flex items-center gap-1 rounded border border-indigo-500/40 bg-indigo-600/20 px-2.5 py-1 text-[11px] font-medium text-indigo-200 hover:bg-indigo-600/30 disabled:opacity-50"
                            >
                              <Send className="h-3 w-3" />
                              Publish to GitHub
                            </button>
                          )}
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>

              {/* Changed Files & Diff Viewer */}
              <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-3">
                <h3 className="text-sm font-semibold text-white">
                  Changed Files ({prFiles.length})
                </h3>
                <div className="space-y-2">
                  {prFiles.map((file) => (
                    <div
                      key={file.filePath}
                      className="rounded-lg border border-slate-800 bg-slate-950/60 overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedFile(expandedFile === file.filePath ? null : file.filePath)
                        }
                        className="w-full px-3.5 py-2 flex items-center justify-between gap-2 text-xs hover:bg-slate-800/40"
                      >
                        <span className="font-mono text-slate-200 truncate">{file.filePath}</span>
                        <span className="font-mono shrink-0 text-slate-400">
                          <span className="text-emerald-400">+{file.additions}</span>{' '}
                          <span className="text-rose-400">-{file.deletions}</span> ({file.status})
                        </span>
                      </button>
                      {expandedFile === file.filePath && file.patch && (
                        <pre className="border-t border-slate-800 p-3 overflow-x-auto text-[11px] font-mono leading-relaxed">
                          {file.patch.split('\n').map((line, i) => (
                            <div
                              key={i}
                              className={
                                line.startsWith('+') && !line.startsWith('+++')
                                  ? 'bg-emerald-500/10 text-emerald-200'
                                  : line.startsWith('-') && !line.startsWith('---')
                                    ? 'bg-rose-500/10 text-rose-200'
                                    : line.startsWith('@@')
                                      ? 'text-indigo-300'
                                      : 'text-slate-400'
                              }
                            >
                              {line}
                            </div>
                          ))}
                        </pre>
                      )}
                    </div>
                  ))}
                </div>
              </section>

              <div className="grid gap-6 lg:grid-cols-2">
                {/* Explicit GitHub Review Submission */}
                <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-3">
                  <h3 className="text-sm font-semibold text-white">Submit Review to GitHub</h3>
                  <form onSubmit={handleSubmitGitHubReview} className="space-y-3">
                    <select
                      aria-label="GitHub review action"
                      value={reviewEvent}
                      onChange={(e) => setReviewEvent(e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100"
                    >
                      <option value="COMMENT">Comment</option>
                      <option value="APPROVE">Approve</option>
                      <option value="REQUEST_CHANGES">Request Changes</option>
                    </select>
                    <textarea
                      rows={3}
                      value={reviewBody}
                      onChange={(e) => setReviewBody(e.target.value)}
                      placeholder="Write your GitHub review summary..."
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 p-2.5 text-xs text-slate-100"
                    />
                    <button
                      type="submit"
                      disabled={publishing}
                      className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
                    >
                      {publishing ? 'Submitting...' : 'Submit GitHub Review'}
                    </button>
                  </form>

                  {githubReviews.length > 0 && (
                    <div className="pt-3 border-t border-slate-800 space-y-2">
                      <p className="text-xs font-medium text-slate-400">GitHub Review History</p>
                      {githubReviews.map((r, i) => (
                        <div key={r.id || i} className="rounded bg-slate-950 p-2.5 text-xs space-y-1">
                          <div className="flex justify-between">
                            <span className="font-mono text-slate-200">{r.userLogin}</span>
                            <span className="text-indigo-300">{r.state}</span>
                          </div>
                          {r.body && <p className="text-slate-400">{r.body}</p>}
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* Workspace Collaboration Thread */}
                <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-3">
                  <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                    <MessageSquare className="h-4 w-4 text-indigo-400" />
                    Workspace Discussion (supports @mentions)
                  </h3>

                  <div className="max-h-56 overflow-y-auto space-y-2">
                    {comments.length === 0 ? (
                      <p className="text-xs text-slate-400">No workspace comments yet.</p>
                    ) : (
                      comments.map((c) => (
                        <div key={c._id} className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-xs space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-slate-200">{c.authorName}</span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  dispatch(
                                    updateRepoComment({
                                      workspaceId,
                                      repoId,
                                      commentId: c._id,
                                      status: c.status === 'resolved' ? 'open' : 'resolved',
                                    })
                                  )
                                }
                                className={`rounded px-1.5 py-0.5 text-[10px] ${
                                  c.status === 'resolved'
                                    ? 'bg-emerald-500/20 text-emerald-300'
                                    : 'bg-slate-800 text-slate-400'
                                }`}
                              >
                                {c.status}
                              </button>
                              {c.authorId === user?._id && (
                                <button
                                  type="button"
                                  aria-label="Delete comment"
                                  onClick={() =>
                                    dispatch(removeRepoComment({ workspaceId, repoId, commentId: c._id }))
                                  }
                                  className="text-slate-500 hover:text-rose-400"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          </div>
                          <p className="text-slate-300">{c.body}</p>
                        </div>
                      ))
                    )}
                  </div>

                  <form onSubmit={handleAddComment} className="flex gap-2">
                    <input
                      type="text"
                      value={commentText}
                      onChange={(e) => setCommentText(e.target.value)}
                      placeholder="Add comment (mention @name to notify)..."
                      className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100"
                    />
                    <button
                      type="submit"
                      className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
                    >
                      Post
                    </button>
                  </form>
                </section>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
