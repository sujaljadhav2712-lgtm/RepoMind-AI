import path from 'node:path';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';
import { generateRandomToken, safeCompare } from '../utils/crypto.js';

const MAX_INLINE_FILE_BYTES = 512 * 1024; // 512 KB

const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.bmp', '.tiff',
  '.pdf', '.zip', '.gz', '.tar', '.7z', '.rar', '.jar', '.war',
  '.exe', '.dll', '.so', '.dylib', '.bin', '.dat', '.wasm',
  '.woff', '.woff2', '.ttf', '.otf', '.eot',
  '.mp3', '.mp4', '.wav', '.mov', '.avi', '.mkv', '.webm',
  '.sqlite', '.db',
]);

function isLikelyBinary(filePath, buffer) {
  const ext = path.extname(filePath || '').toLowerCase();
  if (BINARY_EXTENSIONS.has(ext)) {
    return true;
  }
  if (!buffer || buffer.length === 0) {
    return false;
  }
  const sampleLength = Math.min(buffer.length, 4096);
  let nonPrintable = 0;
  for (let i = 0; i < sampleLength; i += 1) {
    const byte = buffer[i];
    if (byte === 0) {
      return true;
    }
    if (byte < 7 || (byte > 14 && byte < 32)) {
      nonPrintable += 1;
    }
  }
  return nonPrintable / sampleLength > 0.15;
}

function sanitizeRepoPath(rawPath = '') {
  const cleaned = String(rawPath || '').replace(/^\/+|\/+$/g, '').trim();
  if (!cleaned) {
    return '';
  }
  const segments = cleaned.split('/');
  if (segments.some((seg) => seg === '..' || seg === '.')) {
    throw new AppError('Invalid repository file path', 400, 'INVALID_PATH');
  }
  return segments.map((s) => encodeURIComponent(s)).join('/');
}

/**
 * Creates a GitHub REST & OAuth client with injectable fetch and config for unit/integration testing.
 */
