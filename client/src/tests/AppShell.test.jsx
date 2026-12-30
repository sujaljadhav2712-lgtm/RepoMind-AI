import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { createAppStore } from '../app/store.js';
import { AppShell } from '../components/layout/AppShell.jsx';
import { OverviewPage } from '../pages/OverviewPage.jsx';
import { SystemStatusPage } from '../pages/SystemStatusPage.jsx';
import { apiClient } from '../services/apiClient.js';

vi.mock('../services/apiClient.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    apiClient: {
      get: vi.fn(),
    },
  };
});

function renderAtRoute(initialRoute = '/') {
  const store = createAppStore();
  return render(
    <Provider store={store}>
      <MemoryRouter initialEntries={[initialRoute]}>
        <Routes>
          <Route path="/" element={<AppShell />}>
            <Route index element={<OverviewPage />} />
            <Route path="status" element={<SystemStatusPage />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </Provider>
  );
}

describe('RepoMind Frontend Shell', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders OverviewPage and shows live API status when health succeeds', async () => {
    apiClient.get.mockResolvedValueOnce({
      status: 200,
      data: {
        success: true,
        data: {
          ready: true,
          status: 'ok',
          environment: 'development',
          aiProvider: 'openai',
          uptimeSeconds: 14,
          dependencies: {
            mongodb: { status: 'connected', configured: true, latencyMs: 15 },
            redis: { status: 'connected', configured: true, latencyMs: 2 },
          },
        },
      },
    });

    renderAtRoute('/');

    expect(screen.getByText('RepoMind AI Code Intelligence Platform')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText('OK')).toBeInTheDocument();
    });
  });

  it('renders SystemStatusPage with MongoDB Atlas and Redis dependency statuses', async () => {
    apiClient.get.mockResolvedValueOnce({
      status: 503,
      data: {
        success: false,
        data: {
          ready: false,
          status: 'degraded',
          environment: 'development',
          aiProvider: 'openai',
          uptimeSeconds: 5,
          dependencies: {
            mongodb: { status: 'unconfigured', configured: false, latencyMs: null, detail: 'MONGODB_URI is not set' },
            redis: { status: 'connected', configured: true, latencyMs: 3 },
          },
        },
      },
    });

    renderAtRoute('/status');

    await waitFor(() => {
      expect(screen.getByText('MongoDB Atlas')).toBeInTheDocument();
      expect(screen.getByText('Redis (BullMQ / Cache)')).toBeInTheDocument();
      expect(screen.getByText('DEGRADED')).toBeInTheDocument();
      expect(screen.getByText('MONGODB_URI is not set')).toBeInTheDocument();
    });
  });
});
