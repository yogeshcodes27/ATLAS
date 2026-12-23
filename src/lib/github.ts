import type { GitHubMetadata, ReadmeStatus } from '@/types/database';
import { parseGitHubRepoUrl } from './url';

const MAX_README_BYTES = 512 * 1024; // 512 KB UTF-8 cap
const DEFAULT_TIMEOUT_MS = 8000;

export interface GitHubRateLimitState {
  remaining: number | null;
  limit: number | null;
  resetAt: number | null;
}

const rateLimitState: GitHubRateLimitState = {
  remaining: null,
  limit: null,
  resetAt: null,
};

function recordRateLimit(headers: Headers) {
  const remaining = headers.get('x-ratelimit-remaining');
  const limit = headers.get('x-ratelimit-limit');
  const reset = headers.get('x-ratelimit-reset');
  if (remaining !== null) rateLimitState.remaining = Number.parseInt(remaining, 10);
  if (limit !== null) rateLimitState.limit = Number.parseInt(limit, 10);
  if (reset !== null) rateLimitState.resetAt = Number.parseInt(reset, 10) * 1000;
}

export function getGitHubRateLimitState(): GitHubRateLimitState {
  return { ...rateLimitState };
}

function combineSignals(timeoutMs: number, externalSignal?: AbortSignal): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  return {
    signal: controller.signal,
    cleanup: () => {
      globalThis.clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    },
  };
}

/**
 * Decode GitHub base64 README content safely as UTF-8 (preserving emoji and non-ASCII text)
 * and cap total byte size to avoid oversized DB writes or browser stalls.
 */
