import axios, { AxiosError, AxiosRequestConfig, InternalAxiosRequestConfig } from 'axios';

function resolveBaseUrl(): string {
  let url = (import.meta.env.VITE_API_URL || '').trim();
  if (!url) {
    return 'http://localhost:3000/api/v1';
  }
  // Strip trailing slashes
  url = url.replace(/\/+$/, '');
  // If base URL was provided without /api/v1 endpoint suffix, append it
  if (!url.endsWith('/api/v1')) {
    url = `${url}/api/v1`;
  }
  return url;
}

export const API_BASE_URL = resolveBaseUrl();

export const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
    'X-Client-Type': 'web',
  },
  timeout: 30000,
});

// Extend internal config for slow-request timers and retry flag
interface TimedRequestConfig extends InternalAxiosRequestConfig {
  _slowTimer?: ReturnType<typeof setTimeout>;
  _retry?: boolean;
}

// Request interceptor: inject token & monitor slow connection
api.interceptors.request.use(
  (config: TimedRequestConfig) => {
    const token = localStorage.getItem('super_admin_token');
    if (token && config.headers) {
      config.headers.Authorization = `Bearer ${token}`;
    }

    // For auth endpoints allow more time before showing slow alert (cold starts & secure hashing)
    const isAuth = config.url?.includes('/auth/');
    const slowThreshold = isAuth ? 12000 : 7000;

    if (typeof window !== 'undefined') {
      config._slowTimer = setTimeout(() => {
        window.dispatchEvent(new CustomEvent('presnt:network-slow'));
      }, slowThreshold);
    }

    return config;
  },
  (error) => Promise.reject(error)
);

// Mutex and queue for concurrent requests during silent refresh
let isRefreshing = false;
let failedQueue: Array<{
  resolve: (token: string) => void;
  reject: (error: unknown) => void;
}> = [];

const processQueue = (error: unknown, token: string | null = null) => {
  failedQueue.forEach((prom) => {
    if (error) {
      prom.reject(error);
    } else if (token) {
      prom.resolve(token);
    }
  });
  failedQueue = [];
};

const triggerSessionExpired = () => {
  if (typeof window === 'undefined') return;
  const currentPath = window.location.pathname + window.location.search;
  if (window.location.pathname !== '/login') {
    sessionStorage.setItem('auth_return_url', currentPath);
    sessionStorage.setItem('session_expired_notice', 'true');

    localStorage.removeItem('super_admin_token');
    localStorage.removeItem('super_admin_refresh_token');
    localStorage.removeItem('super_admin_user');
    clearApiGetCache();

    window.dispatchEvent(
      new CustomEvent('presnt:session-expired', {
        detail: { returnUrl: currentPath },
      })
    );
  }
};

// Response interceptor to handle unauthorized/forbidden & network state
api.interceptors.response.use(
  (response) => {
    const config = response.config as TimedRequestConfig;
    if (config._slowTimer) {
      clearTimeout(config._slowTimer);
    }
    if (typeof window !== 'undefined' && navigator.onLine) {
      window.dispatchEvent(new CustomEvent('presnt:network-online'));
    }

    // Backend envelopes responses with { success, data }
    return response.data?.data !== undefined ? response.data.data : response.data;
  },
  async (error: AxiosError) => {
    const config = error.config as TimedRequestConfig | undefined;
    if (config?._slowTimer) {
      clearTimeout(config._slowTimer);
    }

    // Detect offline / connection failure
    if (
      typeof window !== 'undefined' &&
      (!navigator.onLine || error.code === 'ERR_NETWORK' || error.message?.includes('Network Error') || !error.response)
    ) {
      window.dispatchEvent(new CustomEvent('presnt:network-offline'));
    }

    const originalRequest = config;
    const isAuthEndpoint = originalRequest?.url?.includes('/auth/login') || originalRequest?.url?.includes('/auth/refresh');

    // Silent Token Refresh: Intercept 401 and refresh automatically if refresh token exists
    if (error.response?.status === 401 && originalRequest && !originalRequest._retry && !isAuthEndpoint) {
      const storedRefreshToken = localStorage.getItem('super_admin_refresh_token');

      if (!storedRefreshToken) {
        triggerSessionExpired();
        return Promise.reject(error);
      }

      if (isRefreshing) {
        return new Promise<string>((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        })
          .then((newToken) => {
            if (originalRequest.headers) {
              originalRequest.headers.Authorization = `Bearer ${newToken}`;
            }
            return api(originalRequest);
          })
          .catch((err) => Promise.reject(err));
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        const refreshResponse = await axios.post(
          `${API_BASE_URL}/auth/refresh`,
          { refreshToken: storedRefreshToken },
          {
            headers: {
              'Content-Type': 'application/json',
              'X-Client-Type': 'web',
            },
          }
        );

        const data = refreshResponse.data?.data || refreshResponse.data;
        const newAccessToken = data?.token || data?.access_token;
        const newRefreshToken = data?.refreshToken || data?.refresh_token;

        if (!newAccessToken) {
          throw new Error('No access token returned from refresh endpoint.');
        }

        localStorage.setItem('super_admin_token', newAccessToken);
        if (newRefreshToken) {
          localStorage.setItem('super_admin_refresh_token', newRefreshToken);
        }

        processQueue(null, newAccessToken);

        if (originalRequest.headers) {
          originalRequest.headers.Authorization = `Bearer ${newAccessToken}`;
        }
        return api(originalRequest);
      } catch (refreshErr) {
        processQueue(refreshErr, null);
        triggerSessionExpired();
        return Promise.reject(refreshErr);
      } finally {
        isRefreshing = false;
      }
    }

    if (error.response?.status === 401 && (!originalRequest || originalRequest._retry || isAuthEndpoint)) {
      if (!originalRequest?.url?.includes('/auth/login')) {
        triggerSessionExpired();
      }
    }

    return Promise.reject(error);
  }
);

