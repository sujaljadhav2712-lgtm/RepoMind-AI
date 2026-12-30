import { Router } from 'express';
import { z } from 'zod';
import {
  addMember,
  create,
  createDeleteWorkspaceController,
  getMembers,
  getOne,
  list,
  removeMember,
  update,
  updateMemberRole,
} from '../controllers/workspace.controller.js';
import { requireAuth } from '../middlewares/auth.js';
import { requireCsrf } from '../middlewares/csrf.js';
import { validate } from '../middlewares/validate.js';
import { requireWorkspaceMember } from '../middlewares/workspaceAuth.js';
import { WORKSPACE_ROLES } from '../models/WorkspaceMember.js';

const createWorkspaceSchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(500).optional(),
});

const updateWorkspaceSchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    description: z.string().trim().max(500).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided',
  });

const addMemberSchema = z.object({
  email: z.string().trim().email().max(160),
  role: z.enum([WORKSPACE_ROLES.OWNER, WORKSPACE_ROLES.ADMIN, WORKSPACE_ROLES.DEVELOPER]).default(
    WORKSPACE_ROLES.DEVELOPER
  ),
});

const updateMemberRoleSchema = z.object({
  role: z.enum([WORKSPACE_ROLES.OWNER, WORKSPACE_ROLES.ADMIN, WORKSPACE_ROLES.DEVELOPER]),
});

const memberUserIdParamsSchema = z.object({
  workspaceId: z.string().trim().min(1),
  userId: z.string().trim().regex(/^[0-9a-fA-F]{24}$/, 'Invalid user ID'),
});

export function createWorkspaceRouter(deps = {}) {
  const router = Router();
  router.use(requireAuth);
  router.use(requireCsrf);

  router.get('/', list);
  router.post('/', validate({ body: createWorkspaceSchema }), create);

  router.get(
    '/:workspaceId',
    requireWorkspaceMember([WORKSPACE_ROLES.OWNER, WORKSPACE_ROLES.ADMIN, WORKSPACE_ROLES.DEVELOPER]),
    getOne
  );

  router.patch(
    '/:workspaceId',
    requireWorkspaceMember([WORKSPACE_ROLES.OWNER, WORKSPACE_ROLES.ADMIN]),
    validate({ body: updateWorkspaceSchema }),
    update
  );

  router.delete(
    '/:workspaceId',
    requireWorkspaceMember([WORKSPACE_ROLES.OWNER]),
    createDeleteWorkspaceController({ onDeleteCleanup: deps.onWorkspaceDeleteCleanup })
  );

  router.get(
    '/:workspaceId/members',
    requireWorkspaceMember([WORKSPACE_ROLES.OWNER, WORKSPACE_ROLES.ADMIN, WORKSPACE_ROLES.DEVELOPER]),
    getMembers
  );

  router.post(
    '/:workspaceId/members',
    requireWorkspaceMember([WORKSPACE_ROLES.OWNER, WORKSPACE_ROLES.ADMIN]),
    validate({ body: addMemberSchema }),
    addMember
  );

  router.patch(
    '/:workspaceId/members/:userId',
    requireWorkspaceMember([WORKSPACE_ROLES.OWNER, WORKSPACE_ROLES.ADMIN]),
    validate({ params: memberUserIdParamsSchema, body: updateMemberRoleSchema }),
    updateMemberRole
  );

  router.delete(
    '/:workspaceId/members/:userId',
    requireWorkspaceMember([WORKSPACE_ROLES.OWNER, WORKSPACE_ROLES.ADMIN]),
    validate({ params: memberUserIdParamsSchema }),
    removeMember
  );

  return router;
}

export default createWorkspaceRouter();
