import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { apiClient, extractApiError } from '../../services/apiClient.js';

export const fetchWorkspaces = createAsyncThunk(
  'workspaces/fetchAll',
  async (params = {}, { rejectWithValue }) => {
    try {
      const response = await apiClient.get('/workspaces', { params });
      return response.data.data;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const createWorkspace = createAsyncThunk(
  'workspaces/create',
  async (payload, { rejectWithValue }) => {
    try {
      const response = await apiClient.post('/workspaces', payload);
      return response.data.data.workspace;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const fetchWorkspaceById = createAsyncThunk(
  'workspaces/fetchOne',
  async (workspaceId, { rejectWithValue }) => {
    try {
      const response = await apiClient.get(`/workspaces/${workspaceId}`);
      return response.data.data.workspace;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const updateWorkspace = createAsyncThunk(
  'workspaces/update',
  async ({ workspaceId, ...payload }, { rejectWithValue }) => {
    try {
      const response = await apiClient.patch(`/workspaces/${workspaceId}`, payload);
      return response.data.data.workspace;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const deleteWorkspace = createAsyncThunk(
  'workspaces/delete',
  async (workspaceId, { rejectWithValue }) => {
    try {
      await apiClient.delete(`/workspaces/${workspaceId}`);
      return workspaceId;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const fetchWorkspaceMembers = createAsyncThunk(
  'workspaces/fetchMembers',
  async ({ workspaceId, page = 1 }, { rejectWithValue }) => {
    try {
      const response = await apiClient.get(`/workspaces/${workspaceId}/members`, {
        params: { page },
      });
      return response.data.data;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const addWorkspaceMember = createAsyncThunk(
  'workspaces/addMember',
  async ({ workspaceId, email, role }, { rejectWithValue }) => {
    try {
      const response = await apiClient.post(`/workspaces/${workspaceId}/members`, {
        email,
        role,
      });
      return response.data.data.member;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const updateWorkspaceMemberRole = createAsyncThunk(
  'workspaces/updateMemberRole',
  async ({ workspaceId, userId, role }, { rejectWithValue }) => {
    try {
      const response = await apiClient.patch(`/workspaces/${workspaceId}/members/${userId}`, {
        role,
      });
      return response.data.data.member;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const removeWorkspaceMember = createAsyncThunk(
  'workspaces/removeMember',
  async ({ workspaceId, userId }, { rejectWithValue }) => {
    try {
      await apiClient.delete(`/workspaces/${workspaceId}/members/${userId}`);
      return userId;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

const initialState = {
  items: [],
  pagination: null,
  currentWorkspace: null,
  members: [],
  status: 'idle',
  error: null,
};

const workspaceSlice = createSlice({
  name: 'workspaces',
  initialState,
  reducers: {
    clearWorkspaceError(state) {
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchWorkspaces.pending, (state) => {
        state.status = 'loading';
        state.error = null;
      })
      .addCase(fetchWorkspaces.fulfilled, (state, action) => {
        state.status = 'succeeded';
        state.items = action.payload.workspaces;
        state.pagination = action.payload.pagination;
      })
      .addCase(fetchWorkspaces.rejected, (state, action) => {
        state.status = 'failed';
        state.error = action.payload;
      })
      .addCase(createWorkspace.fulfilled, (state, action) => {
        state.items.unshift(action.payload);
      })
      .addCase(fetchWorkspaceById.fulfilled, (state, action) => {
        state.currentWorkspace = action.payload;
      })
      .addCase(updateWorkspace.fulfilled, (state, action) => {
        if (state.currentWorkspace?._id === action.payload._id) {
          state.currentWorkspace = { ...state.currentWorkspace, ...action.payload };
        }
        state.items = state.items.map((w) =>
          w._id === action.payload._id ? { ...w, ...action.payload } : w
        );
      })
      .addCase(deleteWorkspace.fulfilled, (state, action) => {
        state.items = state.items.filter((w) => w._id !== action.payload);
        if (state.currentWorkspace?._id === action.payload) {
          state.currentWorkspace = null;
        }
      })
      .addCase(fetchWorkspaceMembers.fulfilled, (state, action) => {
        state.members = action.payload.members;
      })
      .addCase(addWorkspaceMember.fulfilled, (state, action) => {
        state.members.push(action.payload);
      })
      .addCase(updateWorkspaceMemberRole.fulfilled, (state, action) => {
        state.members = state.members.map((m) =>
          m.user?.id === action.payload.userId ? { ...m, role: action.payload.role } : m
        );
      })
      .addCase(removeWorkspaceMember.fulfilled, (state, action) => {
        state.members = state.members.filter((m) => m.user?.id !== action.payload);
      });
  },
});

export const { clearWorkspaceError } = workspaceSlice.actions;
export default workspaceSlice.reducer;
