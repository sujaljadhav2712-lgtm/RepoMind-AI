import { env } from '../config/env.js';
import {
  ACCESS_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
} from '../middlewares/auth.js';
import {
  clearCsrfCookie,
  CSRF_COOKIE_NAME,
  generateCsrfToken,
  setCsrfCookie,
} from '../middlewares/csrf.js';
import {
  changeUserPassword,
  loginUser,
  logoutUserSession,
  refreshUserSession,
  registerUser,
  requestPasswordReset,
  resetUserPassword,
  sanitizeUser,
} from '../services/auth.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

function setSessionCookies(res, { accessToken, refreshToken, csrfToken }) {
  res.cookie(ACCESS_COOKIE_NAME, accessToken, {
    httpOnly: true,
    secure: env.auth.cookieSecure,
    sameSite: env.auth.cookieSameSite,
    path: '/',
    maxAge: 15 * 60 * 1000,
  });

  res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    httpOnly: true,
    secure: env.auth.cookieSecure,
    sameSite: env.auth.cookieSameSite,
    path: '/api/v1/auth',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });

  setCsrfCookie(res, csrfToken);
}

function clearSessionCookies(res) {
  res.clearCookie(ACCESS_COOKIE_NAME, {
    httpOnly: true,
    secure: env.auth.cookieSecure,
    sameSite: env.auth.cookieSameSite,
    path: '/',
  });

  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: env.auth.cookieSecure,
    sameSite: env.auth.cookieSameSite,
    path: '/api/v1/auth',
  });

  clearCsrfCookie(res);
}

export const getCsrf = asyncHandler(async (req, res) => {
  const csrfToken = req.cookies?.[CSRF_COOKIE_NAME] || generateCsrfToken();
  setCsrfCookie(res, csrfToken);
  res.status(200).json({ success: true, data: { csrfToken } });
});

export const register = asyncHandler(async (req, res) => {
  const result = await registerUser({
    ...req.body,
    userAgent: req.get('user-agent') || '',
    ipAddress: req.ip || '',
  });

  const csrfToken = generateCsrfToken();
  setSessionCookies(res, {
    accessToken: result.accessToken,
    refreshToken: result.refreshToken,
    csrfToken,
  });

  res.status(201).json({
    success: true,
    data: {
      user: result.user,
      csrfToken,
    },
  });
});

export const login = asyncHandler(async (req, res) => {
  const result = await loginUser({
    ...req.body,
    userAgent: req.get('user-agent') || '',
    ipAddress: req.ip || '',
  });

  const csrfToken = generateCsrfToken();
  setSessionCookies(res, {
    accessToken: result.accessToken,
    refreshToken: result.refreshToken,
    csrfToken,
  });

  res.status(200).json({
    success: true,
    data: {
      user: result.user,
      csrfToken,
    },
  });
});

export const refresh = asyncHandler(async (req, res) => {
  const rawRefreshToken = req.cookies?.[REFRESH_COOKIE_NAME];
  const result = await refreshUserSession({
    rawRefreshToken,
    userAgent: req.get('user-agent') || '',
    ipAddress: req.ip || '',
  });

  const csrfToken = generateCsrfToken();
  setSessionCookies(res, {
    accessToken: result.accessToken,
    refreshToken: result.refreshToken,
    csrfToken,
  });

  res.status(200).json({
    success: true,
    data: {
      user: result.user,
      csrfToken,
    },
  });
});

export const logout = asyncHandler(async (req, res) => {
  const rawRefreshToken = req.cookies?.[REFRESH_COOKIE_NAME];
  await logoutUserSession({ rawRefreshToken });
  clearSessionCookies(res);

  res.status(200).json({
    success: true,
    data: { message: 'Logged out successfully' },
  });
});

export const getCurrentUser = asyncHandler(async (req, res) => {
  const csrfToken = req.cookies?.[CSRF_COOKIE_NAME] || generateCsrfToken();
  setCsrfCookie(res, csrfToken);

  res.status(200).json({
    success: true,
    data: {
      user: sanitizeUser(req.user.doc),
      csrfToken,
    },
  });
});

export const changePassword = asyncHandler(async (req, res) => {
  await changeUserPassword({
    userId: req.user.id,
    currentPassword: req.body.currentPassword,
    newPassword: req.body.newPassword,
  });

  clearSessionCookies(res);

  res.status(200).json({
    success: true,
    data: { message: 'Password updated successfully. Please log in again.' },
  });
});

export function createForgotPasswordController(deps = {}) {
  return asyncHandler(async (req, res) => {
    const result = await requestPasswordReset({
      email: req.body.email,
      onResetTokenGenerated: deps.onResetTokenGenerated,
    });
    res.status(200).json({ success: true, data: result });
  });
}

export const forgotPassword = createForgotPasswordController();

export const resetPassword = asyncHandler(async (req, res) => {
  await resetUserPassword({
    token: req.body.token,
    newPassword: req.body.newPassword,
  });
  clearSessionCookies(res);
  res.status(200).json({
    success: true,
    data: { message: 'Password has been reset successfully.' },
  });
});
