import type { DiscoverySourceId } from './types';

const DEFAULT_TTL_MS = 15 * 60 * 1000; // 15 minutes
const STORAGE_PREFIX = 'devatlas_ms_cache_v1:';

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const memoryCache = new Map<string, CacheEntry<unknown>>();

function makeKey(source: DiscoverySourceId | 'core', key: string): string {
  return `${STORAGE_PREFIX}${source}:${key}`;
}

export function readSourceCache<T>(source: DiscoverySourceId | 'core', key: string): T | null {
  const fullKey = makeKey(source, key);
  const now = Date.now();
  const mem = memoryCache.get(fullKey) as CacheEntry<T> | undefined;
  if (mem && mem.expiresAt > now) {
    return mem.value;
  }
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(fullKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEntry<T>;
    if (parsed.expiresAt > now) {
      memoryCache.set(fullKey, parsed);
      return parsed.value;
    }
    window.sessionStorage.removeItem(fullKey);
  } catch {
    // Ignore storage quota or serialization errors
  }
  return null;
}

export function writeSourceCache<T>(
  source: DiscoverySourceId | 'core',
  key: string,
  value: T,
  ttlMs = DEFAULT_TTL_MS,
): void {
  const fullKey = makeKey(source, key);
  const entry: CacheEntry<T> = { value, expiresAt: Date.now() + ttlMs };
  memoryCache.set(fullKey, entry);
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(fullKey, JSON.stringify(entry));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearSourceCache(source?: DiscoverySourceId): void {
  const prefix = source ? `${STORAGE_PREFIX}${source}:` : STORAGE_PREFIX;
  for (const key of Array.from(memoryCache.keys())) {
    if (key.startsWith(prefix)) memoryCache.delete(key);
  }
  if (typeof window === 'undefined') return;
  try {
    for (let i = window.sessionStorage.length - 1; i >= 0; i -= 1) {
      const k = window.sessionStorage.key(i);
      if (k && k.startsWith(prefix)) window.sessionStorage.removeItem(k);
    }
  } catch {
    // Ignore storage issues
  }
}
