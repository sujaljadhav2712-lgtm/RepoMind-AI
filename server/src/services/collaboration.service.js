import mongoose from 'mongoose';
import { CollaborationComment } from '../models/CollaborationComment.js';
import { User } from '../models/User.js';
import { WORKSPACE_ROLES, WorkspaceMember } from '../models/WorkspaceMember.js';
import { AppError } from '../utils/AppError.js';
import { buildPaginationMeta, parsePagination } from '../utils/pagination.js';
import { createNotificationsForUsers, notifyWorkspaceMembers } from './notification.service.js';
import { findWorkspaceRepositoryOrThrow } from './repository.service.js';

async function resolveMentionedMembers(workspaceId, bodyText) {
  const mentionTokens = Array.from(
    new Set(
      (String(bodyText || '').match(/@([A-Za-z0-9._-]+)/g) || []).map((t) =>
        t.slice(1).toLowerCase()
      )
    )
  );
  if (mentionTokens.length === 0) return [];

  const members = await WorkspaceMember.find({ workspaceId }).select('userId').lean();
  const userIds = members.map((m) => m.userId);
  const users = await User.find({ _id: { $in: userIds } })
    .select('_id name email github.username')
    .lean();

  const matched = [];
  for (const u of users) {
    const emailPrefix = String(u.email || '').split('@')[0].toLowerCase();
    const firstName = String(u.name || '').split(/\s+/)[0].toLowerCase();
    const ghUser = String(u.github?.username || '').toLowerCase();
    if (
      mentionTokens.includes(emailPrefix) ||
      mentionTokens.includes(firstName) ||
      (ghUser && mentionTokens.includes(ghUser))
    ) {
      matched.push(u._id);
    }
  }
  return matched;
}

export async function listCollaborationComments({
  workspaceId,
  repoId,
  targetType,
  pullNumber,
  prReviewId,
  findingId,
  query = {},
}) {
  const repoDoc = await findWorkspaceRepositoryOrThrow(workspaceId, repoId);
  const { page, limit, skip } = parsePagination(query, { page: 1, limit: 50, maxLimit: 100 });

  const filter = {
    workspaceId: repoDoc.workspaceId,
    repositoryId: repoDoc._id,
  };
  if (targetType) filter.targetType = targetType;
  if (pullNumber !== undefined && pullNumber !== null) filter.pullNumber = Number(pullNumber);
  if (prReviewId && mongoose.isValidObjectId(prReviewId)) filter.prReviewId = prReviewId;
  if (findingId) filter.findingId = findingId;

  const [items, total] = await Promise.all([
    CollaborationComment.find(filter)
      .sort({ createdAt: 1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    CollaborationComment.countDocuments(filter),
  ]);

  return {
    items,
    pagination: buildPaginationMeta({ page, limit, total }),
  };
}

export async function createCollaborationComment({
  workspaceId,
  repoId,
  userId,
  targetType = 'repository',
  pullNumber = null,
  prReviewId = null,
  findingId = null,
  body,
}) {
  const repoDoc = await findWorkspaceRepositoryOrThrow(workspaceId, repoId);
  const author = await User.findById(userId).select('name email').lean();
  if (!author) {
    throw new AppError('User not found', 404, 'USER_NOT_FOUND');
  }

  const mentions = await resolveMentionedMembers(repoDoc.workspaceId, body);

  const comment = await CollaborationComment.create({
    workspaceId: repoDoc.workspaceId,
    repositoryId: repoDoc._id,
    targetType,
    pullNumber: pullNumber ? Number(pullNumber) : null,
    prReviewId: prReviewId && mongoose.isValidObjectId(prReviewId) ? prReviewId : null,
    findingId: findingId || null,
    authorId: author._id,
    authorName: author.name,
    authorEmail: author.email,
    body: body.trim(),
    mentions,
    status: 'open',
  });

  const linkPath = `/workspaces/${repoDoc.workspaceId}/repositories/${repoDoc._id}`;
  const contextLabel = pullNumber ? `PR #${pullNumber}` : repoDoc.fullName;

  if (mentions.length > 0) {
    await createNotificationsForUsers({
      workspaceId: repoDoc.workspaceId,
      recipientIds: mentions,
      actorId: author._id,
      actorName: author.name,
      repositoryId: repoDoc._id,
      type: 'mention',
      title: `${author.name} mentioned you in ${contextLabel}`,
      message: body.trim().slice(0, 180),
      linkPath,
      metadata: { commentId: comment._id.toString(), pullNumber, findingId },
    });
  }

  await notifyWorkspaceMembers({
    workspaceId: repoDoc.workspaceId,
    actorId: author._id,
    actorName: author.name,
    repositoryId: repoDoc._id,
    type: 'comment_added',
    title: `New discussion comment on ${contextLabel}`,
    message: `${author.name}: ${body.trim().slice(0, 160)}`,
    linkPath,
    metadata: { commentId: comment._id.toString(), pullNumber, findingId },
    excludeUserIds: mentions,
  });

  return comment.toObject();
}

export async function updateCollaborationComment({
  workspaceId,
  repoId,
  commentId,
  userId,
  role,
  body,
  status,
}) {
  if (!mongoose.isValidObjectId(commentId)) {
    throw new AppError('Invalid comment ID', 400, 'INVALID_IDENTIFIER');
  }
  await findWorkspaceRepositoryOrThrow(workspaceId, repoId);

  const comment = await CollaborationComment.findOne({
    _id: commentId,
    workspaceId,
    repositoryId: repoId,
  });
  if (!comment) {
    throw new AppError('Comment not found', 404, 'COMMENT_NOT_FOUND');
  }

  const isPrivileged =
    comment.authorId.toString() === userId ||
    role === WORKSPACE_ROLES.OWNER ||
    role === WORKSPACE_ROLES.ADMIN;

  if (body !== undefined) {
    if (!isPrivileged) {
      throw new AppError('Only the author, admin, or owner can edit this comment', 403, 'FORBIDDEN');
    }
    comment.body = body.trim();
    comment.editedAt = new Date();
  }

  if (status !== undefined) {
    comment.status = status;
    comment.resolvedBy = status === 'resolved' ? userId : null;
    comment.resolvedAt = status === 'resolved' ? new Date() : null;
  }

  await comment.save();
  return comment.toObject();
}

export async function deleteCollaborationComment({
  workspaceId,
  repoId,
  commentId,
  userId,
  role,
}) {
  if (!mongoose.isValidObjectId(commentId)) {
    throw new AppError('Invalid comment ID', 400, 'INVALID_IDENTIFIER');
  }
  await findWorkspaceRepositoryOrThrow(workspaceId, repoId);

  const comment = await CollaborationComment.findOne({
    _id: commentId,
    workspaceId,
    repositoryId: repoId,
  });
  if (!comment) {
    throw new AppError('Comment not found', 404, 'COMMENT_NOT_FOUND');
  }

  if (
    comment.authorId.toString() !== userId &&
    role !== WORKSPACE_ROLES.OWNER &&
    role !== WORKSPACE_ROLES.ADMIN
  ) {
    throw new AppError('Only the author, admin, or owner can delete this comment', 403, 'FORBIDDEN');
  }

  await CollaborationComment.deleteOne({ _id: comment._id });
}
