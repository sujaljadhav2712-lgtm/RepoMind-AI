import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { apiClient, extractApiError } from '../../services/apiClient.js';

export const fetchIndexingStatus = createAsyncThunk(
  'intelligence/fetchIndexingStatus',
  async ({ workspaceId, repoId }, { rejectWithValue }) => {
    try {
      const res = await apiClient.get(
        `/workspaces/${workspaceId}/repositories/${repoId}/index/status`
      );
      return res.data.data;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const startRepoIndexing = createAsyncThunk(
  'intelligence/startIndexing',
  async ({ workspaceId, repoId, branch, mode = 'incremental' }, { rejectWithValue }) => {
    try {
      const res = await apiClient.post(
        `/workspaces/${workspaceId}/repositories/${repoId}/index`,
        { branch, mode }
      );
      return res.data.data;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const cancelRepoIndexing = createAsyncThunk(
  'intelligence/cancelIndexing',
  async ({ workspaceId, repoId }, { rejectWithValue }) => {
    try {
      const res = await apiClient.post(
        `/workspaces/${workspaceId}/repositories/${repoId}/index/cancel`
      );
      return res.data.data;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const runSemanticSearch = createAsyncThunk(
  'intelligence/semanticSearch',
  async ({ workspaceId, repoId, query, branch, limit = 6 }, { rejectWithValue }) => {
    try {
      const res = await apiClient.post(
        `/workspaces/${workspaceId}/repositories/${repoId}/search`,
        { query, branch, limit }
      );
      return res.data.data.results;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const fetchConversations = createAsyncThunk(
  'intelligence/fetchConversations',
  async ({ workspaceId, repoId }, { rejectWithValue }) => {
    try {
      const res = await apiClient.get(
        `/workspaces/${workspaceId}/repositories/${repoId}/conversations`
      );
      return res.data.data.conversations;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const createConversation = createAsyncThunk(
  'intelligence/createConversation',
  async ({ workspaceId, repoId, branch, message }, { rejectWithValue }) => {
    try {
      const res = await apiClient.post(
        `/workspaces/${workspaceId}/repositories/${repoId}/conversations`,
        { branch, message }
      );
      return res.data.data.conversation;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const fetchConversationById = createAsyncThunk(
  'intelligence/fetchConversationById',
  async ({ workspaceId, repoId, conversationId }, { rejectWithValue }) => {
    try {
      const res = await apiClient.get(
        `/workspaces/${workspaceId}/repositories/${repoId}/conversations/${conversationId}`
      );
      return res.data.data.conversation;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const sendChatMessage = createAsyncThunk(
  'intelligence/sendChatMessage',
  async ({ workspaceId, repoId, conversationId, message }, { rejectWithValue }) => {
    try {
      const res = await apiClient.post(
        `/workspaces/${workspaceId}/repositories/${repoId}/conversations/${conversationId}/messages`,
        { message }
      );
      return res.data.data.conversation;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const fetchCodeReviews = createAsyncThunk(
  'intelligence/fetchCodeReviews',
  async ({ workspaceId, repoId }, { rejectWithValue }) => {
    try {
      const res = await apiClient.get(
        `/workspaces/${workspaceId}/repositories/${repoId}/reviews`
      );
      return res.data.data.reviews;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const runRepoCodeReview = createAsyncThunk(
  'intelligence/runCodeReview',
  async ({ workspaceId, repoId, branch, targetPath, focus }, { rejectWithValue }) => {
    try {
      const res = await apiClient.post(
        `/workspaces/${workspaceId}/repositories/${repoId}/reviews`,
        { branch, targetPath, focus }
      );
      return res.data.data.review;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const fetchDebugSessions = createAsyncThunk(
  'intelligence/fetchDebugSessions',
  async ({ workspaceId, repoId }, { rejectWithValue }) => {
    try {
      const res = await apiClient.get(
        `/workspaces/${workspaceId}/repositories/${repoId}/debug-sessions`
      );
      return res.data.data.sessions;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const runDebugAnalysis = createAsyncThunk(
  'intelligence/runDebugAnalysis',
  async ({ workspaceId, repoId, branch, errorInput }, { rejectWithValue }) => {
    try {
      const res = await apiClient.post(
        `/workspaces/${workspaceId}/repositories/${repoId}/debug-sessions`,
        { branch, errorInput }
      );
      return res.data.data.session;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const fetchDocs = createAsyncThunk(
  'intelligence/fetchDocs',
  async ({ workspaceId, repoId }, { rejectWithValue }) => {
    try {
      const res = await apiClient.get(`/workspaces/${workspaceId}/repositories/${repoId}/docs`);
      return res.data.data.docs;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const generateRepoDocs = createAsyncThunk(
  'intelligence/generateDocs',
  async ({ workspaceId, repoId, branch, subType, targetPath }, { rejectWithValue }) => {
    try {
      const res = await apiClient.post(
        `/workspaces/${workspaceId}/repositories/${repoId}/docs/generate`,
        { branch, subType, targetPath }
      );
      return res.data.data.doc;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const fetchTestSuggestions = createAsyncThunk(
  'intelligence/fetchTestSuggestions',
  async ({ workspaceId, repoId }, { rejectWithValue }) => {
    try {
      const res = await apiClient.get(
        `/workspaces/${workspaceId}/repositories/${repoId}/test-suggestions`
      );
      return res.data.data.testSuggestions;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const generateRepoTests = createAsyncThunk(
  'intelligence/generateTests',
  async ({ workspaceId, repoId, branch, targetPath, framework }, { rejectWithValue }) => {
    try {
      const res = await apiClient.post(
        `/workspaces/${workspaceId}/repositories/${repoId}/test-suggestions`,
        { branch, targetPath, framework }
      );
      return res.data.data.testSuggestion;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

const initialState = {
  indexing: null,
  searchResults: [],
  conversations: [],
  activeConversation: null,
  reviews: [],
  debugSessions: [],
  docs: [],
  testSuggestions: [],
  loadingChat: false,
  loadingReview: false,
  loadingDebug: false,
  loadingArtifact: false,
  error: null,
};

const intelligenceSlice = createSlice({
  name: 'intelligence',
  initialState,
  reducers: {
    clearIntelError(state) {
      state.error = null;
    },
    applyIndexingSocketEvent(state, action) {
      const payload = action.payload || {};
      if (!state.indexing) {
        state.indexing = {};
      }
      if (payload.indexingStatus !== undefined) {
        state.indexing.indexingStatus = payload.indexingStatus;
      }
      if (payload.progress !== undefined) {
        state.indexing.indexingProgress = payload.progress;
      }
      if (payload.stage !== undefined) {
        state.indexing.indexingStage = payload.stage;
      }
      if (payload.indexingStats !== undefined) {
        state.indexing.indexingStats = payload.indexingStats;
      }
      if (payload.error !== undefined) {
        state.indexing.indexingError = payload.error;
      }
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchIndexingStatus.fulfilled, (state, action) => {
        state.indexing = action.payload;
      })
      .addCase(startRepoIndexing.fulfilled, (state, action) => {
        const repo = action.payload.repository;
        state.indexing = {
          ...(state.indexing || {}),
          indexingStatus: repo.indexingStatus,
          indexingProgress: repo.indexingProgress,
          indexingStage: repo.indexingStage,
          indexingError: null,
        };
      })
      .addCase(startRepoIndexing.rejected, (state, action) => {
        state.error = action.payload;
      })
      .addCase(cancelRepoIndexing.fulfilled, (state, action) => {
        const repo = action.payload.repository;
        state.indexing = {
          ...(state.indexing || {}),
          indexingStatus: repo.indexingStatus,
          indexingStage: repo.indexingStage,
        };
      })
      .addCase(runSemanticSearch.fulfilled, (state, action) => {
        state.searchResults = action.payload;
        state.error = null;
      })
      .addCase(runSemanticSearch.rejected, (state, action) => {
        state.searchResults = [];
        state.error = action.payload;
      })
      .addCase(fetchConversations.fulfilled, (state, action) => {
        state.conversations = action.payload;
      })
      .addCase(createConversation.pending, (state) => {
        state.loadingChat = true;
        state.error = null;
      })
      .addCase(createConversation.fulfilled, (state, action) => {
        state.loadingChat = false;
        state.activeConversation = action.payload;
        state.conversations.unshift({
          _id: action.payload._id,
          title: action.payload.title,
          branch: action.payload.branch,
          messageCount: action.payload.messages?.length || 0,
          updatedAt: action.payload.updatedAt,
        });
      })
      .addCase(createConversation.rejected, (state, action) => {
        state.loadingChat = false;
        state.error = action.payload;
      })
      .addCase(fetchConversationById.fulfilled, (state, action) => {
        state.activeConversation = action.payload;
      })
      .addCase(sendChatMessage.pending, (state) => {
        state.loadingChat = true;
        state.error = null;
      })
      .addCase(sendChatMessage.fulfilled, (state, action) => {
        state.loadingChat = false;
        state.activeConversation = action.payload;
      })
      .addCase(sendChatMessage.rejected, (state, action) => {
        state.loadingChat = false;
        state.error = action.payload;
      })
      .addCase(fetchCodeReviews.fulfilled, (state, action) => {
        state.reviews = action.payload;
      })
      .addCase(runRepoCodeReview.pending, (state) => {
        state.loadingReview = true;
        state.error = null;
      })
      .addCase(runRepoCodeReview.fulfilled, (state, action) => {
        state.loadingReview = false;
        state.reviews.unshift(action.payload);
      })
      .addCase(runRepoCodeReview.rejected, (state, action) => {
        state.loadingReview = false;
        state.error = action.payload;
      })
      .addCase(fetchDebugSessions.fulfilled, (state, action) => {
        state.debugSessions = action.payload;
      })
      .addCase(runDebugAnalysis.pending, (state) => {
        state.loadingDebug = true;
        state.error = null;
      })
      .addCase(runDebugAnalysis.fulfilled, (state, action) => {
        state.loadingDebug = false;
        state.debugSessions.unshift(action.payload);
      })
      .addCase(runDebugAnalysis.rejected, (state, action) => {
        state.loadingDebug = false;
        state.error = action.payload;
      })
      .addCase(fetchDocs.fulfilled, (state, action) => {
        state.docs = action.payload;
      })
      .addCase(generateRepoDocs.pending, (state) => {
        state.loadingArtifact = true;
        state.error = null;
      })
      .addCase(generateRepoDocs.fulfilled, (state, action) => {
        state.loadingArtifact = false;
        state.docs.unshift(action.payload);
      })
      .addCase(generateRepoDocs.rejected, (state, action) => {
        state.loadingArtifact = false;
        state.error = action.payload;
      })
      .addCase(fetchTestSuggestions.fulfilled, (state, action) => {
        state.testSuggestions = action.payload;
      })
      .addCase(generateRepoTests.pending, (state) => {
        state.loadingArtifact = true;
        state.error = null;
      })
      .addCase(generateRepoTests.fulfilled, (state, action) => {
        state.loadingArtifact = false;
        state.testSuggestions.unshift(action.payload);
      })
      .addCase(generateRepoTests.rejected, (state, action) => {
        state.loadingArtifact = false;
        state.error = action.payload;
      });
  },
});

export const { clearIntelError, applyIndexingSocketEvent } = intelligenceSlice.actions;
export default intelligenceSlice.reducer;
