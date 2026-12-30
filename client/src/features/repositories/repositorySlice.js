import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { apiClient, extractApiError } from '../../services/apiClient.js';

export const fetchGitHubRepositories = createAsyncThunk(
  'repositories/fetchGitHub',
  async (params = {}, { rejectWithValue }) => {
    try {
      const response = await apiClient.get('/github/repositories', { params });
      return response.data.data.repositories;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const fetchWorkspaceRepositories = createAsyncThunk(
  'repositories/fetchWorkspaceRepos',
  async ({ workspaceId, search = '', page = 1 }, { rejectWithValue }) => {
    try {
      const response = await apiClient.get(`/workspaces/${workspaceId}/repositories`, {
        params: { search, page },
      });
      return response.data.data;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const importWorkspaceRepository = createAsyncThunk(
  'repositories/import',
  async ({ workspaceId, owner, repo, branch }, { rejectWithValue }) => {
    try {
      const response = await apiClient.post(`/workspaces/${workspaceId}/repositories`, {
        owner,
        repo,
        branch,
      });
      return response.data.data.repository;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const removeWorkspaceRepository = createAsyncThunk(
  'repositories/remove',
  async ({ workspaceId, repoId }, { rejectWithValue }) => {
    try {
      await apiClient.delete(`/workspaces/${workspaceId}/repositories/${repoId}`);
      return repoId;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const fetchRepositoryDetails = createAsyncThunk(
  'repositories/fetchOne',
  async ({ workspaceId, repoId }, { rejectWithValue }) => {
    try {
      const response = await apiClient.get(`/workspaces/${workspaceId}/repositories/${repoId}`);
      return response.data.data.repository;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const fetchRepositoryBranches = createAsyncThunk(
  'repositories/fetchBranches',
  async ({ workspaceId, repoId }, { rejectWithValue }) => {
    try {
      const response = await apiClient.get(
        `/workspaces/${workspaceId}/repositories/${repoId}/branches`
      );
      return response.data.data;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const selectRepositoryBranch = createAsyncThunk(
  'repositories/selectBranch',
  async ({ workspaceId, repoId, branch }, { rejectWithValue }) => {
    try {
      const response = await apiClient.patch(
        `/workspaces/${workspaceId}/repositories/${repoId}/branch`,
        { branch }
      );
      return response.data.data.repository;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const fetchRepositoryContents = createAsyncThunk(
  'repositories/fetchContents',
  async ({ workspaceId, repoId, branch, path = '' }, { rejectWithValue }) => {
    try {
      const response = await apiClient.get(
        `/workspaces/${workspaceId}/repositories/${repoId}/contents`,
        { params: { branch, path } }
      );
      return response.data.data;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const fetchRepositoryCommits = createAsyncThunk(
  'repositories/fetchCommits',
  async ({ workspaceId, repoId, branch, page = 1 }, { rejectWithValue }) => {
    try {
      const response = await apiClient.get(
        `/workspaces/${workspaceId}/repositories/${repoId}/commits`,
        { params: { branch, page } }
      );
      return response.data.data;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const triggerRepositorySync = createAsyncThunk(
  'repositories/sync',
  async ({ workspaceId, repoId, branch }, { rejectWithValue }) => {
    try {
      const response = await apiClient.post(
        `/workspaces/${workspaceId}/repositories/${repoId}/sync`,
        branch ? { branch } : {}
      );
      return response.data.data;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

const initialState = {
  workspaceRepos: [],
  pagination: null,
  githubRepos: [],
  currentRepo: null,
  branches: [],
  contents: null,
  commits: [],
  commitsEmptyRepo: false,
  status: 'idle',
  contentsStatus: 'idle',
  commitsStatus: 'idle',
  error: null,
};

const repositorySlice = createSlice({
  name: 'repositories',
  initialState,
  reducers: {
    clearRepoError(state) {
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchWorkspaceRepositories.pending, (state) => {
        state.status = 'loading';
        state.error = null;
      })
      .addCase(fetchWorkspaceRepositories.fulfilled, (state, action) => {
        state.status = 'succeeded';
        state.workspaceRepos = action.payload.repositories;
        state.pagination = action.payload.pagination;
      })
      .addCase(fetchWorkspaceRepositories.rejected, (state, action) => {
        state.status = 'failed';
        state.error = action.payload;
      })
      .addCase(fetchGitHubRepositories.fulfilled, (state, action) => {
        state.githubRepos = action.payload;
      })
      .addCase(importWorkspaceRepository.fulfilled, (state, action) => {
        state.workspaceRepos.unshift(action.payload);
      })
      .addCase(removeWorkspaceRepository.fulfilled, (state, action) => {
        state.workspaceRepos = state.workspaceRepos.filter((r) => r._id !== action.payload);
      })
      .addCase(fetchRepositoryDetails.fulfilled, (state, action) => {
        state.currentRepo = action.payload;
      })
      .addCase(fetchRepositoryBranches.fulfilled, (state, action) => {
        state.branches = action.payload.branches;
      })
      .addCase(selectRepositoryBranch.fulfilled, (state, action) => {
        state.currentRepo = action.payload;
      })
      .addCase(fetchRepositoryContents.pending, (state) => {
        state.contentsStatus = 'loading';
      })
      .addCase(fetchRepositoryContents.fulfilled, (state, action) => {
        state.contentsStatus = 'succeeded';
        state.contents = action.payload;
      })
      .addCase(fetchRepositoryContents.rejected, (state, action) => {
        state.contentsStatus = 'failed';
        state.error = action.payload;
      })
      .addCase(fetchRepositoryCommits.pending, (state) => {
        state.commitsStatus = 'loading';
      })
      .addCase(fetchRepositoryCommits.fulfilled, (state, action) => {
        state.commitsStatus = 'succeeded';
        state.commits = action.payload.items;
        state.commitsEmptyRepo = Boolean(action.payload.isEmptyRepository);
      })
      .addCase(fetchRepositoryCommits.rejected, (state, action) => {
        state.commitsStatus = 'failed';
        state.error = action.payload;
      })
      .addCase(triggerRepositorySync.fulfilled, (state, action) => {
        const updated = action.payload.repository;
        if (state.currentRepo?._id === updated._id) {
          state.currentRepo = updated;
        }
        state.workspaceRepos = state.workspaceRepos.map((r) =>
          r._id === updated._id ? updated : r
        );
      });
  },
});

export const { clearRepoError } = repositorySlice.actions;
export default repositorySlice.reducer;
