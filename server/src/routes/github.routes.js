import { Router } from 'express';
import { z } from 'zod';
import { createGitHubController } from '../controllers/github.controller.js';
import { requireAuth } from '../middlewares/auth.js';
import { requireCsrf } from '../middlewares/csrf.js';
import { validate } from '../middlewares/validate.js';

const callbackQuerySchema = z.object({
  code: z.string().trim().min(1).optional(),
  state: z.string().trim().min(1).optional(),
  error: z.string().trim().optional(),
  error_description: z.string().trim().optional(),
  format: z.enum(['json']).optional(),
});

export function createGitHubRouter(deps = {}) {
  const router = Router();
  const controller = createGitHubController(deps);

  router.get('/oauth/start', requireAuth, controller.startOAuth);
  router.get('/oauth/callback', validate({ query: callbackQuerySchema }), controller.oauthCallback);
  router.post('/disconnect', requireAuth, requireCsrf, controller.disconnect);
  router.get('/repositories', requireAuth, controller.listGitHubRepositories);

  return router;
}

export default createGitHubRouter();
