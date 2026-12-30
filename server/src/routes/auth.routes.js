import { Router } from 'express';
import { z } from 'zod';
import {
  changePassword,
  createForgotPasswordController,
  getCsrf,
  getCurrentUser,
  login,
  logout,
  refresh,
  register,
  resetPassword,
} from '../controllers/auth.controller.js';
import { requireAuth } from '../middlewares/auth.js';
import { requireCsrf } from '../middlewares/csrf.js';
import { createAuthRateLimiter } from '../middlewares/rateLimiter.js';
import { validate } from '../middlewares/validate.js';

const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password must be at most 128 characters')
  .regex(/[A-Za-z]/, 'Password must contain at least one letter')
  .regex(/\d/, 'Password must contain at least one number');

const registerSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(160),
  password: passwordSchema,
});

const loginSchema = z.object({
  email: z.string().trim().email().max(160),
  password: z.string().min(1).max(128),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: passwordSchema,
});

const forgotPasswordSchema = z.object({
  email: z.string().trim().email().max(160),
});

const resetPasswordSchema = z.object({
  token: z.string().trim().min(16).max(256),
  newPassword: passwordSchema,
});

export function createAuthRouter(deps = {}) {
  const router = Router();
  const authLimiter = createAuthRateLimiter();

  router.get('/csrf', getCsrf);
  router.post('/register', authLimiter, validate({ body: registerSchema }), register);
  router.post('/login', authLimiter, validate({ body: loginSchema }), login);
  router.post('/refresh', authLimiter, requireCsrf, refresh);
  router.post('/logout', requireCsrf, logout);
  router.get('/me', requireAuth, getCurrentUser);

  router.post(
    '/change-password',
    requireAuth,
    requireCsrf,
    validate({ body: changePasswordSchema }),
    changePassword
  );

  router.post(
    '/forgot-password',
    authLimiter,
    validate({ body: forgotPasswordSchema }),
    deps.onResetTokenGenerated ? createForgotPasswordController(deps) : createForgotPasswordController()
  );

  router.post(
    '/reset-password',
    authLimiter,
    validate({ body: resetPasswordSchema }),
    resetPassword
  );

  return router;
}

export default createAuthRouter();
