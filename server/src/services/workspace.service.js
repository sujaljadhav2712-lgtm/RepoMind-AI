import crypto from 'node:crypto';
import { User } from '../models/User.js';
import { Workspace } from '../models/Workspace.js';
import { WORKSPACE_ROLES, WorkspaceMember } from '../models/WorkspaceMember.js';
import { AppError } from '../utils/AppError.js';
import { buildPaginationMeta, parsePagination } from '../utils/pagination.js';

function createSlug(name) {
  const base = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const suffix = crypto.randomBytes(3).toString('hex');
  return `${base || 'workspace'}-${suffix}`;
}

export async function createWorkspace({ userId, name, description = '' }) {
  const workspace = await Workspace.create({
    name: name.trim(),
    slug: createSlug(name),
    description: description.trim(),
    ownerId: userId,
  });

  await WorkspaceMember.create({
    workspaceId: workspace._id,
    userId,
    role: WORKSPACE_ROLES.OWNER,
    addedBy: userId,
  });

  return {
    ...workspace.toObject(),
    role: WORKSPACE_ROLES.OWNER,
    memberCount: 1,
  };
}

export async function listUserWorkspaces(userId, query = {}) {
  const { page, limit, skip } = parsePagination(query);

  const [memberships, total] = await Promise.all([
    WorkspaceMember.find({ userId })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('workspaceId'),
    WorkspaceMember.countDocuments({ userId }),
  ]);

  const validMemberships = memberships.filter((m) => m.workspaceId);
  const workspaceIds = validMemberships.map((m) => m.workspaceId._id);

  const memberCounts = await WorkspaceMember.aggregate([
    { $match: { workspaceId: { $in: workspaceIds } } },
    { $group: { _id: '$workspaceId', count: { $sum: 1 } } },
  ]);

  const countMap = new Map(memberCounts.map((c) => [c._id.toString(), c.count]));

  const items = validMemberships.map((membership) => {
    const ws = membership.workspaceId.toObject();
    return {
      ...ws,
      role: membership.role,
      memberCount: countMap.get(ws._id.toString()) ?? 1,
    };
  });

  return {
    items,
    pagination: buildPaginationMeta({ page, limit, total }),
  };
}

export async function getWorkspaceDetails(workspace, membership) {
  const memberCount = await WorkspaceMember.countDocuments({ workspaceId: workspace._id });
  return {
    ...workspace.toObject(),
    role: membership.role,
    memberCount,
  };
}

export async function updateWorkspace(workspace, updates) {
  if (updates.name !== undefined) {
    workspace.name = updates.name.trim();
  }
  if (updates.description !== undefined) {
    workspace.description = updates.description.trim();
  }
  await workspace.save();
  return workspace.toObject();
}

export async function deleteWorkspace(workspace, { onDeleteCleanup } = {}) {
  const workspaceId = workspace._id;
  if (typeof onDeleteCleanup === 'function') {
    await onDeleteCleanup(workspaceId);
  }
  await Promise.all([
    WorkspaceMember.deleteMany({ workspaceId }),
    Workspace.deleteOne({ _id: workspaceId }),
  ]);
}

export async function listWorkspaceMembers(workspaceId, query = {}) {
  const { page, limit, skip } = parsePagination(query);

  const [members, total] = await Promise.all([
    WorkspaceMember.find({ workspaceId })
      .sort({ createdAt: 1 })
      .skip(skip)
      .limit(limit)
      .populate('userId', 'name email avatarUrl github.connected github.username'),
    WorkspaceMember.countDocuments({ workspaceId }),
  ]);

  const items = members.map((m) => ({
    id: m._id.toString(),
    workspaceId: m.workspaceId.toString(),
    role: m.role,
    joinedAt: m.createdAt,
    user: m.userId
      ? {
          id: m.userId._id.toString(),
          name: m.userId.name,
          email: m.userId.email,
          avatarUrl: m.userId.avatarUrl,
          githubConnected: Boolean(m.userId.github?.connected),
          githubUsername: m.userId.github?.username || null,
        }
      : null,
  }));

  return {
    items,
    pagination: buildPaginationMeta({ page, limit, total }),
  };
}

