import mongoose from 'mongoose';
import { Notification } from '../models/Notification.js';
import { WorkspaceMember } from '../models/WorkspaceMember.js';
import { publishUserEvent } from '../sockets/eventBus.js';
import { AppError } from '../utils/AppError.js';
import { buildPaginationMeta, parsePagination } from '../utils/pagination.js';

export async function createNotificationsForUsers({
  workspaceId,
  recipientIds = [],
  actorId = null,
  actorName = 'System',
  repositoryId = null,
  type,
  title,
  message,
  linkPath = null,
  metadata = {},
  includeActor = false,
}) {
  const actorStr = actorId ? actorId.toString() : null;
  const uniqueRecipients = Array.from(
    new Set(
      recipientIds
        .map((id) => id?.toString())
        .filter((id) => id && mongoose.isValidObjectId(id) && (includeActor || id !== actorStr))
    )
  );

  if (uniqueRecipients.length === 0) {
    return [];
  }

  const docs = uniqueRecipients.map((recipientId) => ({
    workspaceId,
    recipientId,
    actorId: actorStr || null,
    actorName,
    repositoryId,
    type,
    title: String(title || '').slice(0, 180),
    message: String(message || '').slice(0, 600),
    linkPath,
    metadata,
    read: false,
  }));

  const created = await Notification.insertMany(docs, { ordered: false });

  await Promise.allSettled(
    created.map((notif) =>
      publishUserEvent(notif.recipientId, 'notification:new', {
        notification: notif.toObject ? notif.toObject() : notif,
      })
    )
  );

  return created.map((n) => (n.toObject ? n.toObject() : n));
}

export async function notifyWorkspaceMembers({
  workspaceId,
  actorId = null,
  actorName = 'System',
  repositoryId = null,
  type,
  title,
  message,
  linkPath = null,
  metadata = {},
  excludeUserIds = [],
  includeActor = false,
}) {
  const members = await WorkspaceMember.find({ workspaceId }).select('userId').lean();
  const excluded = new Set(excludeUserIds.map((id) => id?.toString()));
  const recipientIds = members
    .map((m) => m.userId.toString())
    .filter((id) => !excluded.has(id));

  return createNotificationsForUsers({
    workspaceId,
    recipientIds,
    actorId,
    actorName,
    repositoryId,
    type,
    title,
    message,
    linkPath,
    metadata,
    includeActor,
  });
}

export async function listUserNotifications({
  userId,
  workspaceId = null,
  unreadOnly = false,
  query = {},
}) {
  const { page, limit, skip } = parsePagination(query, { page: 1, limit: 20, maxLimit: 100 });
  const filter = { recipientId: userId };
  if (workspaceId && mongoose.isValidObjectId(workspaceId)) {
    // Enforce membership before scoping by workspaceId
    const membership = await WorkspaceMember.findOne({ workspaceId, userId }).lean();
    if (!membership) {
      throw new AppError('You do not have access to this workspace', 403, 'FORBIDDEN');
    }
    filter.workspaceId = workspaceId;
  }
  if (unreadOnly) {
    filter.read = false;
  }

  const unreadFilter = {
    recipientId: userId,
    read: false,
    ...(filter.workspaceId ? { workspaceId: filter.workspaceId } : {}),
  };

  const [items, total, unreadCount] = await Promise.all([
    Notification.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Notification.countDocuments(filter),
    Notification.countDocuments(unreadFilter),
  ]);

  return {
    items,
    unreadCount,
    pagination: buildPaginationMeta({ page, limit, total }),
  };
}

export async function markNotificationRead({ userId, notificationId }) {
  if (!mongoose.isValidObjectId(notificationId)) {
    throw new AppError('Invalid notification ID', 400, 'INVALID_IDENTIFIER');
  }

  const updated = await Notification.findOneAndUpdate(
    { _id: notificationId, recipientId: userId },
    { $set: { read: true, readAt: new Date() } },
    { new: true }
  ).lean();

  if (!updated) {
    throw new AppError('Notification not found', 404, 'NOTIFICATION_NOT_FOUND');
  }

  const unreadCount = await Notification.countDocuments({ recipientId: userId, read: false });
  return { notification: updated, unreadCount };
}

export async function markAllNotificationsRead({ userId, workspaceId = null }) {
  const filter = { recipientId: userId, read: false };
  if (workspaceId && mongoose.isValidObjectId(workspaceId)) {
    const membership = await WorkspaceMember.findOne({ workspaceId, userId }).lean();
    if (!membership) {
      throw new AppError('You do not have access to this workspace', 403, 'FORBIDDEN');
    }
    filter.workspaceId = workspaceId;
  }

  const result = await Notification.updateMany(filter, {
    $set: { read: true, readAt: new Date() },
  });

  const unreadCount = await Notification.countDocuments({ recipientId: userId, read: false });
  return { updatedCount: result.modifiedCount || 0, unreadCount };
}
