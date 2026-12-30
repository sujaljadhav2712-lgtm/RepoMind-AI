import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { PasswordResetToken } from '../models/PasswordResetToken.js';
import { RefreshToken } from '../models/RefreshToken.js';
import { User } from '../models/User.js';
import { AppError } from '../utils/AppError.js';
import { generateRandomToken, sha256 } from '../utils/crypto.js';

const BCRYPT_ROUNDS = 12;
const RESET_TOKEN_TTL_MS = 15 * 60 * 1000;

function parseDurationMs(durationStr, fallbackMs) {
  const match = /^(\d+)([smhd])$/.exec(String(durationStr || '').trim());
  if (!match) {
    return fallbackMs;
  }
  const amount = Number(match[1]);
  const multipliers = {
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
    d: 24 * 60 * 60 * 1000,
  };
  return amount * multipliers[match[2]];
}

export function sanitizeUser(userDoc) {
  const obj = typeof userDoc.toJSON === 'function' ? userDoc.toJSON() : { ...userDoc };
  delete obj.passwordHash;
  if (obj.github) {
    delete obj.github.accessTokenEncrypted;
  }
  return obj;
}

function signAccessToken(user) {
  return jwt.sign(
    {
      sub: user._id.toString(),
      email: user.email,
      type: 'access',
    },
    env.auth.jwtAccessSecret,
    { expiresIn: env.auth.accessExpiresIn }
  );
}

function signRefreshToken(user, familyId) {
  return jwt.sign(
    {
      sub: user._id.toString(),
      familyId,
      jti: crypto.randomUUID(),
      type: 'refresh',
    },
    env.auth.jwtRefreshSecret,
    { expiresIn: env.auth.refreshExpiresIn }
  );
}

async function createSessionTokens(user, { familyId = crypto.randomUUID(), userAgent = '', ipAddress = '' } = {}) {
  const accessToken = signAccessToken(user);
  const refreshToken = signRefreshToken(user, familyId);
  const refreshTtlMs = parseDurationMs(env.auth.refreshExpiresIn, 7 * 24 * 60 * 60 * 1000);

  await RefreshToken.create({
    userId: user._id,
    tokenHash: sha256(refreshToken),
    familyId,
    expiresAt: new Date(Date.now() + refreshTtlMs),
    userAgent,
    ipAddress,
  });

  return { accessToken, refreshToken, familyId };
}