export default api;

// In-memory GET response cache (60s TTL) + in-flight request deduplication
// Automatically cleared on any mutation (POST/PATCH/PUT/DELETE) or logout so data is never stale after edits.
const GET_CACHE_TTL_MS = 60_000;
const GET_CACHE_MAX_ENTRIES = 200;
const NO_CACHE_URL_PATTERNS = ['/auth/', '/health', '/cards/lookup/', '/scan-timing-metrics'];

const getResponseCache = new Map<string, { data: unknown; expiresAt: number }>();
const inFlightGets = new Map<string, Promise<unknown>>();

export function clearApiGetCache(): void {
  getResponseCache.clear();
}

function buildGetCacheKey(url: string, config?: AxiosRequestConfig): string {
  if (!config?.params) return url;
  const entries = Object.entries(config.params as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `${url}?${JSON.stringify(entries)}`;
}

function shouldCacheGet(url: string, config?: AxiosRequestConfig): boolean {
  if (config?.responseType && config.responseType !== 'json') return false;
  if (config?.signal) return false;
  if (config?.headers && (config.headers as Record<string, unknown>)['X-Bypass-Cache']) return false;
  const params = config?.params as Record<string, unknown> | undefined;
  if (params && (params.fresh || params._t || params.nocache)) return false;
  return !NO_CACHE_URL_PATTERNS.some((pattern) => url.includes(pattern));
}

function setCacheEntry(key: string, data: unknown): void {
  if (getResponseCache.size >= GET_CACHE_MAX_ENTRIES) {
    const oldestKey = getResponseCache.keys().next().value;
    if (oldestKey !== undefined) getResponseCache.delete(oldestKey);
  }
  getResponseCache.set(key, { data, expiresAt: Date.now() + GET_CACHE_TTL_MS });
}

// The response interceptor unwraps the backend's { success, data } envelope.
export const request = {
  get: <T>(url: string, config?: AxiosRequestConfig): Promise<T> => {
    if (!shouldCacheGet(url, config)) {
      return api.get(url, config) as unknown as Promise<T>;
    }
    const key = buildGetCacheKey(url, config);
    const cached = getResponseCache.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      return Promise.resolve(cached.data as T);
    }
    const existingInFlight = inFlightGets.get(key);
    if (existingInFlight) {
      return existingInFlight as Promise<T>;
    }
    const promise = (api.get(url, config) as unknown as Promise<T>)
      .then((data) => {
        setCacheEntry(key, data);
        return data;
      })
      .finally(() => {
        inFlightGets.delete(key);
      });
    inFlightGets.set(key, promise);
    return promise;
  },
  post: <T>(url: string, data?: unknown): Promise<T> =>
    (api.post(url, data) as unknown as Promise<T>).then((res) => {
      clearApiGetCache();
      return res;
    }),
  patch: <T>(url: string, data?: unknown): Promise<T> =>
    (api.patch(url, data) as unknown as Promise<T>).then((res) => {
      clearApiGetCache();
      return res;
    }),
  put: <T>(url: string, data?: unknown): Promise<T> =>
    (api.put(url, data) as unknown as Promise<T>).then((res) => {
      clearApiGetCache();
      return res;
    }),
  delete: <T>(url: string, config?: AxiosRequestConfig): Promise<T> =>
    (api.delete(url, config) as unknown as Promise<T>).then((res) => {
      clearApiGetCache();
      return res;
    }),
};
