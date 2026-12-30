import axios from 'axios';

const baseURL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api/v1';

// Held strictly in memory (never localStorage) for Double-Submit CSRF protection
let inMemoryCsrfToken = null;

export function setCsrfToken(token) {
  inMemoryCsrfToken = token || null;
}

export function getCsrfToken() {
  return inMemoryCsrfToken;
}

export const apiClient = axios.create({
  baseURL,
  timeout: 15000,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

const MUTATING_METHODS = new Set(['post', 'put', 'patch', 'delete']);

apiClient.interceptors.request.use((config) => {
  const method = (config.method || 'get').toLowerCase();
  if (MUTATING_METHODS.has(method) && inMemoryCsrfToken) {
    config.headers['X-CSRF-Token'] = inMemoryCsrfToken;
  }
  return config;
});

let refreshPromise = null;

apiClient.interceptors.response.use(
  (response) => {
    const csrfFromBody = response?.data?.data?.csrfToken;
    if (csrfFromBody) {
      setCsrfToken(csrfFromBody);
    }
    return response;
  },
  async (error) => {
    const originalRequest = error?.config;
    const status = error?.response?.status;
    const url = originalRequest?.url || '';

    const isAuthEndpoint =
      url.includes('/auth/login') ||
      url.includes('/auth/register') ||
      url.includes('/auth/refresh') ||
      url.includes('/auth/logout');

    if (status === 401 && originalRequest && !originalRequest._retry && !isAuthEndpoint) {
      originalRequest._retry = true;
      try {
        if (!refreshPromise) {
          refreshPromise = apiClient
            .post('/auth/refresh')
            .finally(() => {
              refreshPromise = null;
            });
        }
        await refreshPromise;
        return apiClient(originalRequest);
      } catch {
        setCsrfToken(null);
      }
    }

    return Promise.reject(error);
  }
);

export function extractApiError(error) {
  const apiError = error?.response?.data?.error;
  if (apiError?.details && Array.isArray(apiError.details) && apiError.details.length > 0) {
    return `${apiError.message}: ${apiError.details.map((d) => `${d.path} ${d.message}`).join(', ')}`;
  }
  if (apiError?.message) {
    return apiError.message;
  }
  if (error?.response?.data?.data?.status === 'degraded') {
    return 'API reachable, but one or more backend dependencies are degraded.';
  }
  return error?.message || 'An unexpected network error occurred.';
}