export async function registerUser({ name, email, password, userAgent = '', ipAddress = '' }) {
  const normalizedEmail = email.toLowerCase().trim();
  const existing = await User.findOne({ email: normalizedEmail });
  if (existing) {
    throw new AppError('An account with this email already exists', 409, 'EMAIL_IN_USE');
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const user = await User.create({
    name: name.trim(),
    email: normalizedEmail,
    passwordHash,
    lastLoginAt: new Date(),
  });

  const tokens = await createSessionTokens(user, { userAgent, ipAddress });
  logger.info('User registered', { userId: user._id.toString() });

  return {
    user: sanitizeUser(user),
    ...tokens,
  };
}

export async function loginUser({ email, password, userAgent = '', ipAddress = '' }) {
  const normalizedEmail = email.toLowerCase().trim();
  const user = await User.findOne({ email: normalizedEmail }).select('+passwordHash');

  if (!user) {
    throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
  }

  const isMatch = await bcrypt.compare(password, user.passwordHash);
  if (!isMatch) {
    throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
  }

  user.lastLoginAt = new Date();
  await user.save();

  const tokens = await createSessionTokens(user, { userAgent, ipAddress });
  logger.info('User logged in', { userId: user._id.toString() });

  return {
    user: sanitizeUser(user),
    ...tokens,
  };
}

export async function refreshUserSession({ rawRefreshToken, userAgent = '', ipAddress = '' }) {
  if (!rawRefreshToken) {
    throw new AppError('Refresh token missing', 401, 'REFRESH_TOKEN_MISSING');
  }

  let payload;
  try {
    payload = jwt.verify(rawRefreshToken, env.auth.jwtRefreshSecret);
  } catch {
    throw new AppError('Invalid or expired refresh token', 401, 'INVALID_REFRESH_TOKEN');
  }

  if (payload?.type !== 'refresh' || !payload?.sub || !payload?.familyId) {
    throw new AppError('Invalid refresh token payload', 401, 'INVALID_REFRESH_TOKEN');
  }

  const tokenHash = sha256(rawRefreshToken);
  const stored = await RefreshToken.findOne({ tokenHash });

  if (!stored) {
    throw new AppError('Refresh session not found', 401, 'INVALID_REFRESH_TOKEN');
  }

  // Reuse detection: if a previously rotated/revoked token is replayed, revoke entire token family
  if (stored.revokedAt) {
    await RefreshToken.updateMany(
      { familyId: stored.familyId, revokedAt: null },
      { $set: { revokedAt: new Date() } }
    );
    logger.warn('Refresh token reuse detected; revoked session family', {
      userId: stored.userId.toString(),
      familyId: stored.familyId,
    });
    throw new AppError('Refresh token reuse detected; please log in again', 401, 'REFRESH_TOKEN_REUSED');
  }

  if (stored.expiresAt <= new Date()) {
    throw new AppError('Refresh token expired', 401, 'REFRESH_TOKEN_EXPIRED');
  }

  const user = await User.findById(stored.userId);
  if (!user) {
    throw new AppError('Account no longer exists', 401, 'UNAUTHORIZED');
  }

  const nextTokens = await createSessionTokens(user, {
    familyId: stored.familyId,
    userAgent,
    ipAddress,
  });

  stored.revokedAt = new Date();
  stored.replacedByTokenHash = sha256(nextTokens.refreshToken);
  await stored.save();

  return {
    user: sanitizeUser(user),
    ...nextTokens,
  };
}

export async function logoutUserSession({ rawRefreshToken }) {
  if (!rawRefreshToken) {
    return;
  }
  const tokenHash = sha256(rawRefreshToken);
  await RefreshToken.findOneAndUpdate(
    { tokenHash, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );
}

export async function changeUserPassword({ userId, currentPassword, newPassword }) {
  const user = await User.findById(userId).select('+passwordHash');
  if (!user) {
    throw new AppError('User not found', 404, 'USER_NOT_FOUND');
  }

  const isMatch = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!isMatch) {
    throw new AppError('Current password is incorrect', 400, 'INVALID_CURRENT_PASSWORD');
  }

  user.passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
  await user.save();

  // Revoke all active refresh sessions after password change
  await RefreshToken.updateMany(
    { userId: user._id, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );

  logger.info('User changed password and active refresh tokens revoked', { userId });
}

export async function requestPasswordReset({ email, onResetTokenGenerated } = {}) {
  const normalizedEmail = email.toLowerCase().trim();
  const user = await User.findOne({ email: normalizedEmail });

  if (!user) {
    // Always return uniform response to avoid email enumeration
    return {
      accepted: true,
      message: 'If an account matches that email, password reset instructions have been issued.',
    };
  }

  // Invalidate prior unused tokens for this user
  await PasswordResetToken.updateMany(
    { userId: user._id, usedAt: null },
    { $set: { usedAt: new Date() } }
  );

  const rawToken = generateRandomToken(32);
  await PasswordResetToken.create({
    userId: user._id,
    tokenHash: sha256(rawToken),
    expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS),
  });

  if (typeof onResetTokenGenerated === 'function') {
    await onResetTokenGenerated({ user, rawToken });
  } else if (!env.isProduction) {
    logger.info('Password reset token generated (dev mode, no SMTP configured)', {
      userId: user._id.toString(),
      resetUrl: `${env.appBaseUrl}/reset-password?token=${rawToken}`,
    });
  }

  return {
    accepted: true,
    message: 'If an account matches that email, password reset instructions have been issued.',
  };
}

export async function resetUserPassword({ token, newPassword }) {
  const tokenHash = sha256(token);
  const resetDoc = await PasswordResetToken.findOne({
    tokenHash,
    usedAt: null,
    expiresAt: { $gt: new Date() },
  });

  if (!resetDoc) {
    throw new AppError('Invalid or expired password reset token', 400, 'INVALID_RESET_TOKEN');
  }

  const user = await User.findById(resetDoc.userId).select('+passwordHash');
  if (!user) {
    throw new AppError('Account no longer exists', 404, 'USER_NOT_FOUND');
  }

  user.passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
  await user.save();

  resetDoc.usedAt = new Date();
  await resetDoc.save();

  // Revoke all refresh tokens after reset
  await RefreshToken.updateMany(
    { userId: user._id, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );

  logger.info('Password reset completed', { userId: user._id.toString() });
}
