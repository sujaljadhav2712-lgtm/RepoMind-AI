import { env } from '../config/env.js';
import {
  completeGitHubOAuth,
  disconnectGitHubAccount,
  initiateGitHubOAuth,
} from '../services/githubAccount.service.js';
import { listUserGitHubRepositories } from '../services/repository.service.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const OAUTH_STATE_COOKIE = 'repomind_github_oauth_state';

function safeRedirectPath(rawPath) {
  if (typeof rawPath !== 'string' || !rawPath.startsWith('/') || rawPath.startsWith('//')) {
    return '/settings/github';
  }
  return rawPath;
}

export function createGitHubController(deps = {}) {
  const githubService = deps.githubService;

  const startOAuth = asyncHandler(async (req, res) => {
    const redirectTo = safeRedirectPath(req.query.redirectTo);
    const { authorizeUrl, nonce } = initiateGitHubOAuth({
      userId: req.user.id,
      redirectTo,
      githubService,
    });

    res.cookie(OAUTH_STATE_COOKIE, nonce, {
      httpOnly: true,
      secure: env.auth.cookieSecure,
      sameSite: 'lax',
      path: '/api/v1/github/oauth',
      maxAge: 10 * 60 * 1000,
    });

    if (req.query.mode === 'redirect') {
      return res.redirect(302, authorizeUrl);
    }

    return res.status(200).json({
      success: true,
      data: { authorizeUrl },
    });
  });

  const oauthCallback = asyncHandler(async (req, res) => {
    const cookieNonce = req.cookies?.[OAUTH_STATE_COOKIE];

    res.clearCookie(OAUTH_STATE_COOKIE, {
      httpOnly: true,
      secure: env.auth.cookieSecure,
      sameSite: 'lax',
      path: '/api/v1/github/oauth',
    });

    if (req.query.error) {
      const reason = String(req.query.error_description || req.query.error);
      if (req.query.format === 'json') {
        throw new AppError(`GitHub OAuth failed: ${reason}`, 400, 'GITHUB_OAUTH_DENIED');
      }
      return res.redirect(
        302,
        `${env.appBaseUrl}/settings/github?status=error&reason=${encodeURIComponent(reason)}`
      );
    }

    const { code, state } = req.query;
    const { user, redirectTo } = await completeGitHubOAuth({
      code,
      state,
      cookieNonce,
      githubService,
    });

    if (req.query.format === 'json') {
      return res.status(200).json({
        success: true,
        data: { user, redirectTo },
      });
    }

    return res.redirect(302, `${env.appBaseUrl}${safeRedirectPath(redirectTo)}?status=connected`);
  });

  const disconnect = asyncHandler(async (req, res) => {
    const user = await disconnectGitHubAccount(req.user.id);
    res.status(200).json({
      success: true,
      data: { user },
    });
  });

  const listGitHubRepositories = asyncHandler(async (req, res) => {
    const repositories = await listUserGitHubRepositories(req.user.id, req.query, {
      githubService,
    });
    res.status(200).json({
      success: true,
      data: { repositories },
    });
  });

  return {
    startOAuth,
    oauthCallback,
    disconnect,
    listGitHubRepositories,
  };
}
