import {
  addWorkspaceMember,
  createWorkspace,
  deleteWorkspace,
  getWorkspaceDetails,
  listUserWorkspaces,
  listWorkspaceMembers,
  removeWorkspaceMember,
  updateWorkspace,
  updateWorkspaceMemberRole,
} from '../services/workspace.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const create = asyncHandler(async (req, res) => {
  const workspace = await createWorkspace({
    userId: req.user.id,
    name: req.body.name,
    description: req.body.description,
  });

  res.status(201).json({ success: true, data: { workspace } });
});

export const list = asyncHandler(async (req, res) => {
  const result = await listUserWorkspaces(req.user.id, req.query);
  res.status(200).json({
    success: true,
    data: {
      workspaces: result.items,
      pagination: result.pagination,
    },
  });
});

export const getOne = asyncHandler(async (req, res) => {
  const workspace = await getWorkspaceDetails(req.workspace, req.workspaceMembership);
  res.status(200).json({ success: true, data: { workspace } });
});

export const update = asyncHandler(async (req, res) => {
  const workspace = await updateWorkspace(req.workspace, req.body);
  res.status(200).json({ success: true, data: { workspace } });
});

export function createDeleteWorkspaceController(deps = {}) {
  return asyncHandler(async (req, res) => {
    await deleteWorkspace(req.workspace, { onDeleteCleanup: deps.onDeleteCleanup });
    res.status(200).json({
      success: true,
      data: { message: 'Workspace deleted successfully' },
    });
  });
}

export const remove = createDeleteWorkspaceController();

export const getMembers = asyncHandler(async (req, res) => {
  const result = await listWorkspaceMembers(req.workspace._id, req.query);
  res.status(200).json({
    success: true,
    data: {
      members: result.items,
      pagination: result.pagination,
    },
  });
});

export const addMember = asyncHandler(async (req, res) => {
  const member = await addWorkspaceMember({
    workspaceId: req.workspace._id,
    actorMembership: req.workspaceMembership,
    email: req.body.email,
    role: req.body.role,
  });

  res.status(201).json({ success: true, data: { member } });
});

export const updateMemberRole = asyncHandler(async (req, res) => {
  const member = await updateWorkspaceMemberRole({
    workspaceId: req.workspace._id,
    actorMembership: req.workspaceMembership,
    targetUserId: req.params.userId,
    newRole: req.body.role,
  });

  res.status(200).json({ success: true, data: { member } });
});

export const removeMember = asyncHandler(async (req, res) => {
  await removeWorkspaceMember({
    workspaceId: req.workspace._id,
    actorMembership: req.workspaceMembership,
    targetUserId: req.params.userId,
  });

  res.status(200).json({
    success: true,
    data: { message: 'Member removed from workspace' },
  });
});
