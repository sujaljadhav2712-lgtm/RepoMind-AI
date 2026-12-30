import { logger } from '../config/logger.js';
import { User } from '../models/User.js';
import { AppError } from '../utils/AppError.js';
import { decryptText, encryptText } from '../utils/crypto.js';
import { sanitizeUser } from './auth.service.js';
import { defaultGitHubService } from './github.service.js';

export function initiateGitHubOAuth({ userId, redirectTo, githubService = defaultGitHubService }) {
  return githubService.createOAuthAuthorizeUrl({ userId, redirectTo });
}

export async function completeGitHubOAuth({
  code,
  state,
  cookieNonce,
  githubService = defaultGitHubService,
}) {
  const { userId, redirectTo } = githubService.verifyOAuthState({ state, cookieNonce });
  const tokenResult = await githubService.exchangeCodeForToken(code);
  const ghUser = await githubService.getAuthenticatedUser(tokenResult.accessToken);

  const existingOtherUser = await User.findOne({
    'github.githubId': ghUser.githubId,
    _id: { $ne: userId },
  });

  if (existingOtherUser) {
    throw new AppError(
      'This GitHub account is already connected to another RepoMind user',
      409,
      'GITHUB_ACCOUNT_ALREADY_LINKED'
    );
  }

  const encryptedToken = encryptText(tokenResult.accessToken);

  const updatedUser = await User.findByIdAndUpdate(
    userId,
    {
      $set: {
        github: {
          connected: true,
          githubId: ghUser.githubId,
          username: ghUser.username,
          email: ghUser.email || undefined,
          avatarUrl: ghUser.avatarUrl,
          profileUrl: ghUser.profileUrl,
          scope: tokenResult.scope,
          accessTokenEncrypted: encryptedToken,
          connectedAt: new Date(),
          tokenStatus: 'active',
        },
      },
    },
    { new: true }
  );

  if (!updatedUser) {
    throw new AppError('RepoMind user account not found', 404, 'USER_NOT_FOUND');
  }

  logger.info('GitHub account connected', {
    userId,
    githubUsername: ghUser.username,
  });

  return {
    user: sanitizeUser(updatedUser),
    redirectTo,
  };
}

export async function disconnectGitHubAccount(userId) {
  const updatedUser = await User.findByIdAndUpdate(
    userId,
    {
      $set: {
        'github.connected': false,
        'github.tokenStatus': 'disconnected',
        'github.scope': '',
      },
      $unset: {
        'github.githubId': 1,
        'github.username': 1,
        'github.email': 1,
        'github.avatarUrl': 1,
        'github.profileUrl': 1,
        'github.accessTokenEncrypted': 1,
        'github.connectedAt': 1,
      },
    },
    { new: true }
  );

  if (!updatedUser) {
    throw new AppError('User not found', 404, 'USER_NOT_FOUND');
  }

  logger.info('GitHub account disconnected', { userId });
  return sanitizeUser(updatedUser);
}

export async function getUserGitHubAccessToken(userId, { required = true } = {}) {
  const user = await User.findById(userId).select('+github.accessTokenEncrypted');
  if (!user) {
    throw new AppError('User not found', 404, 'USER_NOT_FOUND');
  }

  const gh = user.github;
  if (!gh?.connected || !gh?.accessTokenEncrypted) {
    if (required) {
      throw new AppError(
        'GitHub account is not connected. Connect GitHub in Settings first.',
        400,
        'GITHUB_NOT_CONNECTED'
      );
    }
    return null;
  }

  if (gh.tokenStatus !== 'active') {
    if (required) {
      throw new AppError(
        'GitHub credentials are invalid or revoked. Please reconnect GitHub.',
        401,
        'GITHUB_TOKEN_INVALID'
      );
    }
    return null;
  }

  try {
    return decryptText(gh.accessTokenEncrypted);
  } catch {
    await markGitHubTokenStatus(userId, 'invalid');
    if (required) {
      throw new AppError(
        'Stored GitHub credentials could not be decrypted. Please reconnect GitHub.',
        401,
        'GITHUB_TOKEN_INVALID'
      );
    }
    return null;
  }
}

export async function markGitHubTokenStatus(userId, tokenStatus) {
  await User.updateOne(
    { _id: userId },
    { $set: { 'github.tokenStatus': tokenStatus } }
  );
}