export async function addWorkspaceMember({ workspaceId, actorMembership, email, role }) {
  if (role === WORKSPACE_ROLES.OWNER && actorMembership.role !== WORKSPACE_ROLES.OWNER) {
    throw new AppError('Only workspace owners can assign the owner role', 403, 'INSUFFICIENT_ROLE');
  }

  const targetUser = await User.findOne({ email: email.toLowerCase().trim() });
  if (!targetUser) {
    throw new AppError('No registered user found with that email', 404, 'USER_NOT_FOUND');
  }

  const existing = await WorkspaceMember.findOne({ workspaceId, userId: targetUser._id });
  if (existing) {
    throw new AppError('User is already a member of this workspace', 409, 'MEMBER_ALREADY_EXISTS');
  }

  const member = await WorkspaceMember.create({
    workspaceId,
    userId: targetUser._id,
    role,
    addedBy: actorMembership.userId,
  });

  return {
    id: member._id.toString(),
    workspaceId: workspaceId.toString(),
    role: member.role,
    joinedAt: member.createdAt,
    user: {
      id: targetUser._id.toString(),
      name: targetUser.name,
      email: targetUser.email,
      avatarUrl: targetUser.avatarUrl,
      githubConnected: Boolean(targetUser.github?.connected),
      githubUsername: targetUser.github?.username || null,
    },
  };
}

export async function updateWorkspaceMemberRole({
  workspaceId,
  actorMembership,
  targetUserId,
  newRole,
}) {
  const targetMember = await WorkspaceMember.findOne({ workspaceId, userId: targetUserId });
  if (!targetMember) {
    throw new AppError('Workspace member not found', 404, 'MEMBER_NOT_FOUND');
  }

  if (
    (targetMember.role === WORKSPACE_ROLES.OWNER || newRole === WORKSPACE_ROLES.OWNER) &&
    actorMembership.role !== WORKSPACE_ROLES.OWNER
  ) {
    throw new AppError('Only workspace owners can modify owner roles', 403, 'INSUFFICIENT_ROLE');
  }

  if (targetMember.role === WORKSPACE_ROLES.OWNER && newRole !== WORKSPACE_ROLES.OWNER) {
    const ownerCount = await WorkspaceMember.countDocuments({
      workspaceId,
      role: WORKSPACE_ROLES.OWNER,
    });
    if (ownerCount <= 1) {
      throw new AppError('Workspace must retain at least one owner', 400, 'LAST_OWNER_REQUIRED');
    }
  }

  targetMember.role = newRole;
  await targetMember.save();
  return {
    id: targetMember._id.toString(),
    workspaceId: workspaceId.toString(),
    userId: targetMember.userId.toString(),
    role: targetMember.role,
  };
}

export async function removeWorkspaceMember({ workspaceId, actorMembership, targetUserId }) {
  const targetMember = await WorkspaceMember.findOne({ workspaceId, userId: targetUserId });
  if (!targetMember) {
    throw new AppError('Workspace member not found', 404, 'MEMBER_NOT_FOUND');
  }

  if (
    targetMember.role === WORKSPACE_ROLES.OWNER &&
    actorMembership.role !== WORKSPACE_ROLES.OWNER
  ) {
    throw new AppError('Only workspace owners can remove an owner', 403, 'INSUFFICIENT_ROLE');
  }

  if (targetMember.role === WORKSPACE_ROLES.OWNER) {
    const ownerCount = await WorkspaceMember.countDocuments({
      workspaceId,
      role: WORKSPACE_ROLES.OWNER,
    });
    if (ownerCount <= 1) {
      throw new AppError('Cannot remove the last owner of a workspace', 400, 'LAST_OWNER_REQUIRED');
    }
  }

  await WorkspaceMember.deleteOne({ _id: targetMember._id });
}
