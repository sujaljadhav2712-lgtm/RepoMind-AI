import { configureStore } from '@reduxjs/toolkit';
import authReducer from '../features/auth/authSlice.js';
import intelligenceReducer from '../features/intelligence/intelligenceSlice.js';
import notificationReducer from '../features/notifications/notificationSlice.js';
import pullRequestReducer from '../features/pullRequests/pullRequestSlice.js';
import repoIntelligenceReducer from '../features/repoIntelligence/repoIntelligenceSlice.js';
import repositoryReducer from '../features/repositories/repositorySlice.js';
import systemReducer from '../features/system/systemSlice.js';
import workspaceReducer from '../features/workspaces/workspaceSlice.js';

export function createAppStore(preloadedState) {
  return configureStore({
    reducer: {
      system: systemReducer,
      auth: authReducer,
      workspaces: workspaceReducer,
      repositories: repositoryReducer,
      intelligence: intelligenceReducer,
      repoIntelligence: repoIntelligenceReducer,
      pullRequests: pullRequestReducer,
      notifications: notificationReducer,
    },
    preloadedState,
  });
}

export const store = createAppStore();
