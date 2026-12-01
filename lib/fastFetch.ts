"use client";

interface CacheEntry<T = unknown> {
  data: T;
  timestamp: number;
}

const memoryCache = new Map<string, CacheEntry>();
const inFlightRequests = new Map<string, Promise<unknown>>();

const DEFAULT_TTL_MS = 30 * 1000; // 30s fresh window; stale data still returns immediately!

/**
 * Returns cached data immediately if present in memory (0ms).
 */
export function getCachedData<T = unknown>(key: string): T | null {
  const entry = memoryCache.get(key);
  return entry ? (entry.data as T) : null;
}

/**
 * Stores data in memory cache manually (e.g. after optimistic update).
 */
export function setCachedData<T = unknown>(key: string, data: T): void {
  memoryCache.set(key, { data, timestamp: Date.now() });
}

/**
 * Invalidates all cache entries whose URL starts with the given prefix.
 */
export function invalidateCache(prefix?: string): void {
  if (!prefix) {
    memoryCache.clear();
    return;
  }
  for (const key of Array.from(memoryCache.keys())) {
    if (key.startsWith(prefix)) {
      memoryCache.delete(key);
    }
  }
}

/**
 * Deduplicated fetch with Stale-While-Revalidate (SWR) support.
 * - Deduplicates concurrent identical GET requests (e.g. /api/auth/me called by multiple components).
 * - If cached data exists, callers can render instantly and call onRevalidate when fresh data arrives.
 */
export async function fastFetch<T = any>(
  url: string,
  options?: {
    ttlMs?: number;
    forceRefresh?: boolean;
    onRevalidate?: (freshData: T) => void;
  }
): Promise<T | null> {
  const ttlMs = options?.ttlMs ?? DEFAULT_TTL_MS;
  const existing = memoryCache.get(url);
  const now = Date.now();

  const doNetworkFetch = async (): Promise<T | null> => {
    const existingPromise = inFlightRequests.get(url);
    if (existingPromise) {
      return existingPromise as Promise<T | null>;
    }

    const promise = fetch(url, { credentials: "include" })
      .then(async (res) => {
        if (!res.ok) return null;
        const json = (await res.json()) as T;
        memoryCache.set(url, { data: json, timestamp: Date.now() });
        return json;
      })
      .catch(() => null)
      .finally(() => {
        inFlightRequests.delete(url);
      });

    inFlightRequests.set(url, promise);
    return promise;
  };

  if (existing && !options?.forceRefresh) {
    const isFresh = now - existing.timestamp < ttlMs;
    if (isFresh) {
      return existing.data as T;
    }

    // Stale: return cached data immediately & revalidate in background
    doNetworkFetch().then((fresh) => {
      if (fresh && options?.onRevalidate) {
        options.onRevalidate(fresh);
      }
    });
    return existing.data as T;
  }

  return doNetworkFetch();
}
