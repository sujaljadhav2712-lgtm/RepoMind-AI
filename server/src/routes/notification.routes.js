import { Router } from 'express';
import { z } from 'zod';
import {
  listNotifications,
  markAllRead,
  markRead,
} from '../controllers/notification.controller.js';
import { requireAuth } from '../middlewares/auth.js';
import { requireCsrf } from '../middlewares/csrf.js';
import { validate } from '../middlewares/validate.js';

const readAllSchema = z
  .object({
    workspaceId: z.string().trim().optional().nullable(),
  })
  .optional();

export function createNotificationRouter() {
  const router = Router();
  router.use(requireAuth);
  router.use(requireCsrf);

  router.get('/', listNotifications);
  router.patch('/:notificationId/read', markRead);
  router.post('/read-all', validate({ body: readAllSchema }), markAllRead);

  return router;
}

export default createNotificationRouter();
