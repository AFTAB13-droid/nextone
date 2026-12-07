import { AuthSession } from "./types";

const USER_CACHE_KEY = "nexton_cached_user_v1";

interface MemoryEntry<T> {
  data: T;
  timestamp: number;
}

const memoryStore = new Map<string, MemoryEntry<unknown>>();
const DEFAULT_TTL_MS = 20_000; // 20s stale-while-revalidate window

export function getCachedUser(): AuthSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(USER_CACHE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as AuthSession;
  } catch {
    return null;
  }
}

export function setCachedUser(user: AuthSession | null) {
  if (typeof window === "undefined") return;
  try {
    if (!user) {
      sessionStorage.removeItem(USER_CACHE_KEY);
    } else {
      sessionStorage.setItem(USER_CACHE_KEY, JSON.stringify(user));
    }
  } catch {}
}

export function clearCachedUser() {
  setCachedUser(null);
  memoryStore.clear();
}

export function getMemoryCache<T>(key: string, maxAgeMs: number = DEFAULT_TTL_MS): T | null {
  const entry = memoryStore.get(key);
  if (!entry) return null;
  if (Date.now() - entry.timestamp > maxAgeMs) return null;
  return entry.data as T;
}

export function setMemoryCache<T>(key: string, data: T) {
  memoryStore.set(key, { data, timestamp: Date.now() });
}

export function invalidateMemoryCache(prefix?: string) {
  if (!prefix) {
    memoryStore.clear();
    return;
  }
  for (const key of Array.from(memoryStore.keys())) {
    if (key.startsWith(prefix)) {
      memoryStore.delete(key);
    }
  }
}
