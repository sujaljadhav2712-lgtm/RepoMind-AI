import {
  createCollaborationComment,
  deleteCollaborationComment,
  listCollaborationComments,
  updateCollaborationComment,
} from '../services/collaboration.service.js';
import {
  getRepoPullRequestDetails,
  listRepoPrReviewHistory,
  listRepoPullRequests,
  publishAiFindingToGitHub,
  publishGitHubPrReview,
  queueAutomatedPrReview,
  runAutomatedPrReview,
  updatePrFindingResolution,
} from '../services/pullRequest.service.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

function parsePullNumber(raw) {
  const num = Number.parseInt(raw, 10);
  if (!Number.isInteger(num) || num <= 0) {
    throw new AppError('Invalid pull request number', 400, 'INVALID_IDENTIFIER');
  }
  return num;
}

export function createPullRequestController(deps = {}) {
  const { githubService, aiProvider, enqueueAnalysisJob } = deps;

  const listPulls = asyncHandler(async (req, res) => {
    const result = await listRepoPullRequests(
      {
        workspaceId: req.workspace._id,
        repoId: req.params.repoId,
        userId: req.user.id,
        query: req.query,
      },
      { githubService }
    );
    res.status(200).json({ success: true, data: result });
  });

  const getPull = asyncHandler(async (req, res) => {
    const pullNumber = parsePullNumber(req.params.pullNumber);
    const result = await getRepoPullRequestDetails(
      {
        workspaceId: req.workspace._id,
        repoId: req.params.repoId,
        pullNumber,
        userId: req.user.id,
      },
      { githubService }
    );
    res.status(200).json({ success: true, data: result });
  });

  const listAiReviews = asyncHandler(async (req, res) => {
    const pullNumber = parsePullNumber(req.params.pullNumber);
    const reviews = await listRepoPrReviewHistory({
      workspaceId: req.workspace._id,
      repoId: req.params.repoId,
      pullNumber,
    });
    res.status(200).json({ success: true, data: { reviews } });
  });

  const triggerAiReview = asyncHandler(async (req, res) => {
    const pullNumber = parsePullNumber(req.params.pullNumber);
    const payload = {
      workspaceId: req.workspace._id,
      repoId: req.params.repoId,
      pullNumber,
      userId: req.user.id,
    };

    if (req.body?.async === true) {
      const queued = await queueAutomatedPrReview(payload, { enqueueAnalysisJob });
      return res.status(202).json({ success: true, data: queued });
    }

    const review = await runAutomatedPrReview(payload, { githubService, aiProvider });
    return res.status(201).json({ success: true, data: { review } });
  });

  const updateFinding = asyncHandler(async (req, res) => {
    const pullNumber = parsePullNumber(req.params.pullNumber);
    const review = await updatePrFindingResolution({
      workspaceId: req.workspace._id,
      repoId: req.params.repoId,
      pullNumber,
      reviewId: req.params.reviewId,
      findingId: req.params.findingId,
      resolutionStatus: req.body.resolutionStatus,
      userId: req.user.id,
    });
    res.status(200).json({ success: true, data: { review } });
  });

  const publishFinding = asyncHandler(async (req, res) => {
    const pullNumber = parsePullNumber(req.params.pullNumber);
    const result = await publishAiFindingToGitHub(
      {
        workspaceId: req.workspace._id,
        repoId: req.params.repoId,
        pullNumber,
        reviewId: req.params.reviewId,
        findingId: req.params.findingId,
        userId: req.user.id,
        customBody: req.body?.body || '',
      },
      { githubService }
    );
    res.status(201).json({ success: true, data: result });
  });

  const submitGitHubReview = asyncHandler(async (req, res) => {
    const pullNumber = parsePullNumber(req.params.pullNumber);
    const review = await publishGitHubPrReview(
      {
        workspaceId: req.workspace._id,
        repoId: req.params.repoId,
        pullNumber,
        userId: req.user.id,
        event: req.body.event,
        body: req.body.body || '',
        commitId: req.body.commitId,
        reviewId: req.body.reviewId || null,
      },
      { githubService }
    );
    res.status(201).json({ success: true, data: { review } });
  });

  const listComments = asyncHandler(async (req, res) => {
    const result = await listCollaborationComments({
      workspaceId: req.workspace._id,
      repoId: req.params.repoId,
      targetType: req.query.targetType,
      pullNumber: req.query.pullNumber,
      prReviewId: req.query.prReviewId,
      findingId: req.query.findingId,
      query: req.query,
    });
    res.status(200).json({
      success: true,
      data: { comments: result.items, pagination: result.pagination },
    });
  });

  const createComment = asyncHandler(async (req, res) => {
    const comment = await createCollaborationComment({
      workspaceId: req.workspace._id,
      repoId: req.params.repoId,
      userId: req.user.id,
      targetType: req.body.targetType || 'repository',
      pullNumber: req.body.pullNumber,
      prReviewId: req.body.prReviewId,
      findingId: req.body.findingId,
      body: req.body.body,
    });
    res.status(201).json({ success: true, data: { comment } });
  });

  const editComment = asyncHandler(async (req, res) => {
    const comment = await updateCollaborationComment({
      workspaceId: req.workspace._id,
      repoId: req.params.repoId,
      commentId: req.params.commentId,
      userId: req.user.id,
      role: req.workspaceMembership.role,
      body: req.body.body,
      status: req.body.status,
    });
    res.status(200).json({ success: true, data: { comment } });
  });

  const removeComment = asyncHandler(async (req, res) => {
    await deleteCollaborationComment({
      workspaceId: req.workspace._id,
      repoId: req.params.repoId,
      commentId: req.params.commentId,
      userId: req.user.id,
      role: req.workspaceMembership.role,
    });
    res.status(200).json({ success: true, data: { message: 'Comment deleted' } });
  });

  return {
    listPulls,
    getPull,
    listAiReviews,
    triggerAiReview,
    updateFinding,
    publishFinding,
    submitGitHubReview,
    listComments,
    createComment,
    editComment,
    removeComment,
  };
}
