import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { User } from '../models/User.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const ACCESS_COOKIE_NAME = 'repomind_access';
export const REFRESH_COOKIE_NAME = 'repomind_refresh';

export function extractAccessToken(req) {
  if (req.cookies?.[ACCESS_COOKIE_NAME]) {
    return req.cookies[ACCESS_COOKIE_NAME];
  }
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    return header.slice(7).trim();
  }
  return null;
}

export const requireAuth = asyncHandler(async (req, _res, next) => {
  const token = extractAccessToken(req);
  if (!token) {
    throw new AppError('Authentication required', 401, 'UNAUTHORIZED');
  }

  let payload;
  try {
    payload = jwt.verify(token, env.auth.jwtAccessSecret);
  } catch {
    throw new AppError('Invalid or expired access token', 401, 'INVALID_TOKEN');
  }

  if (payload?.type !== 'access' || !payload?.sub) {
    throw new AppError('Invalid token payload', 401, 'INVALID_TOKEN');
  }

  const user = await User.findById(payload.sub);
  if (!user) {
    throw new AppError('Account no longer exists', 401, 'UNAUTHORIZED');
  }

  req.user = {
    id: user._id.toString(),
    email: user.email,
    name: user.name,
    doc: user,
  };

  next();
});
