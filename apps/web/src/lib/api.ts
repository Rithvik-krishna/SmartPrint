export const API_URL =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

export function getAuthToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem('smartprint_token');
}

const memoryCache = new Map<string, unknown>();
const cacheTimestamps = new Map<string, number>();
const inflightGets = new Map<string, Promise<unknown>>();
const CACHE_PREFIX = 'smartprint_cache:';

export function getCached<T>(key: string): T | null {
  if (memoryCache.has(key)) {
    return memoryCache.get(key) as T;
  }
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(`${CACHE_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as T;
    memoryCache.set(key, parsed);
    return parsed;
  } catch {
    return null;
  }
}

export function setCached<T>(key: string, data: T): void {
  memoryCache.set(key, data);
  cacheTimestamps.set(key, Date.now());
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(`${CACHE_PREFIX}${key}`, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors
  }
}

export function updateShopInCache<T extends { id: string }>(updated: T): void {
  const cached = getCached<T[]>('/shops/my');
  if (!cached) return;
  const exists = cached.some((s) => s.id === updated.id);
  setCached(
    '/shops/my',
    exists ? cached.map((s) => (s.id === updated.id ? { ...s, ...updated } : s)) : [updated, ...cached],
  );
}

export function invalidateCache(prefix?: string): void {
  for (const key of Array.from(memoryCache.keys())) {
    if (!prefix || key.startsWith(prefix)) {
      memoryCache.delete(key);
      cacheTimestamps.delete(key);
    }
  }
  if (typeof window === 'undefined') return;
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const storageKey = sessionStorage.key(i);
      if (storageKey?.startsWith(CACHE_PREFIX)) {
        const key = storageKey.slice(CACHE_PREFIX.length);
        if (!prefix || key.startsWith(prefix)) {
          sessionStorage.removeItem(storageKey);
        }
      }
    }
  } catch {
    // Ignore storage errors
  }
}

export function setAuthToken(token: string | null) {
  if (typeof window === 'undefined') return;
  if (token) {
    localStorage.setItem('smartprint_token', token);
  } else {
    localStorage.removeItem('smartprint_token');
    invalidateCache();
  }
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { freshWithinMs?: number } = {},
): Promise<T> {
  const { freshWithinMs, ...fetchOptions } = options;
  const method = (fetchOptions.method || 'GET').toUpperCase();
  if (method === 'GET' && !fetchOptions.signal) {
    if (freshWithinMs && memoryCache.has(path)) {
      const ts = cacheTimestamps.get(path) ?? 0;
      if (Date.now() - ts < freshWithinMs) {
        return memoryCache.get(path) as T;
      }
    }
    if (inflightGets.has(path)) {
      return inflightGets.get(path) as Promise<T>;
    }
  }

  const run = async (): Promise<T> => {
    const token = getAuthToken();
    const headers = new Headers(fetchOptions.headers);

    if (!headers.has('Content-Type') && !(fetchOptions.body instanceof FormData)) {
      headers.set('Content-Type', 'application/json');
    }

    if (token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }

    const res = await fetch(`${API_URL}${path}`, {
      ...fetchOptions,
      credentials: 'include',
      headers,
    });

    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      const message = Array.isArray(errBody.message)
        ? errBody.message.join(', ')
        : errBody.message || `Request failed (${res.status})`;
      throw new Error(message);
    }

    const data = (await res.json()) as T;
    if (method === 'GET') {
      setCached(path, data);
    }
    return data;
  };

  if (method === 'GET' && !fetchOptions.signal) {
    const promise = run().finally(() => {
      inflightGets.delete(path);
    });
    inflightGets.set(path, promise);
    return promise;
  }

  return run();
}

export function prefetchApi(path: string, maxAgeMs = 15_000): void {
  if (typeof window === 'undefined' || !getAuthToken()) return;
  if (inflightGets.has(path)) return;
  if (memoryCache.has(path)) {
    const ts = cacheTimestamps.get(path) ?? 0;
    if (Date.now() - ts < maxAgeMs) return;
  }
  void apiFetch(path).catch(() => {
    // Best-effort background prefetch
  });
}
