import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { createAppStore } from '../app/store.js';
import { NotificationBell } from '../features/notifications/NotificationBell.jsx';
import { RepositoryExplorerPage } from '../pages/RepositoryExplorerPage.jsx';
import { apiClient } from '../services/apiClient.js';

vi.mock('../services/socket.js', () => ({
  createWorkspaceSocket: () => () => {},
  createUserNotificationSocket: () => () => {},
}));

vi.mock('../services/apiClient.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    apiClient: {
      get: vi.fn(),
      post: vi.fn(),
      patch: vi.fn(),
      delete: vi.fn(),
    },
  };
});

function makeStore() {
  return createAppStore({
    auth: {
      user: { _id: 'u1', name: 'Alice', email: 'alice@repomind.dev', github: { connected: true } },
      initialized: true,
      status: 'succeeded',
      error: null,
    },
  });
}

describe('Phase 5 Batch 2 Frontend Pull Requests, Collaboration & Notifications', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('browses PRs, runs AI review, distinguishes verified_diff vs ai_inferred, publishes explicitly, and posts comment', async () => {
    apiClient.get.mockImplementation(async (url) => {
      if (url.endsWith('/repositories/r1')) {
        return { data: { data: { repository: { _id: 'r1', fullName: 'octo/pr-repo', defaultBranch: 'main', selectedBranch: 'main', syncStatus: 'completed' } } } };
      }
      if (url.endsWith('/branches')) return { data: { data: { branches: [{ name: 'main' }] } } };
      if (url.endsWith('/contents')) return { data: { data: { type: 'dir', path: '', isEmptyRepository: false, entries: [] } } };
      if (url.endsWith('/index/status')) return { data: { data: { indexingStatus: 'completed', indexingProgress: 100, indexingStats: { indexedFiles: 2, totalChunks: 4 } } } };
      if (url.endsWith('/pulls')) {
        return {
          data: {
            data: {
              state: 'open',
              page: 1,
              pullRequests: [
                { number: 42, title: 'Add auth middleware', state: 'open', merged: false, authorLogin: 'alice', headBranch: 'feat/auth', baseBranch: 'main' },
              ],
            },
          },
        };
      }
      if (url.endsWith('/pulls/42')) {
        return {
          data: {
            data: {
              pullRequest: { number: 42, title: 'Add auth middleware', state: 'open', authorLogin: 'alice', headBranch: 'feat/auth', baseBranch: 'main', headSha: 'sha42', additions: 4, deletions: 1, changedFiles: 1, htmlUrl: 'https://github.com/octo/pr-repo/pull/42' },
              files: [{ filePath: 'src/auth.js', status: 'modified', additions: 4, deletions: 1, patch: '@@ -1,1 +1,2 @@\n+const x = 1;' }],
              githubReviews: [],
              aiReviews: [],
            },
          },
        };
      }
      if (url.endsWith('/comments')) return { data: { data: { comments: [] } } };
      return { data: { data: {} } };
    });

    apiClient.post.mockImplementation(async (url) => {
      if (url.endsWith('/reviews/ai')) {
        return {
          data: {
            data: {
              review: {
                _id: 'rev1',
                summary: 'Found 2 review items.',
                duplicateSkippedCount: 1,
                findings: [
                  {
                    _id: 'f1',
                    title: 'Hardcoded secret detected',
                    severity: 'critical',
                    category: 'security',
                    filePath: 'src/auth.js',
                    startLine: 2,
                    endLine: 2,
                    explanation: 'Detected secret on added line.',
                    recommendation: 'Use env vars.',
                    verificationStatus: 'verified_diff',
                    resolutionStatus: 'open',
                    publishedToGitHub: false,
                  },
                  {
                    _id: 'f2',
                    title: 'Consider timeout guard',
                    severity: 'low',
                    category: 'quality',
                    filePath: 'src/other.js',
                    startLine: 5,
                    endLine: 5,
                    explanation: 'Long call may hang.',
                    verificationStatus: 'ai_inferred',
                    resolutionStatus: 'open',
                    publishedToGitHub: false,
                  },
                ],
              },
            },
          },
        };
      }
      if (url.endsWith('/publish')) {
        return {
          data: {
            data: {
              review: {
                _id: 'rev1',
                summary: 'Found 2 review items.',
                duplicateSkippedCount: 1,
                findings: [
                  {
                    _id: 'f1',
                    title: 'Hardcoded secret detected',
                    severity: 'critical',
                    category: 'security',
                    filePath: 'src/auth.js',
                    startLine: 2,
                    endLine: 2,
                    explanation: 'Detected secret on added line.',
                    verificationStatus: 'verified_diff',
                    resolutionStatus: 'open',
                    publishedToGitHub: true,
                  },
                ],
              },
            },
          },
        };
      }
      if (url.endsWith('/comments')) {
        return {
          data: {
            data: {
              comment: { _id: 'c1', authorId: 'u1', authorName: 'Alice', body: 'Looks good @bob', status: 'open' },
            },
          },
        };
      }
      return { data: { data: {} } };
    });

    render(
      <Provider store={makeStore()}>
        <MemoryRouter initialEntries={['/workspaces/ws1/repositories/r1']}>
          <Routes>
            <Route path="/workspaces/:workspaceId/repositories/:repoId" element={<RepositoryExplorerPage />} />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => expect(screen.getByText('octo/pr-repo')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Pull Requests' }));
    await waitFor(() => expect(screen.getByText('Add auth middleware')).toBeInTheDocument());

    fireEvent.click(screen.getByText('Add auth middleware'));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Run AI PR Review' })).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Run AI PR Review' }));
    await waitFor(() => {
      expect(screen.getByText('Hardcoded secret detected')).toBeInTheDocument();
      expect(screen.getByText('verified_diff')).toBeInTheDocument();
      expect(screen.getByText('ai_inferred')).toBeInTheDocument();
    });

    fireEvent.click(screen.getAllByRole('button', { name: 'Publish to GitHub' })[0]);
    await waitFor(() => expect(screen.getByText('Published to GitHub')).toBeInTheDocument());

    fireEvent.change(screen.getByPlaceholderText(/Add comment/i), { target: { value: 'Looks good @bob' } });
    fireEvent.click(screen.getByRole('button', { name: 'Post' }));
    await waitFor(() => expect(screen.getByText('Looks good @bob')).toBeInTheDocument());
  });

  it('displays NotificationBell unread badge and marks notifications read', async () => {
    apiClient.get.mockResolvedValue({
      data: {
        data: {
          unreadCount: 1,
          notifications: [
            { _id: 'n1', title: 'AI Review Complete', message: 'PR #42 ready.', read: false, linkPath: '/workspaces/ws1' },
          ],
        },
      },
    });
    apiClient.patch.mockResolvedValue({
      data: {
        data: {
          unreadCount: 0,
          notification: { _id: 'n1', title: 'AI Review Complete', message: 'PR #42 ready.', read: true },
        },
      },
    });

    render(
      <Provider store={makeStore()}>
        <MemoryRouter>
          <NotificationBell />
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => expect(screen.getByTestId('notification-unread-badge')).toHaveTextContent('1'));
    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }));
    await waitFor(() => expect(screen.getByText('AI Review Complete')).toBeInTheDocument());

    fireEvent.click(screen.getByText('AI Review Complete'));
    await waitFor(() => expect(screen.queryByTestId('notification-unread-badge')).not.toBeInTheDocument());
  });
});
