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

describe('Phase 5 Batch 1 Frontend Repository Intelligence Panels', () => {
  beforeEach(() => {
    vi.resetAllMocks();

    apiClient.get.mockImplementation(async (url) => {
      if (url.endsWith('/repositories/r1')) {
        return {
          data: {
            data: {
              repository: {
                _id: 'r1',
                fullName: 'octo/intel-repo',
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
        return { data: { data: { type: 'dir', path: '', isEmptyRepository: false, entries: [] } } };
      }
      if (url.endsWith('/index/status')) {
        return {
          data: {
            data: {
              indexingStatus: 'completed',
              indexingProgress: 100,
              indexingStage: 'completed',
              indexingStats: { indexedFiles: 3, totalChunks: 9 },
            },
          },
        };
      }
      if (url.endsWith('/dependencies')) {
        return { data: { data: { hasAnalysis: false, branch: 'main', analysis: null } } };
      }
      if (url.endsWith('/impact/targets')) {
        return {
          data: {
            data: {
              branch: 'main',
              indexedFileCount: 2,
              files: [
                {
                  filePath: 'src/auth.js',
                  language: 'javascript',
                  lineCount: 20,
                  exports: ['verifyToken'],
                  symbols: [{ name: 'verifyToken', type: 'function', startLine: 1, endLine: 10 }],
                  directImportCount: 0,
                  directDependentCount: 1,
                },
                {
                  filePath: 'src/api.js',
                  language: 'javascript',
                  lineCount: 30,
                  exports: [],
                  symbols: [],
                  directImportCount: 1,
                  directDependentCount: 0,
                },
              ],
            },
          },
        };
      }
      if (url.endsWith('/impact')) {
        return { data: { data: { analyses: [] } } };
      }
      if (url.endsWith('/analytics')) {
        return {
          data: {
            data: {
              cached: false,
              analytics: {
                summary: {
                  indexedFiles: 3,
                  totalLines: 120,
                  totalCodeBytes: 4096,
                  totalDirectories: 2,
                  maxDirectoryDepth: 2,
                  totalChunks: 9,
                },
                languageDistribution: [
                  { language: 'javascript', fileCount: 3, lineCount: 120, sizeBytes: 4096, percentage: 100 },
                ],
                directoryBreakdown: [
                  { directory: 'src', fileCount: 3, lineCount: 120, sizeBytes: 4096 },
                ],
                indexingStats: { totalJobs: 1, completedJobs: 1, failedJobs: 0, cancelledJobs: 0 },
                commitActivity: {
                  available: true,
                  sampledCommits: 5,
                  weekly: [{ weekStart: '2026-12-21', count: 5 }],
                  note: 'Based on latest 5 commit(s) from GitHub.',
                },
                contributors: [{ name: 'Alice', login: 'alice', commits: 5, percentage: 100 }],
                health: {
                  score: 90,
                  status: 'healthy',
                  summary: 'Computed strictly from 3 verified signal(s).',
                  factors: [
                    { key: 'indexing', label: 'RAG Index Coverage', status: 'good', detail: '3 files indexed' },
                  ],
                  unavailableSignals: ['Unit test coverage'],
                },
              },
            },
          },
        };
      }
      return { data: { data: {} } };
    });

    apiClient.post.mockImplementation(async (url) => {
      if (url.endsWith('/dependencies/analyze')) {
        return {
          data: {
            data: {
              analysis: {
                status: 'completed',
                manifests: [
                  { filePath: 'package.json', ecosystem: 'npm', format: 'package.json', isLockfile: false, dependencyCount: 2 },
                ],
                dependencies: [
                  {
                    name: 'express',
                    ecosystem: 'npm',
                    manifestPath: 'package.json',
                    specVersion: '^4.18.2',
                    resolvedVersion: '4.18.2',
                    latestVersion: '4.21.1',
                    dependencyType: 'direct',
                    isOutdated: true,
                    updateType: 'minor',
                    registryVerified: true,
                    parentPackages: [],
                    vulnerabilities: [],
                  },
                ],
                stats: {
                  totalManifests: 1,
                  totalLockfiles: 0,
                  totalDependencies: 1,
                  directCount: 1,
                  devCount: 0,
                  transitiveCount: 0,
                  outdatedCount: 1,
                  vulnerabilityCount: 0,
                  ecosystems: ['npm'],
                },
                registryCheckStatus: 'verified',
                registryCheckNote: 'Verified against npm registry.',
                vulnerabilityCheckStatus: 'unavailable',
                vulnerabilityCheckNote: 'OSV.dev unavailable.',
              },
            },
          },
        };
      }
      if (url.endsWith('/impact/analyze')) {
        return {
          data: {
            data: {
              analysis: {
                _id: 'imp1',
                targetPath: 'src/auth.js',
                targetSymbol: null,
                overallSeverity: 'high',
                summary: 'Changes to src/auth.js have high impact.',
                exports: ['verifyToken'],
                imports: [],
                dependentFiles: [
                  {
                    filePath: 'src/api.js',
                    relationshipType: 'direct_import',
                    depth: 1,
                    impactSeverity: 'high',
                    reason: 'Directly imports src/auth.js',
                    verificationStatus: 'verified_ast',
                  },
                ],
                references: [
                  { filePath: 'src/api.js', line: 4, context: 'verifyToken(req)', verificationStatus: 'verified_ast' },
                ],
                aiInferredImpacts: [
                  {
                    filePath: 'src/api.js',
                    component: 'Auth contract',
                    severity: 'medium',
                    explanation: 'Token payload shape changes could break downstream middleware.',
                    verificationStatus: 'ai_inferred',
                  },
                ],
                aiUsed: true,
                aiNote: 'AI-inferred impacts are probabilistic hypotheses.',
                stats: { directDependents: 1, transitiveDependents: 0, referenceCount: 1, maxDepth: 1 },
              },
            },
          },
        };
      }
      return { data: { data: {} } };
    });
  });

  it('renders Dependencies tab, runs scan, and displays verified vs unavailable statuses honestly', async () => {
    renderExplorer();
    await waitFor(() => expect(screen.getByText('octo/intel-repo')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Dependencies' }));
    await waitFor(() =>
      expect(screen.getByText(/No dependency scan has been run/i)).toBeInTheDocument()
    );

    fireEvent.click(screen.getByRole('button', { name: 'Analyze Dependencies' }));
    await waitFor(() => {
      expect(screen.getByText('express')).toBeInTheDocument();
      expect(screen.getByText('4.21.1 (minor)')).toBeInTheDocument();
      expect(screen.getByText('OSV.dev unavailable.')).toBeInTheDocument();
    });
  });

  it('renders Impact Analysis tab distinguishing verified AST facts from AI-inferred hypotheses', async () => {
    renderExplorer();
    await waitFor(() => expect(screen.getByText('octo/intel-repo')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Impact Analysis' }));
    await waitFor(() => expect(screen.getByLabelText('Target file')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Analyze Impact' }));
    await waitFor(() => {
      expect(screen.getByText('verified_ast')).toBeInTheDocument();
      expect(screen.getByText('ai_inferred')).toBeInTheDocument();
      expect(screen.getByText('Directly imports src/auth.js')).toBeInTheDocument();
      expect(screen.getByText('Auth contract')).toBeInTheDocument();
    });
  });

  it('renders Repository Analytics tab with language stats, commits, contributors, and health summary', async () => {
    renderExplorer();
    await waitFor(() => expect(screen.getByText('octo/intel-repo')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Analytics' }));
    await waitFor(() => {
      expect(screen.getByText('90/100')).toBeInTheDocument();
      expect(screen.getByText('javascript')).toBeInTheDocument();
      expect(screen.getByText('Based on latest 5 commit(s) from GitHub.')).toBeInTheDocument();
      expect(screen.getByText(/Not available \/ excluded from score: Unit test coverage/i)).toBeInTheDocument();
    });
  });
});
