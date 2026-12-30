import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { createAppStore } from '../app/store.js';
import { RepositoryExplorerPage } from '../pages/RepositoryExplorerPage.jsx';
import { apiClient } from '../services/apiClient.js';

vi.mock('../services/socket.js', () => ({
  createWorkspaceSocket: () => () => {},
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

function renderExplorer() {
  const store = createAppStore({
    auth: {
      user: { _id: 'u1', name: 'Alice', email: 'alice@repomind.dev', github: { connected: true } },
      initialized: true,
      status: 'succeeded',
      error: null,
    },
  });

  return render(
    <Provider store={store}>
      <MemoryRouter initialEntries={['/workspaces/ws1/repositories/r1']}>
        <Routes>
          <Route
            path="/workspaces/:workspaceId/repositories/:repoId"
            element={<RepositoryExplorerPage />}
          />
        </Routes>
      </MemoryRouter>
    </Provider>
  );
}

describe('Batch 2 Frontend Indexing, RAG Chat, Review, Debug, Docs & Tests', () => {
  beforeEach(() => {
    vi.resetAllMocks();

    apiClient.get.mockImplementation(async (url) => {
      if (url.endsWith('/repositories/r1')) {
        return {
          data: {
            data: {
              repository: {
                _id: 'r1',
                fullName: 'octo/ai-repo',
                defaultBranch: 'main',
                selectedBranch: 'main',
                syncStatus: 'completed',
              },
            },
          },
        };
      }
      if (url.endsWith('/branches')) {
        return { data: { data: { branches: [{ name: 'main' }] } } };
      }
      if (url.endsWith('/contents')) {
        return {
          data: { data: { type: 'dir', path: '', isEmptyRepository: false, entries: [] } },
        };
      }
      if (url.endsWith('/index/status')) {
        return {
          data: {
            data: {
              indexingStatus: 'completed',
              indexingProgress: 100,
              indexingStage: 'completed',
              indexingStats: { indexedFiles: 4, totalChunks: 12 },
            },
          },
        };
      }
      if (url.endsWith('/conversations')) {
        return { data: { data: { conversations: [] } } };
      }
      if (url.endsWith('/reviews')) {
        return { data: { data: { reviews: [] } } };
      }
      if (url.endsWith('/debug-sessions')) {
        return { data: { data: { sessions: [] } } };
      }
      if (url.endsWith('/docs')) {
        return { data: { data: { docs: [] } } };
      }
      if (url.endsWith('/test-suggestions')) {
        return { data: { data: { testSuggestions: [] } } };
      }
      return { data: { data: {} } };
    });
  });

  it('displays indexing status and supports RAG chat with citations', async () => {
    apiClient.post.mockResolvedValueOnce({
      data: {
        data: {
          conversation: {
            _id: 'conv1',
            title: 'How does auth work?',
            branch: 'main',
            messages: [
              { role: 'user', content: 'How does auth work?' },
              {
                role: 'assistant',
                content: 'Auth validates JWT tokens in src/auth.js.',
                retrievedEvidence: ['src/auth.js:1-20 (verifyToken)'],
                assumptions: ['Assumes JWT secret is configured'],
                citations: [{ filePath: 'src/auth.js', startLine: 1, endLine: 20, verified: true }],
              },
            ],
          },
        },
      },
    });

    renderExplorer();

    await waitFor(() => {
      expect(
        screen.getByText('4 file(s) indexed • 12 code chunk(s) • Stage: completed')
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'AI Chat' }));

    const input = screen.getByPlaceholderText(/Ask about a function/i);
    fireEvent.change(input, { target: { value: 'How does auth work?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }));

    await waitFor(() => {
      expect(screen.getByText('Auth validates JWT tokens in src/auth.js.')).toBeInTheDocument();
      expect(screen.getByText('src/auth.js:1-20')).toBeInTheDocument();
    });
  });

  it('runs AI code review, debug assistant, and docs generation tabs', async () => {
    apiClient.post.mockImplementation(async (url) => {
      if (url.endsWith('/reviews')) {
        return {
          data: {
            data: {
              review: {
                _id: 'rev1',
                summary: 'Found 1 quality item.',
                targetPath: 'src/auth.js',
                focus: 'security',
                findings: [
                  {
                    _id: 'f1',
                    title: 'Validate token expiry',
                    severity: 'high',
                    category: 'security',
                    filePath: 'src/auth.js',
                    startLine: 5,
                    endLine: 12,
                    description: 'Check exp claim.',
                    recommendation: 'Use jwt.verify defaults.',
                    verificationStatus: 'unverified_ai_finding',
                  },
                ],
              },
            },
          },
        };
      }
      if (url.endsWith('/debug-sessions')) {
        return {
          data: {
            data: {
              session: {
                _id: 'dbg1',
                explanation: 'Null reference in auth handler.',
                parsedFrames: [{ functionName: 'verifyToken', filePath: 'src/auth.js', line: 9 }],
                rootCauseHypotheses: ['Missing Authorization header guard'],
                debuggingSteps: ['Log incoming headers'],
                suggestedFixes: [],
              },
            },
          },
        };
      }
      if (url.endsWith('/docs/generate')) {
        return {
          data: {
            data: {
              doc: {
                _id: 'doc1',
                title: 'README Documentation',
                subType: 'readme',
                contentMarkdown: '# RepoMind Module\n\nGenerated docs.',
              },
            },
          },
        };
      }
      return { data: { data: {} } };
    });

    renderExplorer();
    await waitFor(() => expect(screen.getByText('octo/ai-repo')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Code Review' }));
    fireEvent.click(screen.getByRole('button', { name: 'Run Review' }));
    await waitFor(() => {
      expect(screen.getByText('Validate token expiry')).toBeInTheDocument();
      expect(screen.getByText('unverified_ai_finding')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Debug Assistant' }));
    fireEvent.change(screen.getByPlaceholderText(/Paste an error message/i), {
      target: { value: 'TypeError at verifyToken (src/auth.js:9:4)' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Analyze Error' }));
    await waitFor(() => {
      expect(screen.getByText('Null reference in auth handler.')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Docs & Tests' }));
    fireEvent.click(screen.getByRole('button', { name: 'Generate Docs' }));
    await waitFor(() => {
      expect(screen.getByText('README Documentation')).toBeInTheDocument();
    });
  });
});
