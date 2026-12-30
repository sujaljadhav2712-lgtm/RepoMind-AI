import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { apiClient, extractApiError } from '../../services/apiClient.js';

export const fetchDependencyAnalysis = createAsyncThunk(
  'repoIntelligence/fetchDependencies',
  async ({ workspaceId, repoId, branch }, { rejectWithValue }) => {
    try {
      const res = await apiClient.get(
        `/workspaces/${workspaceId}/repositories/${repoId}/dependencies`,
        { params: branch ? { branch } : undefined }
      );
      return res.data.data;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const runDependencyScan = createAsyncThunk(
  'repoIntelligence/runDependencies',
  async (
    {
      workspaceId,
      repoId,
      branch,
      checkRegistry = true,
      checkVulnerabilities = true,
      runAsync = false,
    },
    { rejectWithValue }
  ) => {
    try {
      const res = await apiClient.post(
        `/workspaces/${workspaceId}/repositories/${repoId}/dependencies/analyze`,
        { branch, checkRegistry, checkVulnerabilities, async: runAsync }
      );
      return res.data.data;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const fetchImpactTargets = createAsyncThunk(
  'repoIntelligence/fetchImpactTargets',
  async ({ workspaceId, repoId, branch }, { rejectWithValue }) => {
    try {
      const res = await apiClient.get(
        `/workspaces/${workspaceId}/repositories/${repoId}/impact/targets`,
        { params: branch ? { branch } : undefined }
      );
      return res.data.data;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const fetchImpactHistory = createAsyncThunk(
  'repoIntelligence/fetchImpactHistory',
  async ({ workspaceId, repoId }, { rejectWithValue }) => {
    try {
      const res = await apiClient.get(
        `/workspaces/${workspaceId}/repositories/${repoId}/impact`
      );
      return res.data.data.analyses;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const runImpactScan = createAsyncThunk(
  'repoIntelligence/runImpact',
  async (
    { workspaceId, repoId, branch, targetType, targetPath, targetSymbol, includeAi = false },
    { rejectWithValue }
  ) => {
    try {
      const res = await apiClient.post(
        `/workspaces/${workspaceId}/repositories/${repoId}/impact/analyze`,
        { branch, targetType, targetPath, targetSymbol: targetSymbol || null, includeAi }
      );
      return res.data.data.analysis;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const fetchRepoAnalytics = createAsyncThunk(
  'repoIntelligence/fetchAnalytics',
  async ({ workspaceId, repoId, branch, refresh = false }, { rejectWithValue }) => {
    try {
      const res = await apiClient.get(
        `/workspaces/${workspaceId}/repositories/${repoId}/analytics`,
        { params: { ...(branch ? { branch } : {}), ...(refresh ? { refresh: 'true' } : {}) } }
      );
      return res.data.data;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

const initialState = {
  dependencies: null,
  hasDependencyAnalysis: false,
  loadingDependencies: false,
  runningDependencies: false,

  impactTargets: [],
  impactIndexedFileCount: 0,
  impactHistory: [],
  activeImpact: null,
  loadingImpactTargets: false,
  runningImpact: false,

  analytics: null,
  analyticsCached: false,
  loadingAnalytics: false,

  error: null,
};

const repoIntelligenceSlice = createSlice({
  name: 'repoIntelligence',
  initialState,
  reducers: {
    clearRepoIntelError(state) {
      state.error = null;
    },
    setActiveImpact(state, action) {
      state.activeImpact = action.payload;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchDependencyAnalysis.pending, (state) => {
        state.loadingDependencies = true;
        state.error = null;
      })
      .addCase(fetchDependencyAnalysis.fulfilled, (state, action) => {
        state.loadingDependencies = false;
        state.hasDependencyAnalysis = Boolean(action.payload?.hasAnalysis);
        state.dependencies = action.payload?.analysis || null;
      })
      .addCase(fetchDependencyAnalysis.rejected, (state, action) => {
        state.loadingDependencies = false;
        state.error = action.payload;
      })
      .addCase(runDependencyScan.pending, (state) => {
        state.runningDependencies = true;
        state.error = null;
      })
      .addCase(runDependencyScan.fulfilled, (state, action) => {
        state.runningDependencies = false;
        state.hasDependencyAnalysis = Boolean(action.payload?.analysis);
        state.dependencies = action.payload?.analysis || null;
      })
      .addCase(runDependencyScan.rejected, (state, action) => {
        state.runningDependencies = false;
        state.error = action.payload;
      })
      .addCase(fetchImpactTargets.pending, (state) => {
        state.loadingImpactTargets = true;
      })
      .addCase(fetchImpactTargets.fulfilled, (state, action) => {
        state.loadingImpactTargets = false;
        state.impactTargets = action.payload?.files || [];
        state.impactIndexedFileCount = action.payload?.indexedFileCount || 0;
      })
      .addCase(fetchImpactTargets.rejected, (state, action) => {
        state.loadingImpactTargets = false;
        state.error = action.payload;
      })
      .addCase(fetchImpactHistory.fulfilled, (state, action) => {
        state.impactHistory = action.payload || [];
        if (!state.activeImpact && state.impactHistory.length > 0) {
          state.activeImpact = state.impactHistory[0];
        }
      })
      .addCase(runImpactScan.pending, (state) => {
        state.runningImpact = true;
        state.error = null;
      })
      .addCase(runImpactScan.fulfilled, (state, action) => {
        state.runningImpact = false;
        state.activeImpact = action.payload;
        state.impactHistory.unshift(action.payload);
      })
      .addCase(runImpactScan.rejected, (state, action) => {
        state.runningImpact = false;
        state.error = action.payload;
      })
      .addCase(fetchRepoAnalytics.pending, (state) => {
        state.loadingAnalytics = true;
        state.error = null;
      })
      .addCase(fetchRepoAnalytics.fulfilled, (state, action) => {
        state.loadingAnalytics = false;
        state.analytics = action.payload?.analytics || null;
        state.analyticsCached = Boolean(action.payload?.cached);
      })
      .addCase(fetchRepoAnalytics.rejected, (state, action) => {
        state.loadingAnalytics = false;
        state.error = action.payload;
      });
  },
});

export const { clearRepoIntelError, setActiveImpact } = repoIntelligenceSlice.actions;
export default repoIntelligenceSlice.reducer;
