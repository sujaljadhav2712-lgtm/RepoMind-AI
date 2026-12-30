import {
  listUserNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../services/notification.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const listNotifications = asyncHandler(async (req, res) => {
  const result = await listUserNotifications({
    userId: req.user.id,
    workspaceId: req.query.workspaceId || null,
    unreadOnly: req.query.unreadOnly === 'true',
    query: req.query,
  });

  res.status(200).json({
    success: true,
    data: {
      notifications: result.items,
      unreadCount: result.unreadCount,
      pagination: result.pagination,
    },
  });
});

export const markRead = asyncHandler(async (req, res) => {
  const result = await markNotificationRead({
    userId: req.user.id,
    notificationId: req.params.notificationId,
  });

  res.status(200).json({ success: true, data: result });
});

export const markAllRead = asyncHandler(async (req, res) => {
  const result = await markAllNotificationsRead({
    userId: req.user.id,
    workspaceId: req.body?.workspaceId || null,
  });

  res.status(200).json({ success: true, data: result });
});
