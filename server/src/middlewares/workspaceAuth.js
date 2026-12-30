import mongoose from 'mongoose';
import { Workspace } from '../models/Workspace.js';
import { WORKSPACE_ROLES, WorkspaceMember } from '../models/WorkspaceMember.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const ALL_ROLES = Object.values(WORKSPACE_ROLES);

/**
 * Verifies workspace existence, membership for req.user, and allowed RBAC role.
 */
export function requireWorkspaceMember(allowedRoles = ALL_ROLES) {
  return asyncHandler(async (req, _res, next) => {
    const { workspaceId } = req.params;

    if (!mongoose.isValidObjectId(workspaceId)) {
      throw new AppError('Invalid workspace ID', 400, 'INVALID_IDENTIFIER');
    }

    const [workspace, membership] = await Promise.all([
      Workspace.findById(workspaceId),
      WorkspaceMember.findOne({ workspaceId, userId: req.user.id }),
    ]);

    if (!workspace) {
      throw new AppError('Workspace not found', 404, 'WORKSPACE_NOT_FOUND');
    }

    if (!membership) {
      throw new AppError('You do not have access to this workspace', 403, 'WORKSPACE_FORBIDDEN');
    }

    if (!allowedRoles.includes(membership.role)) {
      throw new AppError(
        `Role '${membership.role}' is not authorized for this operation`,
        403,
        'INSUFFICIENT_ROLE'
      );
    }

    req.workspace = workspace;
    req.workspaceMembership = membership;
    next();
  });
}
