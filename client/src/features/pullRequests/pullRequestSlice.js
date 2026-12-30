import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { apiClient, extractApiError } from '../../services/apiClient.js';

export const fetchPullRequests = createAsyncThunk(
  'pullRequests/fetchList',
  async ({ workspaceId, repoId, state = 'open', page = 1 }, { rejectWithValue }) => {
    try {
      const res = await apiClient.get(
        `/workspaces/${workspaceId}/repositories/${repoId}/pulls`,
        { params: { state, page, limit: 20 } }
      );
      return res.data.data;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const fetchPullRequestDetails = createAsyncThunk(
  'pullRequests/fetchDetails',
  async ({ workspaceId, repoId, pullNumber }, { rejectWithValue }) => {
    try {
      const res = await apiClient.get(
        `/workspaces/${workspaceId}/repositories/${repoId}/pulls/${pullNumber}`
      );
      return res.data.data;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const triggerAiPrReview = createAsyncThunk(
  'pullRequests/triggerAiReview',
  async ({ workspaceId, repoId, pullNumber, runAsync = false }, { rejectWithValue }) => {
    try {
      const res = await apiClient.post(
        `/workspaces/${workspaceId}/repositories/${repoId}/pulls/${pullNumber}/reviews/ai`,
        { async: runAsync }
      );
      return res.data.data.review;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const updatePrFindingStatus = createAsyncThunk(
  'pullRequests/updateFindingStatus',
  async (
    { workspaceId, repoId, pullNumber, reviewId, findingId, resolutionStatus },
    { rejectWithValue }
  ) => {
    try {
      const res = await apiClient.patch(
        `/workspaces/${workspaceId}/repositories/${repoId}/pulls/${pullNumber}/reviews/ai/${reviewId}/findings/${findingId}`,
        { resolutionStatus }
      );
      return res.data.data.review;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const publishPrFindingToGitHub = createAsyncThunk(
  'pullRequests/publishFinding',
  async (
    { workspaceId, repoId, pullNumber, reviewId, findingId, body },
    { rejectWithValue }
  ) => {
    try {
      const res = await apiClient.post(
        `/workspaces/${workspaceId}/repositories/${repoId}/pulls/${pullNumber}/reviews/ai/${reviewId}/findings/${findingId}/publish`,
        { body }
      );
      return res.data.data.review;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const submitGitHubPrReview = createAsyncThunk(
  'pullRequests/submitGitHubReview',
  async (
    { workspaceId, repoId, pullNumber, event, body, commitId, reviewId },
    { rejectWithValue }
  ) => {
    try {
      const res = await apiClient.post(
        `/workspaces/${workspaceId}/repositories/${repoId}/pulls/${pullNumber}/reviews/github`,
        { event, body, commitId, reviewId }
      );
      return res.data.data.review;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const fetchRepoComments = createAsyncThunk(
  'pullRequests/fetchComments',
  async ({ workspaceId, repoId, targetType, pullNumber }, { rejectWithValue }) => {
    try {
      const res = await apiClient.get(
        `/workspaces/${workspaceId}/repositories/${repoId}/comments`,
        {
          params: {
            ...(targetType ? { targetType } : {}),
            ...(pullNumber ? { pullNumber } : {}),
          },
        }
      );
      return res.data.data.comments;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const addRepoComment = createAsyncThunk(
  'pullRequests/addComment',
  async (
    { workspaceId, repoId, targetType, pullNumber, prReviewId, findingId, body },
    { rejectWithValue }
  ) => {
    try {
      const res = await apiClient.post(
        `/workspaces/${workspaceId}/repositories/${repoId}/comments`,
        { targetType, pullNumber, prReviewId, findingId, body }
      );
      return res.data.data.comment;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const updateRepoComment = createAsyncThunk(
  'pullRequests/updateComment',
  async ({ workspaceId, repoId, commentId, body, status }, { rejectWithValue }) => {
    try {
      const res = await apiClient.patch(
        `/workspaces/${workspaceId}/repositories/${repoId}/comments/${commentId}`,
        { ...(body !== undefined ? { body } : {}), ...(status !== undefined ? { status } : {}) }
      );
      return res.data.data.comment;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const removeRepoComment = createAsyncThunk(
  'pullRequests/removeComment',
  async ({ workspaceId, repoId, commentId }, { rejectWithValue }) => {
    try {
      await apiClient.delete(
        `/workspaces/${workspaceId}/repositories/${repoId}/comments/${commentId}`
      );
      return commentId;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

const initialState = {
  list: [],
  stateFilter: 'open',
  page: 1,
  loadingList: false,

  selectedPr: null,
  prFiles: [],
  githubReviews: [],
  aiReviews: [],
  loadingDetails: false,
  runningAiReview: false,
  publishing: false,

  comments: [],
  loadingComments: false,

  error: null,
  notice: null,
};

function upsertReview(list, updated) {
  if (!updated?._id) return list;
  const idx = list.findIndex((r) => r._id === updated._id);
  if (idx === -1) return [updated, ...list];
  const copy = [...list];
  copy[idx] = updated;
  return copy;
}

const pullRequestSlice = createSlice({
  name: 'pullRequests',
  initialState,
  reducers: {
    clearPrMessages(state) {
      state.error = null;
      state.notice = null;
    },
    clearSelectedPr(state) {
      state.selectedPr = null;
      state.prFiles = [];
      state.githubReviews = [];
      state.aiReviews = [];
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchPullRequests.pending, (state) => {
        state.loadingList = true;
        state.error = null;
      })
      .addCase(fetchPullRequests.fulfilled, (state, action) => {
        state.loadingList = false;
        state.list = action.payload?.pullRequests || [];
        state.stateFilter = action.payload?.state || 'open';
        state.page = action.payload?.page || 1;
      })
      .addCase(fetchPullRequests.rejected, (state, action) => {
        state.loadingList = false;
        state.error = action.payload;
      })
      .addCase(fetchPullRequestDetails.pending, (state) => {
        state.loadingDetails = true;
        state.error = null;
      })
      .addCase(fetchPullRequestDetails.fulfilled, (state, action) => {
        state.loadingDetails = false;
        state.selectedPr = action.payload?.pullRequest || null;
        state.prFiles = action.payload?.files || [];
        state.githubReviews = action.payload?.githubReviews || [];
        state.aiReviews = action.payload?.aiReviews || [];
      })
      .addCase(fetchPullRequestDetails.rejected, (state, action) => {
        state.loadingDetails = false;
        state.error = action.payload;
      })
      .addCase(triggerAiPrReview.pending, (state) => {
        state.runningAiReview = true;
        state.error = null;
        state.notice = null;
      })
      .addCase(triggerAiPrReview.fulfilled, (state, action) => {
        state.runningAiReview = false;
        state.aiReviews = upsertReview(state.aiReviews, action.payload);
        state.notice = 'AI PR review completed. Inspect findings before publishing to GitHub.';
      })
      .addCase(triggerAiPrReview.rejected, (state, action) => {
        state.runningAiReview = false;
        state.error = action.payload;
      })
      .addCase(updatePrFindingStatus.fulfilled, (state, action) => {
        state.aiReviews = upsertReview(state.aiReviews, action.payload);
      })
      .addCase(updatePrFindingStatus.rejected, (state, action) => {
        state.error = action.payload;
      })
      .addCase(publishPrFindingToGitHub.pending, (state) => {
        state.publishing = true;
        state.error = null;
        state.notice = null;
      })
      .addCase(publishPrFindingToGitHub.fulfilled, (state, action) => {
        state.publishing = false;
        state.aiReviews = upsertReview(state.aiReviews, action.payload);
        state.notice = 'Finding published to GitHub PR comment.';
      })
      .addCase(publishPrFindingToGitHub.rejected, (state, action) => {
        state.publishing = false;
        state.error = action.payload;
      })
      .addCase(submitGitHubPrReview.pending, (state) => {
        state.publishing = true;
        state.error = null;
        state.notice = null;
      })
      .addCase(submitGitHubPrReview.fulfilled, (state, action) => {
        state.publishing = false;
        if (action.payload) {
          state.githubReviews.unshift({
            ...action.payload,
            userLogin: 'You',
          });
        }
        state.notice = 'Review submitted to GitHub successfully.';
      })
      .addCase(submitGitHubPrReview.rejected, (state, action) => {
        state.publishing = false;
        state.error = action.payload;
      })
      .addCase(fetchRepoComments.pending, (state) => {
        state.loadingComments = true;
      })
      .addCase(fetchRepoComments.fulfilled, (state, action) => {
        state.loadingComments = false;
        state.comments = action.payload || [];
      })
      .addCase(fetchRepoComments.rejected, (state, action) => {
        state.loadingComments = false;
        state.error = action.payload;
      })
      .addCase(addRepoComment.fulfilled, (state, action) => {
        if (action.payload) state.comments.push(action.payload);
      })
      .addCase(addRepoComment.rejected, (state, action) => {
        state.error = action.payload;
      })
      .addCase(updateRepoComment.fulfilled, (state, action) => {
        const updated = action.payload;
        if (!updated) return;
        const idx = state.comments.findIndex((c) => c._id === updated._id);
        if (idx !== -1) state.comments[idx] = updated;
      })
      .addCase(removeRepoComment.fulfilled, (state, action) => {
        state.comments = state.comments.filter((c) => c._id !== action.payload);
      });
  },
});

export const { clearPrMessages, clearSelectedPr } = pullRequestSlice.actions;
export default pullRequestSlice.reducer;
