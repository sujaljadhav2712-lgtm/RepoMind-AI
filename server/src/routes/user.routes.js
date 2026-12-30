import { Router } from 'express';
import { z } from 'zod';
import { getMe, updateMe } from '../controllers/user.controller.js';
import { requireAuth } from '../middlewares/auth.js';
import { requireCsrf } from '../middlewares/csrf.js';
import { validate } from '../middlewares/validate.js';

const updateProfileSchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    bio: z.string().trim().max(300).optional(),
    avatarUrl: z
      .string()
      .trim()
      .max(500)
      .refine((val) => val === '' || /^https?:\/\//.test(val), {
        message: 'avatarUrl must be a valid http(s) URL',
      })
      .optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one profile field must be provided',
  });

export function createUserRouter() {
  const router = Router();
  router.use(requireAuth);

  router.get('/me', getMe);
  router.patch('/me', requireCsrf, validate({ body: updateProfileSchema }), updateMe);

  return router;
}

export default createUserRouter();
