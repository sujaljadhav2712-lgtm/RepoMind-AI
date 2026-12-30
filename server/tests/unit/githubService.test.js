import { describe, expect, it } from '@jest/globals';
import { createGitHubService } from '../../src/services/github.service.js';

function jsonResponse(status, body, extraHeaders = {}) {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: {
      get: (key) => {
        const lower = key.toLowerCase();
        if (lower === 'content-type') return 'application/json';
        return extraHeaders[lower] ?? null;
      },
    },
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

describe('GitHub Service (OAuth state, file decoding, binary/large/empty handling)', () => {
  const testConfig = {
    clientId: 'test-client-id',
    clientSecret: 'test-client-secret',
    callbackUrl: 'http://localhost:5000/api/v1/github/oauth/callback',
    apiBaseUrl: 'https://api.github.com',
    oauthBaseUrl: 'https://github.com',
  };
  const testAuthConfig = {
    jwtAccessSecret: 'a'.repeat(64),
  };

  it('creates and verifies OAuth state and rejects mismatched nonce', () => {
    const gh = createGitHubService({ config: testConfig, authConfig: testAuthConfig });
    const { authorizeUrl, state, nonce } = gh.createOAuthAuthorizeUrl({
      userId: 'user123',
      redirectTo: '/settings/github',
    });

    expect(authorizeUrl).toContain('https://github.com/login/oauth/authorize');
    expect(authorizeUrl).toContain('client_id=test-client-id');

    const verified = gh.verifyOAuthState({ state, cookieNonce: nonce });
    expect(verified.userId).toBe('user123');

    expect(() =>
      gh.verifyOAuthState({ state, cookieNonce: 'wrong-nonce' })
    ).toThrow(/state mismatch/i);
  });

  it('sorts directory entries and handles UTF-8, binary, large, and empty repo responses', async () => {
    const fetchMock = async (url) => {
      if (url.includes('/contents?ref=main')) {
        return jsonResponse(200, [
          { name: 'README.md', path: 'README.md', type: 'file', size: 120, sha: 's1' },
          { name: 'src', path: 'src', type: 'dir', size: 0, sha: 's2' },
          { name: 'package.json', path: 'package.json', type: 'file', size: 400, sha: 's3' },
        ]);
      }
      if (url.includes('/contents/src/index.js')) {
        const content = Buffer.from('export const x = 1;\nconsole.log(x);', 'utf8').toString('base64');
        return jsonResponse(200, {
          name: 'index.js',
          path: 'src/index.js',
          type: 'file',
          size: 35,
          sha: 'js1',
          encoding: 'base64',
          content,
        });
      }
      if (url.includes('/contents/assets/logo.png')) {
        return jsonResponse(200, {
          name: 'logo.png',
          path: 'assets/logo.png',
          type: 'file',
          size: 2048,
          sha: 'png1',
          encoding: 'base64',
          content: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01]).toString('base64'),
        });
      }
      if (url.includes('/contents/huge.log')) {
        return jsonResponse(200, {
          name: 'huge.log',
          path: 'huge.log',
          type: 'file',
          size: 900 * 1024,
          sha: 'big1',
          encoding: 'none',
        });
      }
      if (url.includes('/contents?ref=empty')) {
        return jsonResponse(409, { message: 'This repository is empty.' });
      }
      if (url.includes('/repos/octo/empty/commits')) {
        return jsonResponse(409, { message: 'Git Repository is empty.' });
      }
      if (url.includes('/repos/octo/revoked')) {
        return jsonResponse(401, { message: 'Bad credentials' });
      }
      return jsonResponse(404, { message: 'Not Found' });
    };

    const gh = createGitHubService({ fetchImpl: fetchMock, config: testConfig, authConfig: testAuthConfig });

    const dir = await gh.getRepositoryContent('tok', 'octo', 'app', { branch: 'main', path: '' });
    expect(dir.type).toBe('dir');
    expect(dir.entries.map((e) => e.name)).toEqual(['src', 'package.json', 'README.md']);

    const jsFile = await gh.getRepositoryContent('tok', 'octo', 'app', {
      branch: 'main',
      path: 'src/index.js',
    });
    expect(jsFile.isBinary).toBe(false);
    expect(jsFile.isTooLarge).toBe(false);
    expect(jsFile.lineCount).toBe(2);
    expect(jsFile.content).toContain('export const x = 1;');

    const binFile = await gh.getRepositoryContent('tok', 'octo', 'app', {
      branch: 'main',
      path: 'assets/logo.png',
    });
    expect(binFile.isBinary).toBe(true);
    expect(binFile.content).toBeNull();

    const largeFile = await gh.getRepositoryContent('tok', 'octo', 'app', {
      branch: 'main',
      path: 'huge.log',
    });
    expect(largeFile.isTooLarge).toBe(true);
    expect(largeFile.content).toBeNull();

    await expect(
      gh.getRepositoryContent('tok', 'octo', 'app', { branch: 'main', path: '../etc/passwd' })
    ).rejects.toThrow(/Invalid repository file path/);

    const emptyDir = await gh.getRepositoryContent('tok', 'octo', 'empty', { branch: 'empty' });
    expect(emptyDir.isEmptyRepository).toBe(true);
    expect(emptyDir.entries).toEqual([]);

    const emptyCommits = await gh.listCommits('tok', 'octo', 'empty', { branch: 'main' });
    expect(emptyCommits.isEmptyRepository).toBe(true);
    expect(emptyCommits.items).toEqual([]);

    await expect(gh.getRepository('bad-tok', 'octo', 'revoked')).rejects.toMatchObject({
      statusCode: 401,
      code: 'GITHUB_TOKEN_INVALID',
    });
  });
});
