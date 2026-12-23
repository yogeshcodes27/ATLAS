import { fetchGitHubReadme, searchGitHubRepos, type DiscoveredRepo } from './github';
import type { SearchIntent } from './intent';

const CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const STORAGE_PREFIX = 'devatlas_cache_v1:';

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const memoryCache = new Map<string, CacheEntry<unknown>>();

function readCache<T>(key: string): T | null {
  const fullKey = `${STORAGE_PREFIX}${key}`;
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
    // Ignore storage quota/serialization issues
  }
  return null;
}

function writeCache<T>(key: string, value: T, ttlMs = CACHE_TTL_MS): void {
  const fullKey = `${STORAGE_PREFIX}${key}`;
  const entry: CacheEntry<T> = { value, expiresAt: Date.now() + ttlMs };
  memoryCache.set(fullKey, entry);
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(fullKey, JSON.stringify(entry));
  } catch {
    // Ignore storage quota errors
  }
}

export interface CachedReadmeSnippet {
  content: string | null;
  status: 'available' | 'missing' | 'error';
  sha: string | null;
  html_url: string | null;
  default_branch: string | null;
  byte_size: number;
  is_truncated: boolean;
  fetched_at: string;
}

export async function fetchCachedReadmePreview(
  owner: string,
  repo: string,
  defaultBranch?: string | null,
  signal?: AbortSignal,
): Promise<CachedReadmeSnippet> {
  const cacheKey = `readme:${owner.toLowerCase()}/${repo.toLowerCase()}`;
  const cached = readCache<CachedReadmeSnippet>(cacheKey);
  if (cached) return cached;

  const res = await fetchGitHubReadme(owner, repo, { defaultBranch, signal });
  const snippet: CachedReadmeSnippet = {
    content: res.content,
    status: res.status,
    sha: res.sha,
    html_url: res.html_url,
    default_branch: res.default_branch,
    byte_size: res.byte_size,
    is_truncated: res.is_truncated,
    fetched_at: res.fetched_at,
  };
  if (res.status !== 'error') {
    writeCache(cacheKey, snippet);
  }
  return snippet;
}

/**
 * Construct up to 2–3 clean, flat GitHub repository search queries from structured intent.
 * Avoids nested parenthesized boolean expressions that GitHub Search API rejects or empties.
 */
export function buildTargetedQueries(intent: SearchIntent): string[] {
  const queries: string[] = [];
  const langQualifier = intent.language ? ` language:${intent.language}` : '';
  const notQualifiers = intent.exclusions.slice(0, 2).map((e) => ` -${e}`).join('');

  if (intent.capabilities.includes('baas')) {
    queries.push(`"firebase alternative" self-hosted${langQualifier}${notQualifiers}`);
    queries.push(`topic:firebase-alternative${langQualifier}${notQualifiers}`);
    return queries;
  }

  if (intent.resourceType === 'mcp' && intent.integrations.length > 0) {
    const intg = intent.integrations[0];
    const intgWord = intg === 'postgresql' ? 'postgres' : intg;
    queries.push(`mcp ${intgWord} in:name,description${langQualifier}${notQualifiers}`);
    queries.push(`"model context protocol" ${intgWord} in:readme${langQualifier}${notQualifiers}`);
    return queries;
  }

  if (intent.capabilities.includes('node editor')) {
    queries.push(`react node editor in:name,description${notQualifiers}`);
    queries.push(`topic:react-flow${notQualifiers}`);
    return queries;
  }

  if (intent.capabilities.includes('browser automation')) {
    queries.push(`browser ai agent in:name,description${langQualifier}${notQualifiers}`);
    queries.push(`topic:browser-automation ai${langQualifier}${notQualifiers}`);
    return queries;
  }

  if (intent.capabilities.includes('local-first') && intent.capabilities.includes('note-taking')) {
    queries.push(`local-first notes in:name,description${langQualifier}${notQualifiers}`);
    queries.push(`topic:local-first markdown${langQualifier}${notQualifiers}`);
    return queries;
  }

  if (intent.capabilities.includes('image segmentation')) {
    queries.push(`satellite segmentation in:name,description${langQualifier}${notQualifiers}`);
    queries.push(`remote sensing segmentation in:readme${langQualifier}${notQualifiers}`);
    return queries;
  }

  if (intent.capabilities.includes('text-to-sql')) {
    queries.push(`text-to-sql natural language in:name,description${langQualifier}${notQualifiers}`);
    queries.push(`topic:text-to-sql${langQualifier}${notQualifiers}`);
    return queries;
  }

  const primaryTerms = intent.coreTerms.slice(0, 4).join(' ');
  if (primaryTerms) {
    queries.push(`${primaryTerms} in:name,description${langQualifier}${notQualifiers}`);
  }
  if (intent.expandedConcepts.length > 0) {
    const conceptTopic = intent.expandedConcepts[0];
    const secondTerm = intent.technologies[0] ?? intent.integrations[0] ?? '';
    queries.push(`topic:${conceptTopic}${secondTerm ? ` ${secondTerm}` : ''}${langQualifier}${notQualifiers}`);
  } else if (intent.coreTerms.length >= 2) {
    queries.push(`${intent.coreTerms.slice(0, 3).join(' ')} in:readme${langQualifier}${notQualifiers}`);
  }

  return Array.from(new Set(queries.filter((q) => q.trim().length > 0))).slice(0, 3);
}

export interface RetrievalResult {
  candidates: DiscoveredRepo[];
  queriesUsed: string[];
  cacheHit: boolean;
  rateLimited: boolean;
  error?: string;
}

export async function retrieveCandidates(
  intent: SearchIntent,
  signal?: AbortSignal,
): Promise<RetrievalResult> {
  const queries = buildTargetedQueries(intent);
  if (queries.length === 0) {
    return { candidates: [], queriesUsed: [], cacheHit: false, rateLimited: false };
  }

  const cacheKey = `search:${intent.rawQuery.toLowerCase()}`;
  const cached = readCache<RetrievalResult>(cacheKey);
  if (cached) {
    return { ...cached, cacheHit: true };
  }

  const seen = new Map<number, DiscoveredRepo>();
  let rateLimited = false;
  let lastError: string | undefined;

  for (const q of queries) {
    if (signal?.aborted) break;
    const res = await searchGitHubRepos(q, { perPage: 10, sort: 'best-match', signal });
    if (res.rateLimited) {
      rateLimited = true;
      lastError = res.error;
      break;
    }
    if (res.error) lastError = res.error;
    for (const item of res.items) {
      if (item.disabled) continue;
      if (!seen.has(item.id)) {
        seen.set(item.id, item);
      }
    }
  }

  const result: RetrievalResult = {
    candidates: Array.from(seen.values()),
    queriesUsed: queries,
    cacheHit: false,
    rateLimited,
    error: seen.size === 0 ? lastError : undefined,
  };

  if (result.candidates.length > 0 && !rateLimited) {
    writeCache(cacheKey, result);
  }
  return result;
}
