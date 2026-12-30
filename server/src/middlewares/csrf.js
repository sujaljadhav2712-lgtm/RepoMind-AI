import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';
import { generateRandomToken, safeCompare } from '../utils/crypto.js';

export const CSRF_COOKIE_NAME = 'repomind_csrf';
export const CSRF_HEADER_NAME = 'x-csrf-token';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function generateCsrfToken() {
  return generateRandomToken(24);
}

export function setCsrfCookie(res, token) {
  res.cookie(CSRF_COOKIE_NAME, token, {
    httpOnly: false, // Readable by same-origin client; also returned in auth responses for cross-origin SPAs
    secure: env.auth.cookieSecure,
    sameSite: env.auth.cookieSameSite,
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

export function clearCsrfCookie(res) {
  res.clearCookie(CSRF_COOKIE_NAME, {
    httpOnly: false,
    secure: env.auth.cookieSecure,
    sameSite: env.auth.cookieSameSite,
    path: '/',
  });
}

/**
 * Double-submit cookie CSRF protection for cookie-authenticated state-changing requests.
 */
export function requireCsrf(req, _res, next) {
  if (SAFE_METHODS.has(req.method)) {
    return next();
  }

  // Allow Bearer-only API clients without cookies if no session cookie is attached
  const hasSessionCookies = Boolean(req.cookies?.repomind_access || req.cookies?.repomind_refresh);
  const authHeader = req.headers.authorization;
  if (!hasSessionCookies && authHeader && authHeader.startsWith('Bearer ')) {
    return next();
  }

  const cookieToken = req.cookies?.[CSRF_COOKIE_NAME];
  const headerToken = req.headers[CSRF_HEADER_NAME];

  if (
    typeof cookieToken !== 'string' ||
    typeof headerToken !== 'string' ||
    !cookieToken ||
    !safeCompare(cookieToken, headerToken)
  ) {
    return next(new AppError('Invalid or missing CSRF token', 403, 'CSRF_TOKEN_INVALID'));
  }

  return next();
}