export function decodeBase64Utf8(base64Content: string): {
  text: string;
  byteSize: number;
  isTruncated: boolean;
} {
  const cleaned = base64Content.replace(/\s+/g, '');
  const binary = atob(cleaned);
  const byteSize = binary.length;
  const isTruncated = byteSize > MAX_README_BYTES;
  const sliceLen = isTruncated ? MAX_README_BYTES : byteSize;
  const bytes = new Uint8Array(sliceLen);
  for (let i = 0; i < sliceLen; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  return { text, byteSize, isTruncated };
}

export function resolveGitHubAssetUrl(
  rawHref: string,
  owner: string,
  repo: string,
  branch: string,
  kind: 'image' | 'link',
): string {
  const trimmed = rawHref.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('#')) return trimmed;
  if (/^(https?:|mailto:)/i.test(trimmed)) return trimmed;
  if (/^(javascript:|data:|vbscript:)/i.test(trimmed)) return '';

  const safeBranch = encodeURIComponent(branch || 'HEAD');
  const normalizedPath = trimmed.replace(/^\.?\//, '').replace(/^\/+/, '');
  if (kind === 'image') {
    return `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${safeBranch}/${normalizedPath}`;
  }
  return `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/blob/${safeBranch}/${normalizedPath}`;
}

export interface GitHubFetchResult {
  title: string;
  description: string | null;
  metadata: GitHubMetadata;
  warning?: string;
}

export async function fetchGitHubRepo(
  url: string,
  externalSignal?: AbortSignal,
): Promise<GitHubFetchResult | null> {
  const parsed = parseGitHubRepoUrl(url);
  if (!parsed) return null;

  const endpoint = `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}`;
  const { signal, cleanup } = combineSignals(DEFAULT_TIMEOUT_MS, externalSignal);

  try {
    const response = await fetch(endpoint, {
      headers: { Accept: 'application/vnd.github+json' },
      signal,
    });
    recordRateLimit(response.headers);

    if (response.status === 404) {
      return {
        title: `${parsed.owner}/${parsed.repo}`,
        description: null,
        metadata: {
          owner: parsed.owner,
          repo: parsed.repo,
          full_name: `${parsed.owner}/${parsed.repo}`,
          is_private_or_unavailable: true,
          fetched_at: new Date().toISOString(),
        },
        warning: 'Repository is private or not accessible without authentication. Saved basic reference only.',
      };
    }

    if (response.status === 403 || response.status === 429) {
      return {
        title: `${parsed.owner}/${parsed.repo}`,
        description: null,
        metadata: {
          owner: parsed.owner,
          repo: parsed.repo,
          full_name: `${parsed.owner}/${parsed.repo}`,
          is_private_or_unavailable: true,
          fetched_at: new Date().toISOString(),
        },
        warning: 'GitHub API rate limit reached. Saved URL cleanly; you can retry fetching metadata later.',
      };
    }

    if (!response.ok) {
      return null;
    }

    const data = (await response.json()) as {
      id?: number;
      name: string;
      full_name: string;
      description: string | null;
      owner?: { login?: string };
      stargazers_count?: number;
      forks_count?: number;
      open_issues_count?: number;
      archived?: boolean;
      language?: string | null;
      topics?: string[];
      license?: { spdx_id?: string; name?: string } | null;
      pushed_at?: string | null;
      homepage?: string | null;
      default_branch?: string;
    };

    return {
      title: data.full_name || `${parsed.owner}/${parsed.repo}`,
      description: data.description || null,
      metadata: {
        repo_id: typeof data.id === 'number' ? data.id : undefined,
        owner: data.owner?.login || parsed.owner,
        repo: data.name || parsed.repo,
        full_name: data.full_name,
        stars: typeof data.stargazers_count === 'number' ? data.stargazers_count : undefined,
        forks: typeof data.forks_count === 'number' ? data.forks_count : undefined,
        open_issues: typeof data.open_issues_count === 'number' ? data.open_issues_count : undefined,
        archived: typeof data.archived === 'boolean' ? data.archived : undefined,
        language: data.language ?? null,
        topics: Array.isArray(data.topics) ? data.topics.slice(0, 8) : [],
        license:
          data.license?.spdx_id && data.license.spdx_id !== 'NOASSERTION'
            ? data.license.spdx_id
            : data.license?.name ?? null,
        pushed_at: data.pushed_at ?? null,
        homepage: data.homepage || null,
        default_branch: data.default_branch,
        fetched_at: new Date().toISOString(),
      },
    };
  } catch {
    return {
      title: `${parsed.owner}/${parsed.repo}`,
      description: null,
      metadata: {
        owner: parsed.owner,
        repo: parsed.repo,
        full_name: `${parsed.owner}/${parsed.repo}`,
        is_private_or_unavailable: true,
        fetched_at: new Date().toISOString(),
      },
      warning: 'Network error or timeout while reaching GitHub API. Saved basic repository reference.',
    };
  } finally {
    cleanup();
  }
}

export interface GitHubReadmeFetchResult {
  status: ReadmeStatus;
  content: string | null;
  source_url: string;
  html_url: string | null;
  sha: string | null;
  default_branch: string | null;
  byte_size: number;
  is_truncated: boolean;
  error_message: string | null;
  unchanged?: boolean;
  fetched_at: string;
}

export async function fetchGitHubReadme(
  owner: string,
  repo: string,
  options?: { knownSha?: string | null; defaultBranch?: string | null; signal?: AbortSignal },
): Promise<GitHubReadmeFetchResult> {
  const endpoint = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/readme`;
  const { signal, cleanup } = combineSignals(DEFAULT_TIMEOUT_MS, options?.signal);
  const now = new Date().toISOString();

  try {
    const response = await fetch(endpoint, {
      headers: { Accept: 'application/vnd.github+json' },
      signal,
    });
    recordRateLimit(response.headers);

    if (response.status === 404) {
      return {
        status: 'missing',
        content: null,
        source_url: endpoint,
        html_url: null,
        sha: null,
        default_branch: options?.defaultBranch ?? null,
        byte_size: 0,
        is_truncated: false,
        error_message: 'This repository does not have a README file (or it is private).',
        fetched_at: now,
      };
    }

    if (response.status === 403 || response.status === 429) {
      return {
        status: 'error',
        content: null,
        source_url: endpoint,
        html_url: null,
        sha: null,
        default_branch: options?.defaultBranch ?? null,
        byte_size: 0,
        is_truncated: false,
        error_message: 'GitHub API rate limit reached. Try refreshing again shortly.',
        fetched_at: now,
      };
    }

    if (!response.ok) {
      return {
        status: 'error',
        content: null,
        source_url: endpoint,
        html_url: null,
        sha: null,
        default_branch: options?.defaultBranch ?? null,
        byte_size: 0,
        is_truncated: false,
        error_message: `GitHub API returned status ${response.status}.`,
        fetched_at: now,
      };
    }

    const data = (await response.json()) as {
      content?: string;
      encoding?: string;
      sha?: string;
      html_url?: string;
      download_url?: string;
      size?: number;
    };

    const sha = data.sha ?? null;
    if (sha && options?.knownSha && sha === options.knownSha) {
      return {
        status: 'available',
        content: null,
        source_url: data.download_url || endpoint,
        html_url: data.html_url ?? null,
        sha,
        default_branch: options?.defaultBranch ?? null,
        byte_size: data.size ?? 0,
        is_truncated: false,
        error_message: null,
        unchanged: true,
        fetched_at: now,
      };
    }

    let decoded = { text: '', byteSize: 0, isTruncated: false };
    if (data.content && (!data.encoding || data.encoding === 'base64')) {
      decoded = decodeBase64Utf8(data.content);
    } else if (data.download_url) {
      const rawRes = await fetch(data.download_url, { signal });
      if (rawRes.ok) {
        const rawText = await rawRes.text();
        const encoded = new TextEncoder().encode(rawText);
        const isTruncated = encoded.byteLength > MAX_README_BYTES;
        decoded = {
          text: isTruncated
            ? new TextDecoder('utf-8', { fatal: false }).decode(encoded.slice(0, MAX_README_BYTES))
            : rawText,
          byteSize: encoded.byteLength,
          isTruncated,
        };
      }
    }

    return {
      status: decoded.text ? 'available' : 'missing',
      content: decoded.text || null,
      source_url: data.download_url || endpoint,
      html_url: data.html_url ?? null,
      sha,
      default_branch: options?.defaultBranch ?? null,
      byte_size: decoded.byteSize,
      is_truncated: decoded.isTruncated,
      error_message: decoded.text ? null : 'README file is empty.',
      fetched_at: now,
    };
  } catch (err) {
    const aborted = err instanceof DOMException && err.name === 'AbortError';
    return {
      status: 'error',
      content: null,
      source_url: endpoint,
      html_url: null,
      sha: null,
      default_branch: options?.defaultBranch ?? null,
      byte_size: 0,
      is_truncated: false,
      error_message: aborted
        ? 'README request timed out or was cancelled.'
        : 'Network error while fetching README from GitHub.',
      fetched_at: now,
    };
  } finally {
    cleanup();
  }
}

export interface DiscoveredRepo {
  id: number;
  full_name: string;
  html_url: string;
  description: string | null;
  stargazers_count: number;
  forks_count?: number;
  open_issues_count?: number;
  archived?: boolean;
  disabled?: boolean;
  default_branch?: string;
  language: string | null;
  topics: string[];
  pushed_at: string;
  license?: { spdx_id?: string; name?: string } | null;
  owner: { login: string };
}

export async function searchGitHubRepos(
  query: string,
  options?: {
    perPage?: number;
    sort?: 'stars' | 'updated' | 'best-match';
    signal?: AbortSignal;
  },
): Promise<{
  items: DiscoveredRepo[];
  error?: string;
  rateLimited?: boolean;
}> {
  const q = encodeURIComponent(query.trim());
  const perPage = options?.perPage ?? 12;
  const sortParam = options?.sort && options.sort !== 'best-match' ? `&sort=${options.sort}&order=desc` : '';
  const url = `https://api.github.com/search/repositories?q=${q}${sortParam}&per_page=${perPage}`;

  const { signal, cleanup } = combineSignals(DEFAULT_TIMEOUT_MS, options?.signal);

  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/vnd.github+json' },
      signal,
    });
    recordRateLimit(response.headers);

    if (response.status === 403 || response.status === 429) {
      return {
        items: [],
        rateLimited: true,
        error: 'GitHub public search rate limit reached. Wait a moment and try again.',
      };
    }

    if (!response.ok) {
      return {
        items: [],
        error: `GitHub API returned status ${response.status}.`,
      };
    }

    const data = (await response.json()) as { items?: DiscoveredRepo[] };
    return { items: Array.isArray(data.items) ? data.items : [] };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { items: [], error: undefined };
    }
    return {
      items: [],
      error: 'Unable to reach GitHub right now. Check your connection and retry.',
    };
  } finally {
    cleanup();
  }
}
