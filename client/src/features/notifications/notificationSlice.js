import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { apiClient, extractApiError } from '../../services/apiClient.js';

export const fetchNotifications = createAsyncThunk(
  'notifications/fetchList',
  async ({ workspaceId, unreadOnly = false } = {}, { rejectWithValue }) => {
    try {
      const res = await apiClient.get('/notifications', {
        params: {
          ...(workspaceId ? { workspaceId } : {}),
          ...(unreadOnly ? { unreadOnly: 'true' } : {}),
        },
      });
      return res.data.data;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const markNotificationRead = createAsyncThunk(
  'notifications/markRead',
  async (notificationId, { rejectWithValue }) => {
    try {
      const res = await apiClient.patch(`/notifications/${notificationId}/read`);
      return res.data.data;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

export const markAllNotificationsRead = createAsyncThunk(
  'notifications/markAllRead',
  async (workspaceId = null, { rejectWithValue }) => {
    try {
      const res = await apiClient.post('/notifications/read-all', { workspaceId });
      return res.data.data;
    } catch (error) {
      return rejectWithValue(extractApiError(error));
    }
  }
);

const initialState = {
  items: [],
  unreadCount: 0,
  loading: false,
  error: null,
};

const notificationSlice = createSlice({
  name: 'notifications',
  initialState,
  reducers: {
    receiveNotification(state, action) {
      const notif = action.payload;
      if (!notif?._id) return;
      if (!state.items.some((n) => n._id === notif._id)) {
        state.items.unshift(notif);
        if (!notif.read) {
          state.unreadCount += 1;
        }
      }
    },
    clearNotificationsError(state) {
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchNotifications.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchNotifications.fulfilled, (state, action) => {
        state.loading = false;
        state.items = action.payload?.notifications || [];
        state.unreadCount = action.payload?.unreadCount ?? 0;
      })
      .addCase(fetchNotifications.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload;
      })
      .addCase(markNotificationRead.fulfilled, (state, action) => {
        const updated = action.payload?.notification;
        if (updated) {
          const idx = state.items.findIndex((n) => n._id === updated._id);
          if (idx !== -1) state.items[idx] = updated;
        }
        if (typeof action.payload?.unreadCount === 'number') {
          state.unreadCount = action.payload.unreadCount;
        }
      })
      .addCase(markAllNotificationsRead.fulfilled, (state, action) => {
        state.items = state.items.map((n) => ({ ...n, read: true }));
        if (typeof action.payload?.unreadCount === 'number') {
          state.unreadCount = action.payload.unreadCount;
        } else {
          state.unreadCount = 0;
        }
      });
  },
});

export const { receiveNotification, clearNotificationsError } = notificationSlice.actions;
export default notificationSlice.reducer;
