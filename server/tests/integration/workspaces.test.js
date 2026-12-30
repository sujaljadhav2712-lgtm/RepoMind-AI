import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { clearTestDb, startTestDb, stopTestDb } from '../helpers/mongoTestDb.js';

async function registerAgent(app, { name, email }) {
  const agent = request.agent(app);
  const res = await agent.post('/api/v1/auth/register').send({
    name,
    email,
    password: 'Password123',
  });
  return {
    agent,
    user: res.body.data.user,
    csrf: res.body.data.csrfToken,
  };
}

describe('Phase 1 Workspaces & RBAC API', () => {
  let app;

  beforeAll(async () => {
    await startTestDb();
    app = createApp();
  }, 60000);

  afterAll(async () => {
    await stopTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  it('performs workspace CRUD and prevents cross-workspace access', async () => {
    const owner = await registerAgent(app, { name: 'Owner', email: 'owner@ws.dev' });
    const outsider = await registerAgent(app, { name: 'Outsider', email: 'outsider@ws.dev' });

    const createRes = await owner.agent
      .post('/api/v1/workspaces')
      .set('X-CSRF-Token', owner.csrf)
      .send({ name: 'Platform Core', description: 'Core microservices' });

    expect(createRes.status).toBe(201);
    const workspaceId = createRes.body.data.workspace._id;
    expect(createRes.body.data.workspace.role).toBe('owner');

    // Outsider cannot read or list Owner's workspace
    const outsiderGet = await outsider.agent.get(`/api/v1/workspaces/${workspaceId}`);
    expect(outsiderGet.status).toBe(403);
    expect(outsiderGet.body.error.code).toBe('WORKSPACE_FORBIDDEN');

    const outsiderList = await outsider.agent.get('/api/v1/workspaces');
    expect(outsiderList.status).toBe(200);
    expect(outsiderList.body.data.workspaces).toHaveLength(0);

    // Owner updates workspace
    const updateRes = await owner.agent
      .patch(`/api/v1/workspaces/${workspaceId}`)
      .set('X-CSRF-Token', owner.csrf)
      .send({ name: 'Platform Core v2' });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.data.workspace.name).toBe('Platform Core v2');

    // Owner deletes workspace
    const deleteRes = await owner.agent
      .delete(`/api/v1/workspaces/${workspaceId}`)
      .set('X-CSRF-Token', owner.csrf);
    expect(deleteRes.status).toBe(200);

    const afterDelete = await owner.agent.get(`/api/v1/workspaces/${workspaceId}`);
    expect(afterDelete.status).toBe(404);
  });

  it('enforces Owner, Admin, and Developer RBAC rules for members and workspace operations', async () => {
    const owner = await registerAgent(app, { name: 'Owner', email: 'owner@rbac.dev' });
    const admin = await registerAgent(app, { name: 'Admin', email: 'admin@rbac.dev' });
    const dev = await registerAgent(app, { name: 'Dev', email: 'dev@rbac.dev' });

    const wsRes = await owner.agent
      .post('/api/v1/workspaces')
      .set('X-CSRF-Token', owner.csrf)
      .send({ name: 'RBAC Team' });
    const workspaceId = wsRes.body.data.workspace._id;

    // Owner adds Admin and Developer
    const addAdmin = await owner.agent
      .post(`/api/v1/workspaces/${workspaceId}/members`)
      .set('X-CSRF-Token', owner.csrf)
      .send({ email: 'admin@rbac.dev', role: 'admin' });
    expect(addAdmin.status).toBe(201);

    const addDev = await owner.agent
      .post(`/api/v1/workspaces/${workspaceId}/members`)
      .set('X-CSRF-Token', owner.csrf)
      .send({ email: 'dev@rbac.dev', role: 'developer' });
    expect(addDev.status).toBe(201);

    // Developer can view workspace and members
    const devGet = await dev.agent.get(`/api/v1/workspaces/${workspaceId}`);
    expect(devGet.status).toBe(200);
    expect(devGet.body.data.workspace.role).toBe('developer');

    const devMembers = await dev.agent.get(`/api/v1/workspaces/${workspaceId}/members`);
    expect(devMembers.status).toBe(200);
    expect(devMembers.body.data.members).toHaveLength(3);

    // Developer CANNOT update workspace, add members, or delete workspace
    const devUpdate = await dev.agent
      .patch(`/api/v1/workspaces/${workspaceId}`)
      .set('X-CSRF-Token', dev.csrf)
      .send({ name: 'Hijacked' });
    expect(devUpdate.status).toBe(403);
    expect(devUpdate.body.error.code).toBe('INSUFFICIENT_ROLE');

    // Admin CAN update workspace, CANNOT delete workspace, CANNOT remove Owner
    const adminUpdate = await admin.agent
      .patch(`/api/v1/workspaces/${workspaceId}`)
      .set('X-CSRF-Token', admin.csrf)
      .send({ description: 'Updated by admin' });
    expect(adminUpdate.status).toBe(200);

    const adminDelete = await admin.agent
      .delete(`/api/v1/workspaces/${workspaceId}`)
      .set('X-CSRF-Token', admin.csrf);
    expect(adminDelete.status).toBe(403);

    const adminRemoveOwner = await admin.agent
      .delete(`/api/v1/workspaces/${workspaceId}/members/${owner.user._id}`)
      .set('X-CSRF-Token', admin.csrf);
    expect(adminRemoveOwner.status).toBe(403);

    // Owner cannot demote the last owner
    const demoteLastOwner = await owner.agent
      .patch(`/api/v1/workspaces/${workspaceId}/members/${owner.user._id}`)
      .set('X-CSRF-Token', owner.csrf)
      .send({ role: 'admin' });
    expect(demoteLastOwner.status).toBe(400);
    expect(demoteLastOwner.body.error.code).toBe('LAST_OWNER_REQUIRED');

    // Owner removes Developer cleanly
    const removeDev = await owner.agent
      .delete(`/api/v1/workspaces/${workspaceId}/members/${dev.user._id}`)
      .set('X-CSRF-Token', owner.csrf);
    expect(removeDev.status).toBe(200);

    const devAfterRemoval = await dev.agent.get(`/api/v1/workspaces/${workspaceId}`);
    expect(devAfterRemoval.status).toBe(403);
  });
});
