import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { createAppStore } from '../app/store.js';
import { ProtectedRoute } from '../components/auth/ProtectedRoute.jsx';
import { AppShell } from '../components/layout/AppShell.jsx';
import { LoginPage } from '../pages/LoginPage.jsx';
import { RepositoryExplorerPage } from '../pages/RepositoryExplorerPage.jsx';
import { WorkspacesPage } from '../pages/WorkspacesPage.jsx';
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

describe('Batch 1 Frontend Auth, Workspaces & Explorer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('redirects unauthenticated users from protected routes to /login', async () => {
    const store = createAppStore({
      auth: { user: null, initialized: true, status: 'idle', error: null },
    });

    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/workspaces']}>
          <Routes>
            <Route path="/" element={<AppShell />}>
              <Route path="login" element={<LoginPage />} />
              <Route element={<ProtectedRoute />}>
                <Route path="workspaces" element={<WorkspacesPage />} />
              </Route>
            </Route>
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    expect(screen.getByText('Sign in to RepoMind')).toBeInTheDocument();
  });

  it('signs in user and displays workspaces list', async () => {
    const store = createAppStore({
      auth: { user: null, initialized: true, status: 'idle', error: null },
    });

    apiClient.post.mockResolvedValueOnce({
      data: {
        data: {
          user: { _id: 'u1', name: 'Alice', email: 'alice@repomind.dev', github: { connected: false } },
          csrfToken: 'csrf-123',
        },
      },
    });

    apiClient.get.mockImplementation(async (url) => {
      if (url.startsWith('/notifications')) {
        return { data: { data: { notifications: [], unreadCount: 0 } } };
      }
      if (url.startsWith('/workspaces')) {
        return {
          data: {
            data: {
              workspaces: [
                { _id: 'ws1', name: 'Core Team', description: 'Backend', role: 'owner', memberCount: 2 },
              ],
              pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
            },
          },
        };
      }
      return { data: { data: {} } };
    });

    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/login']}>
          <Routes>
            <Route path="/" element={<AppShell />}>
              <Route path="login" element={<LoginPage />} />
              <Route element={<ProtectedRoute />}>
                <Route path="workspaces" element={<WorkspacesPage />} />
              </Route>
            </Route>
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'alice@repomind.dev' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Password123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));

    await waitFor(() => {
      expect(screen.getByText('Core Team')).toBeInTheDocument();
    });
  });

  it('renders repository explorer contents and switches to commits tab', async () => {
    const store = createAppStore({
      auth: {
        user: { _id: 'u1', name: 'Alice', email: 'alice@repomind.dev', github: { connected: true, username: 'alice' } },
        initialized: true,
        status: 'succeeded',
        error: null,
      },
    });

    apiClient.get.mockImplementation(async (url) => {
      if (url.endsWith('/repositories/r1')) {
        return {
          data: {
            data: {
              repository: {
                _id: 'r1',
                fullName: 'octo/demo',
                defaultBranch: 'main',
                selectedBranch: 'main',
                syncStatus: 'completed',
              },
            },
          },
        };
      }
      if (url.endsWith('/branches')) {
        return {
          data: {
            data: {
              branches: [{ name: 'main' }, { name: 'dev' }],
            },
          },
        };
      }
      if (url.endsWith('/contents')) {
        return {
          data: {
            data: {
              type: 'dir',
              path: '',
              isEmptyRepository: false,
              entries: [
                { name: 'src', path: 'src', type: 'dir', size: 0 },
                { name: 'README.md', path: 'README.md', type: 'file', size: 42 },
              ],
            },
          },
        };
      }
      if (url.endsWith('/commits')) {
        return {
          data: {
            data: {
              branch: 'main',
              isEmptyRepository: false,
              items: [
                { sha: 'abc123456', shortSha: 'abc1234', message: 'feat: initial commit', authorName: 'Alice', date: '2026-12-18T10:00:00Z' },
              ],
            },
          },
        };
      }
      return { data: { data: {} } };
    });

    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/workspaces/ws1/repositories/r1']}>
          <Routes>
            <Route path="/workspaces/:workspaceId/repositories/:repoId" element={<RepositoryExplorerPage />} />
          </Routes>
        </MemoryRouter>
      </Provider>
    );

    await waitFor(() => {
      expect(screen.getByText('octo/demo')).toBeInTheDocument();
      expect(screen.getByText('README.md')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Commit History' }));

    await waitFor(() => {
      expect(screen.getByText('feat: initial commit')).toBeInTheDocument();
      expect(screen.getByText('abc1234')).toBeInTheDocument();
    });
  });
});
