import type { ResourceType, SourcePlatform } from '@/types/database';

export function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function normalizeUrl(raw: string): string {
  const trimmed = raw.trim();
  const parsed = new URL(trimmed);
  parsed.hash = '';
  const hostname = parsed.hostname.toLowerCase().replace(/^www\./, '');
  let pathname = parsed.pathname.replace(/\/+$/, '');
  if (pathname === '') pathname = '';
  // Drop common tracking parameters
  for (const key of Array.from(parsed.searchParams.keys())) {
    if (key.startsWith('utm_') || key === 'ref' || key === 'fbclid' || key === 'gclid') {
      parsed.searchParams.delete(key);
    }
  }
  const search = parsed.searchParams.toString();
  return `${hostname}${pathname}${search ? `?${search}` : ''}`.toLowerCase();
}

export function extractDomain(raw: string): string {
  try {
    return new URL(raw).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return 'web';
  }
}

export function parseGitHubRepoUrl(raw: string): { owner: string; repo: string } | null {
  try {
    const parsed = new URL(raw);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (host !== 'github.com') return null;
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts.length < 2) return null;
    const owner = parts[0];
    const repo = parts[1].replace(/\.git$/i, '');
    if (!owner || !repo || ['topics', 'explore', 'trending', 'features', 'orgs', 'settings'].includes(owner.toLowerCase())) {
      return null;
    }
    return { owner, repo };
  } catch {
    return null;
  }
}

export function detectResourceType(raw: string): ResourceType {
  try {
    const parsed = new URL(raw);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const path = parsed.pathname.toLowerCase();

    if (host === 'github.com') {
      if (path.includes('mcp') || path.includes('modelcontextprotocol')) return 'mcp';
      if (path.includes('skill')) return 'skill';
      return 'repo';
    }
    if (host.includes('arxiv.org') || host.includes('openreview.net') || host.includes('semanticscholar.org') || host.includes('aclanthology.org') || host === 'doi.org' || host === 'dx.doi.org' || host === 'openalex.org') {
      return 'paper';
    }
    if (host.includes('huggingface.co')) {
      if (path.startsWith('/datasets/')) return 'dataset';
      if (path.startsWith('/spaces/')) return 'space';
      return 'model';
    }
    if (host === 'stackoverflow.com' || host.endsWith('.stackexchange.com') || host === 'superuser.com' || host === 'serverfault.com') {
      return 'discussion';
    }
    if (host.includes('kaggle.com')) return 'dataset';
    if (host.startsWith('docs.') || path.startsWith('/docs') || host.includes('developer.mozilla.org') || host.includes('readthedocs')) {
      return 'docs';
    }
    if (host.includes('figma.com') || host.includes('fonts.google.com') || host.includes('base-ui.com') || host.includes('radix-ui.com') || host.includes('shadcn')) {
      return 'ui_design';
    }
    if (host.includes('youtube.com') || host.includes('youtu.be') || path.includes('tutorial') || path.includes('guide')) {
      return 'tutorial';
    }
    if (host.includes('medium.com') || host.includes('dev.to') || host.includes('substack.com') || path.includes('/blog')) {
      return 'article';
    }
    return 'tool';
  } catch {
    return 'other';
  }
}

export function inferSourcePlatform(raw: string): SourcePlatform {
  try {
    const host = new URL(raw).hostname.toLowerCase().replace(/^www\./, '');
    if (host === 'github.com') return 'github';
    if (host === 'huggingface.co') return 'huggingface';
    if (host === 'openalex.org') return 'openalex';
    if (host === 'doi.org' || host === 'dx.doi.org' || host === 'api.crossref.org') return 'crossref';
    if (
      host === 'stackoverflow.com' ||
      host === 'superuser.com' ||
      host === 'serverfault.com' ||
      host.endsWith('.stackexchange.com')
    ) {
      return 'stackexchange';
    }
    if (host === 'producthunt.com') return 'producthunt';
    return 'web';
  } catch {
    return 'web';
  }
}

export function suggestTitleFromUrl(raw: string): string {
  const gh = parseGitHubRepoUrl(raw);
  if (gh) return `${gh.owner}/${gh.repo}`;
  try {
    const parsed = new URL(raw);
    const lastSegment = parsed.pathname.split('/').filter(Boolean).pop();
    if (!lastSegment) return parsed.hostname.replace(/^www\./, '');
    return decodeURIComponent(lastSegment).replace(/[-_]/g, ' ');
  } catch {
    return raw;
  }
}