export function createGitHubService({
  fetchImpl = globalThis.fetch,
  config = env.github,
  authConfig = env.auth,
} = {}) {
  async function githubRequest(urlPath, { accessToken, method = 'GET', body } = {}) {
    const url = urlPath.startsWith('http') ? urlPath : `${config.apiBaseUrl}${urlPath}`;
    const headers = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'RepoMind-App',
      'X-GitHub-Api-Version': '2022-11-28',
    };
    if (accessToken) {
      headers.Authorization = `Bearer ${accessToken}`;
    }
    if (body) {
      headers['Content-Type'] = 'application/json';
    }

    const response = await fetchImpl(url, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });

    let data = null;
    const contentType = response.headers?.get?.('content-type') || '';
    if (contentType.includes('application/json')) {
      data = await response.json();
    } else {
      const text = await response.text();
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        data = { message: text };
      }
    }

    if (response.status === 401) {
      throw new AppError(
        'GitHub authorization token is invalid, expired, or revoked',
        401,
        'GITHUB_TOKEN_INVALID'
      );
    }

    if (response.status === 403 && response.headers?.get?.('x-ratelimit-remaining') === '0') {
      throw new AppError(
        'GitHub API rate limit exceeded. Please try again shortly.',
        429,
        'GITHUB_RATE_LIMIT'
      );
    }

    return { status: response.status, ok: response.ok, data };
  }

  function createOAuthAuthorizeUrl({ userId, redirectTo = '/settings/github' }) {
    if (!config.clientId || !config.clientSecret) {
      throw new AppError(
        'GitHub OAuth is not configured on this server',
        503,
        'GITHUB_OAUTH_NOT_CONFIGURED'
      );
    }

    const nonce = generateRandomToken(16);
    const state = jwt.sign(
      {
        sub: userId,
        nonce,
        redirectTo,
        type: 'github_oauth_state',
      },
      authConfig.jwtAccessSecret,
      { expiresIn: '10m' }
    );

    const params = new URLSearchParams({
      client_id: config.clientId,
      redirect_uri: config.callbackUrl,
      scope: 'read:user user:email repo',
      state,
    });

    return {
      authorizeUrl: `${config.oauthBaseUrl}/login/oauth/authorize?${params.toString()}`,
      state,
      nonce,
    };
  }

  function verifyOAuthState({ state, cookieNonce }) {
    if (!state || !cookieNonce) {
      throw new AppError('Missing GitHub OAuth state verification parameters', 400, 'OAUTH_STATE_INVALID');
    }

    let payload;
    try {
      payload = jwt.verify(state, authConfig.jwtAccessSecret);
    } catch {
      throw new AppError('Invalid or expired GitHub OAuth state', 400, 'OAUTH_STATE_INVALID');
    }

    if (
      payload?.type !== 'github_oauth_state' ||
      !payload?.sub ||
      !payload?.nonce ||
      !safeCompare(payload.nonce, cookieNonce)
    ) {
      throw new AppError('GitHub OAuth state mismatch', 400, 'OAUTH_STATE_INVALID');
    }

    return {
      userId: payload.sub,
      redirectTo: payload.redirectTo || '/settings/github',
    };
  }

  async function exchangeCodeForToken(code) {
    if (!config.clientId || !config.clientSecret) {
      throw new AppError(
        'GitHub OAuth is not configured on this server',
        503,
        'GITHUB_OAUTH_NOT_CONFIGURED'
      );
    }

    const response = await fetchImpl(`${config.oauthBaseUrl}/login/oauth/access_token`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        code,
        redirect_uri: config.callbackUrl,
      }),
    });

    const data = await response.json();
    if (!response.ok || data?.error || !data?.access_token) {
      throw new AppError(
        data?.error_description || 'Failed to exchange GitHub authorization code',
        400,
        'GITHUB_OAUTH_EXCHANGE_FAILED'
      );
    }

    return {
      accessToken: data.access_token,
      scope: data.scope || '',
      tokenType: data.token_type || 'bearer',
    };
  }

  async function getAuthenticatedUser(accessToken) {
    const userRes = await githubRequest('/user', { accessToken });
    if (!userRes.ok) {
      throw new AppError(
        userRes.data?.message || 'Failed to fetch GitHub user profile',
        userRes.status >= 400 ? userRes.status : 502,
        'GITHUB_API_ERROR'
      );
    }

    let email = userRes.data.email || null;
    if (!email) {
      const emailsRes = await githubRequest('/user/emails', { accessToken });
      if (emailsRes.ok && Array.isArray(emailsRes.data)) {
        const primary = emailsRes.data.find((e) => e.primary && e.verified) || emailsRes.data[0];
        email = primary?.email || null;
      }
    }

    return {
      githubId: String(userRes.data.id),
      username: userRes.data.login,
      name: userRes.data.name || userRes.data.login,
      email,
      avatarUrl: userRes.data.avatar_url || '',
      profileUrl: userRes.data.html_url || '',
    };
  }

  async function listAccessibleRepositories(accessToken, { page = 1, perPage = 30, search = '', visibility = 'all' } = {}) {
    const params = new URLSearchParams({
      page: String(page),
      per_page: String(Math.min(perPage, 100)),
      sort: 'updated',
      direction: 'desc',
      affiliation: 'owner,collaborator,organization_member',
    });

    if (visibility === 'public' || visibility === 'private') {
      params.set('visibility', visibility);
    }

    const res = await githubRequest(`/user/repos?${params.toString()}`, { accessToken });
    if (!res.ok || !Array.isArray(res.data)) {
      throw new AppError(
        res.data?.message || 'Failed to list GitHub repositories',
        res.status >= 400 ? res.status : 502,
        'GITHUB_API_ERROR'
      );
    }

    const needle = search.trim().toLowerCase();
    const mapped = res.data
      .map((repo) => ({
        githubRepoId: repo.id,
        owner: repo.owner?.login || repo.full_name?.split('/')[0],
        name: repo.name,
        fullName: repo.full_name,
        description: repo.description || '',
        isPrivate: Boolean(repo.private),
        htmlUrl: repo.html_url || '',
        defaultBranch: repo.default_branch || 'main',
        language: repo.language || 'Unknown',
        starsCount: repo.stargazers_count || 0,
        forksCount: repo.forks_count || 0,
        openIssuesCount: repo.open_issues_count || 0,
        sizeKb: repo.size || 0,
        updatedAt: repo.updated_at || null,
      }))
      .filter((repo) => {
        if (!needle) return true;
        return (
          repo.fullName.toLowerCase().includes(needle) ||
          repo.description.toLowerCase().includes(needle) ||
          repo.language.toLowerCase().includes(needle)
        );
      });

    return mapped;
  }

  async function getRepository(accessToken, owner, repo) {
    const res = await githubRequest(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
      { accessToken }
    );

    if (res.status === 404) {
      throw new AppError(
        'GitHub repository not found or access denied',
        404,
        'GITHUB_REPO_NOT_FOUND'
      );
    }
    if (!res.ok) {
      throw new AppError(
        res.data?.message || 'Failed to fetch repository metadata from GitHub',
        res.status >= 400 ? res.status : 502,
        'GITHUB_API_ERROR'
      );
    }

    const r = res.data;
    return {
      githubRepoId: r.id,
      owner: r.owner?.login || owner,
      name: r.name,
      fullName: r.full_name,
      description: r.description || '',
      isPrivate: Boolean(r.private),
      htmlUrl: r.html_url || '',
      defaultBranch: r.default_branch || 'main',
      language: r.language || 'Unknown',
      starsCount: r.stargazers_count || 0,
      forksCount: r.forks_count || 0,
      openIssuesCount: r.open_issues_count || 0,
      sizeKb: r.size || 0,
    };
  }

  async function listBranches(accessToken, owner, repo, { page = 1, perPage = 50 } = {}) {
    const params = new URLSearchParams({
      page: String(page),
      per_page: String(Math.min(perPage, 100)),
    });

    const res = await githubRequest(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branches?${params.toString()}`,
      { accessToken }
    );

    if (res.status === 409) {
      return [];
    }
    if (res.status === 404) {
      throw new AppError('Repository or branches not found', 404, 'GITHUB_REPO_NOT_FOUND');
    }
    if (!res.ok || !Array.isArray(res.data)) {
      throw new AppError(
        res.data?.message || 'Failed to fetch repository branches',
        res.status >= 400 ? res.status : 502,
        'GITHUB_API_ERROR'
      );
    }

    return res.data.map((b) => ({
      name: b.name,
      protected: Boolean(b.protected),
      commitSha: b.commit?.sha || null,
    }));
  }

  async function getRepositoryContent(accessToken, owner, repo, { branch, path: targetPath = '' }) {
    const cleanPath = sanitizeRepoPath(targetPath);
    const pathSegment = cleanPath ? `/${cleanPath}` : '';
    const refQuery = branch ? `?ref=${encodeURIComponent(branch)}` : '';

    const res = await githubRequest(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents${pathSegment}${refQuery}`,
      { accessToken }
    );

    if (res.status === 409) {
      return {
        type: 'dir',
        path: targetPath || '',
        isEmptyRepository: true,
        entries: [],
      };
    }

    if (res.status === 404) {
      throw new AppError(
        'Requested branch or path was not found in repository',
        404,
        'REPO_CONTENT_NOT_FOUND'
      );
    }

    if (!res.ok) {
      throw new AppError(
        res.data?.message || 'Failed to read repository contents',
        res.status >= 400 ? res.status : 502,
        'GITHUB_API_ERROR'
      );
    }

    if (Array.isArray(res.data)) {
      const entries = res.data
        .map((item) => ({
          name: item.name,
          path: item.path,
          type: item.type === 'dir' ? 'dir' : 'file',
          size: item.size || 0,
          sha: item.sha,
        }))
        .sort((a, b) => {
          if (a.type !== b.type) {
            return a.type === 'dir' ? -1 : 1;
          }
          return a.name.localeCompare(b.name);
        });

      return {
        type: 'dir',
        path: targetPath || '',
        isEmptyRepository: false,
        entries,
      };
    }

    const file = res.data;
    const size = file.size || 0;

    if (size > MAX_INLINE_FILE_BYTES || file.encoding === 'none' || !file.content) {
      const binaryByExt = BINARY_EXTENSIONS.has(path.extname(file.path || '').toLowerCase());
      return {
        type: 'file',
        name: file.name,
        path: file.path,
        sha: file.sha,
        size,
        isTooLarge: !binaryByExt && size > MAX_INLINE_FILE_BYTES,
        isBinary: binaryByExt,
        content: null,
        lineCount: 0,
      };
    }

    const buffer = Buffer.from(file.content.replace(/\n/g, ''), 'base64');
    if (isLikelyBinary(file.path, buffer)) {
      return {
        type: 'file',
        name: file.name,
        path: file.path,
        sha: file.sha,
        size,
        isTooLarge: false,
        isBinary: true,
        content: null,
        lineCount: 0,
      };
    }

    const textContent = buffer.toString('utf8');
    return {
      type: 'file',
      name: file.name,
      path: file.path,
      sha: file.sha,
      size,
      isTooLarge: false,
      isBinary: false,
      content: textContent,
      lineCount: textContent === '' ? 0 : textContent.split(/\r?\n/).length,
    };
  }

  async function listCommits(accessToken, owner, repo, { branch, page = 1, perPage = 20 } = {}) {
    const params = new URLSearchParams({
      page: String(page),
      per_page: String(Math.min(perPage, 100)),
    });
    if (branch) {
      params.set('sha', branch);
    }

    const res = await githubRequest(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits?${params.toString()}`,
      { accessToken }
    );

    if (res.status === 409) {
      return { items: [], isEmptyRepository: true };
    }
    if (res.status === 404) {
      throw new AppError('Branch or commits not found', 404, 'BRANCH_NOT_FOUND');
    }
    if (!res.ok || !Array.isArray(res.data)) {
      throw new AppError(
        res.data?.message || 'Failed to fetch commits',
        res.status >= 400 ? res.status : 502,
        'GITHUB_API_ERROR'
      );
    }

    const items = res.data.map((commit) => ({
      sha: commit.sha,
      shortSha: commit.sha?.slice(0, 7) || '',
      message: commit.commit?.message || '',
      authorName: commit.commit?.author?.name || commit.author?.login || 'Unknown',
      authorLogin: commit.author?.login || null,
      authorAvatarUrl: commit.author?.avatar_url || null,
      date: commit.commit?.author?.date || null,
      htmlUrl: commit.html_url || '',
    }));

    return { items, isEmptyRepository: false };
  }

  async function getGitTree(accessToken, owner, repo, branch) {
    const res = await githubRequest(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
      { accessToken }
    );

    if (res.status === 409) {
      return { sha: null, truncated: false, isEmptyRepository: true, tree: [] };
    }
    if (res.status === 404) {
      throw new AppError(`Branch '${branch}' was not found`, 404, 'BRANCH_NOT_FOUND');
    }
    if (!res.ok || !Array.isArray(res.data?.tree)) {
      throw new AppError(
        res.data?.message || 'Failed to fetch repository git tree',
        res.status >= 400 ? res.status : 502,
        'GITHUB_API_ERROR'
      );
    }

    return {
      sha: res.data.sha || null,
      truncated: Boolean(res.data.truncated),
      isEmptyRepository: false,
      tree: res.data.tree,
    };
  }

  async function getBlobContent(accessToken, owner, repo, fileSha, filePath = '') {
    const res = await githubRequest(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/blobs/${encodeURIComponent(fileSha)}`,
      { accessToken }
    );

    if (res.status === 404) {
      throw new AppError('Git blob not found', 404, 'BLOB_NOT_FOUND');
    }
    if (!res.ok || !res.data) {
      throw new AppError(
        res.data?.message || 'Failed to fetch file blob from GitHub',
        res.status >= 400 ? res.status : 502,
        'GITHUB_API_ERROR'
      );
    }

    if (res.data.encoding !== 'base64' || !res.data.content) {
      return { isBinary: true, content: null, size: res.data.size || 0 };
    }

    const buffer = Buffer.from(res.data.content.replace(/\n/g, ''), 'base64');
    if (isLikelyBinary(filePath, buffer)) {
      return { isBinary: true, content: null, size: res.data.size || buffer.length };
    }

    return {
      isBinary: false,
      content: buffer.toString('utf8'),
      size: res.data.size || buffer.length,
    };
  }

  async function listPullRequests(
    accessToken,
    owner,
    repo,
    { state = 'open', page = 1, perPage = 20 } = {}
  ) {
    const params = new URLSearchParams({
      state,
      page: String(Math.max(1, page)),
      per_page: String(Math.min(100, Math.max(1, perPage))),
      sort: 'updated',
      direction: 'desc',
    });

    const res = await githubRequest(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls?${params.toString()}`,
      { accessToken }
    );

    if (res.status === 404) {
      throw new AppError('Repository pull requests not found or inaccessible', 404, 'PR_NOT_FOUND');
    }
    if (!res.ok || !Array.isArray(res.data)) {
      throw new AppError(
        res.data?.message || 'Failed to fetch pull requests from GitHub',
        res.status >= 400 ? res.status : 502,
        'GITHUB_API_ERROR'
      );
    }

    return res.data.map((pr) => ({
      number: pr.number,
      title: pr.title || '',
      state: pr.state || 'open',
      draft: Boolean(pr.draft),
      merged: Boolean(pr.merged_at),
      mergedAt: pr.merged_at || null,
      authorLogin: pr.user?.login || 'unknown',
      authorAvatarUrl: pr.user?.avatar_url || null,
      baseBranch: pr.base?.ref || '',
      headBranch: pr.head?.ref || '',
      headSha: pr.head?.sha || null,
      htmlUrl: pr.html_url || '',
      createdAt: pr.created_at || null,
      updatedAt: pr.updated_at || null,
      commentsCount: pr.comments ?? 0,
      reviewCommentsCount: pr.review_comments ?? 0,
    }));
  }

  async function getPullRequest(accessToken, owner, repo, pullNumber) {
    const res = await githubRequest(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${encodeURIComponent(pullNumber)}`,
      { accessToken }
    );

    if (res.status === 404) {
      throw new AppError(`Pull request #${pullNumber} not found`, 404, 'PR_NOT_FOUND');
    }
    if (!res.ok || !res.data) {
      throw new AppError(
        res.data?.message || 'Failed to fetch pull request details',
        res.status >= 400 ? res.status : 502,
        'GITHUB_API_ERROR'
      );
    }

    const pr = res.data;
    return {
      number: pr.number,
      title: pr.title || '',
      body: pr.body || '',
      state: pr.state || 'open',
      draft: Boolean(pr.draft),
      merged: Boolean(pr.merged),
      mergedAt: pr.merged_at || null,
      mergeableState: pr.mergeable_state || null,
      authorLogin: pr.user?.login || 'unknown',
      authorAvatarUrl: pr.user?.avatar_url || null,
      baseBranch: pr.base?.ref || '',
      baseSha: pr.base?.sha || null,
      headBranch: pr.head?.ref || '',
      headSha: pr.head?.sha || null,
      additions: pr.additions ?? 0,
      deletions: pr.deletions ?? 0,
      changedFiles: pr.changed_files ?? 0,
      commits: pr.commits ?? 0,
      htmlUrl: pr.html_url || '',
      createdAt: pr.created_at || null,
      updatedAt: pr.updated_at || null,
    };
  }

  async function listPullRequestFiles(
    accessToken,
    owner,
    repo,
    pullNumber,
    { page = 1, perPage = 50 } = {}
  ) {
    const params = new URLSearchParams({
      page: String(Math.max(1, page)),
      per_page: String(Math.min(100, Math.max(1, perPage))),
    });
    const res = await githubRequest(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${encodeURIComponent(pullNumber)}/files?${params.toString()}`,
      { accessToken }
    );

    if (res.status === 404) {
      throw new AppError(`Pull request #${pullNumber} files not found`, 404, 'PR_NOT_FOUND');
    }
    if (!res.ok || !Array.isArray(res.data)) {
      throw new AppError(
        res.data?.message || 'Failed to fetch pull request changed files',
        res.status >= 400 ? res.status : 502,
        'GITHUB_API_ERROR'
      );
    }

    return res.data.map((f) => ({
      filePath: f.filename,
      status: f.status || 'modified',
      additions: f.additions ?? 0,
      deletions: f.deletions ?? 0,
      changes: f.changes ?? 0,
      patch: typeof f.patch === 'string' ? f.patch : null,
      sha: f.sha || null,
      previousFilename: f.previous_filename || null,
    }));
  }

  async function listPullRequestReviews(
    accessToken,
    owner,
    repo,
    pullNumber,
    { page = 1, perPage = 30 } = {}
  ) {
    const params = new URLSearchParams({
      page: String(Math.max(1, page)),
      per_page: String(Math.min(100, Math.max(1, perPage))),
    });
    const res = await githubRequest(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${encodeURIComponent(pullNumber)}/reviews?${params.toString()}`,
      { accessToken }
    );

    if (res.status === 404) {
      return [];
    }
    if (!res.ok || !Array.isArray(res.data)) {
      throw new AppError(
        res.data?.message || 'Failed to fetch pull request reviews',
        res.status >= 400 ? res.status : 502,
        'GITHUB_API_ERROR'
      );
    }

    return res.data.map((r) => ({
      id: r.id,
      userLogin: r.user?.login || 'unknown',
      userAvatarUrl: r.user?.avatar_url || null,
      state: r.state || 'COMMENTED',
      body: r.body || '',
      submittedAt: r.submitted_at || null,
      htmlUrl: r.html_url || '',
    }));
  }

  async function submitPullRequestReview(
    accessToken,
    owner,
    repo,
    pullNumber,
    { commitId, event = 'COMMENT', body = '', comments = [] } = {}
  ) {
    if (!accessToken) {
      throw new AppError(
        'A connected GitHub account is required to submit pull request reviews.',
        401,
        'GITHUB_NOT_CONNECTED'
      );
    }

    const payload = {
      event,
      body,
      ...(commitId ? { commit_id: commitId } : {}),
      ...(Array.isArray(comments) && comments.length > 0 ? { comments } : {}),
    };

    const res = await githubRequest(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${encodeURIComponent(pullNumber)}/reviews`,
      { accessToken, method: 'POST', body: payload }
    );

    if (res.status === 403) {
      throw new AppError(
        res.data?.message || 'Insufficient GitHub permissions to submit a review on this pull request.',
        403,
        'GITHUB_PERMISSION_DENIED'
      );
    }
    if (res.status === 422) {
      throw new AppError(
        res.data?.message || 'GitHub rejected the review payload (verify review event and line positions).',
        422,
        'GITHUB_REVIEW_REJECTED'
      );
    }
    if (!res.ok || !res.data) {
      throw new AppError(
        res.data?.message || 'Failed to submit pull request review to GitHub',
        res.status >= 400 ? res.status : 502,
        'GITHUB_API_ERROR'
      );
    }

    return {
      id: res.data.id,
      state: res.data.state || event,
      body: res.data.body || body,
      htmlUrl: res.data.html_url || '',
      submittedAt: res.data.submitted_at || new Date().toISOString(),
    };
  }

  async function createPullRequestComment(
    accessToken,
    owner,
    repo,
    pullNumber,
    { body, commitId, path: filePath, line } = {}
  ) {
    if (!accessToken) {
      throw new AppError(
        'A connected GitHub account is required to post pull request comments.',
        401,
        'GITHUB_NOT_CONNECTED'
      );
    }

    const isInline = Boolean(commitId && filePath && Number.isInteger(line) && line > 0);
    const urlPath = isInline
      ? `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${encodeURIComponent(pullNumber)}/comments`
      : `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues/${encodeURIComponent(pullNumber)}/comments`;

    const payload = isInline
      ? { body, commit_id: commitId, path: filePath, line, side: 'RIGHT' }
      : { body };

    const res = await githubRequest(urlPath, { accessToken, method: 'POST', body: payload });

    if (res.status === 403) {
      throw new AppError(
        res.data?.message || 'Insufficient GitHub permissions to comment on this pull request.',
        403,
        'GITHUB_PERMISSION_DENIED'
      );
    }
    if (!res.ok || !res.data) {
      throw new AppError(
        res.data?.message || 'Failed to publish comment to GitHub',
        res.status >= 400 ? res.status : 502,
        'GITHUB_API_ERROR'
      );
    }

    return {
      id: res.data.id,
      body: res.data.body || body,
      htmlUrl: res.data.html_url || '',
      createdAt: res.data.created_at || new Date().toISOString(),
      isInline,
    };
  }

  return {
    createOAuthAuthorizeUrl,
    verifyOAuthState,
    exchangeCodeForToken,
    getAuthenticatedUser,
    listAccessibleRepositories,
    getRepository,
    listBranches,
    getRepositoryContent,
    listCommits,
    getGitTree,
    getBlobContent,
    listPullRequests,
    getPullRequest,
    listPullRequestFiles,
    listPullRequestReviews,
    submitPullRequestReview,
    createPullRequestComment,
  };
}

export const defaultGitHubService = createGitHubService();
