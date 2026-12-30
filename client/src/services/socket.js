import { io } from 'socket.io-client';

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || 'http://localhost:5000';

export function createWorkspaceSocket(workspaceId, handlers = {}) {
  const socket = io(SOCKET_URL, {
    withCredentials: true,
    transports: ['websocket', 'polling'],
  });

  socket.on('connect', () => {
    socket.emit('workspace:join', workspaceId);
  });

  if (handlers.onIndexingProgress) {
    socket.on('repo:indexing:progress', handlers.onIndexingProgress);
  }
  if (handlers.onIndexingCompleted) {
    socket.on('repo:indexing:completed', handlers.onIndexingCompleted);
  }
  if (handlers.onIndexingFailed) {
    socket.on('repo:indexing:failed', handlers.onIndexingFailed);
  }
  if (handlers.onIndexingCancelled) {
    socket.on('repo:indexing:cancelled', handlers.onIndexingCancelled);
  }
  if (handlers.onAnalysisUpdated) {
    socket.on('repo:analysis:updated', handlers.onAnalysisUpdated);
  }
  if (handlers.onAnalysisFailed) {
    socket.on('repo:analysis:failed', handlers.onAnalysisFailed);
  }
  if (handlers.onPrReviewUpdated) {
    socket.on('repo:pr-review:updated', handlers.onPrReviewUpdated);
  }

  return () => {
    socket.emit('workspace:leave', workspaceId);
    socket.disconnect();
  };
}

export function createUserNotificationSocket(handlers = {}) {
  const socket = io(SOCKET_URL, {
    withCredentials: true,
    transports: ['websocket', 'polling'],
  });

  if (handlers.onNotification) {
    socket.on('notification:new', handlers.onNotification);
  }

  return () => {
    socket.disconnect();
  };
}
