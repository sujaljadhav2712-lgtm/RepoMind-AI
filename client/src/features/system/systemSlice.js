import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { apiClient, extractApiError } from '../../services/apiClient.js';

export const fetchSystemHealth = createAsyncThunk(
  'system/fetchHealth',
  async (_, { rejectWithValue }) => {
    try {
      const response = await apiClient.get('/health', {
        validateStatus: (status) => status === 200 || status === 503,
      });
      return {
        httpStatus: response.status,
        ...response.data.data,
      };
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

const initialState = {
  health: null,
  status: 'idle', // 'idle' | 'loading' | 'succeeded' | 'failed'
  error: null,
  lastCheckedAt: null,
};

const systemSlice = createSlice({
  name: 'system',
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(fetchSystemHealth.pending, (state) => {
        state.status = 'loading';
        state.error = null;
      })
      .addCase(fetchSystemHealth.fulfilled, (state, action) => {
        state.status = 'succeeded';
        state.health = action.payload;
        state.lastCheckedAt = new Date().toISOString();
      })
      .addCase(fetchSystemHealth.rejected, (state, action) => {
        state.status = 'failed';
        state.error = action.payload || 'Unable to reach RepoMind API';
        state.lastCheckedAt = new Date().toISOString();
      });
  },
});

export default systemSlice.reducer;
