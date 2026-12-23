import { fetchCachedReadmePreview, retrieveCandidates } from '@/lib/discovery';
import { normalizeExternalId } from '@/lib/text';
import type { ConnectorResult, ConnectorSearchContext, DiscoveryConnector, RawDiscoveredItem } from '../types';

const MAX_README_CHECKS = 6;

export const githubConnector: DiscoveryConnector = {
  id: 'github',
  label: 'GitHub',
  supportedKinds: ['repo'],

  async search({ intent, filters, signal }: ConnectorSearchContext): Promise<ConnectorResult> {
    const effectiveIntent =
      filters?.language && filters.language !== 'all' && !intent.language
        ? { ...intent, language: filters.language }
        : intent;

    const retrieval = await retrieveCandidates(effectiveIntent, signal);

    if (retrieval.rateLimited && retrieval.candidates.length === 0) {
      return {
        items: [],
        status: 'rate_limited',
        cached: retrieval.cacheHit,
        message: retrieval.error ?? 'GitHub public search rate limit reached.',
        queriesUsed: retrieval.queriesUsed,
        filterOrigins: {
          query: 'api',
          language: effectiveIntent.language ? 'api' : 'local',
        },
      };
    }

    if (retrieval.error && retrieval.candidates.length === 0) {
      return {
        items: [],
        status: 'error',
        cached: retrieval.cacheHit,
        message: retrieval.error,
        queriesUsed: retrieval.queriesUsed,
      };
    }

    const now = new Date().toISOString();
    const top = retrieval.candidates.slice(0, 14);

    // Fetch cached/live README previews for only top candidates to respect rate limits
    const readmeMap = new Map<number, Awaited<ReturnType<typeof fetchCachedReadmePreview>>>();
    for (let i = 0; i < Math.min(top.length, MAX_README_CHECKS); i += 3) {
      if (signal.aborted) break;
      const batch = top.slice(i, i + 3);
      const batchRes = await Promise.all(
        batch.map(async (repo) => {
          const [owner, name] = repo.full_name.split('/');
          if (!owner || !name) return null;
          const preview = await fetchCachedReadmePreview(owner, name, repo.default_branch ?? null, signal);
          return { id: repo.id, preview };
        }),
      );
      for (const entry of batchRes) {
        if (entry) readmeMap.set(entry.id, entry.preview);
      }
    }

    const items: RawDiscoveredItem[] = top.map((repo) => {
      const rm = readmeMap.get(repo.id);
      const licenseName =
        repo.license?.spdx_id && repo.license.spdx_id !== 'NOASSERTION'
          ? repo.license.spdx_id
          : repo.license?.name ?? null;

      return {
        externalId: normalizeExternalId('github', repo.id),
        source: 'github',
        resourceKind: 'repo',
        saveResourceType:
          intent.resourceType === 'mcp' || repo.topics?.includes('mcp') ? 'mcp' : 'repo',
        title: repo.full_name,
        description: repo.description || null,
        canonicalUrl: repo.html_url,
        author: repo.owner?.login ?? null,
        topics: Array.isArray(repo.topics) ? repo.topics.slice(0, 8) : [],
        publishedAt: null,
        updatedAt: repo.pushed_at ?? null,
        license: licenseName,
        hasDocumentation: rm
          ? rm.status === 'available'
          : null,
        nativeMetrics: {
          repoId: typeof repo.id === 'number' ? repo.id : null,
          owner: repo.owner?.login ?? null,
          fullName: repo.full_name,
          stars: typeof repo.stargazers_count === 'number' ? repo.stargazers_count : null,
          forks: typeof repo.forks_count === 'number' ? repo.forks_count : null,
          openIssues: typeof repo.open_issues_count === 'number' ? repo.open_issues_count : null,
          archived: typeof repo.archived === 'boolean' ? repo.archived : null,
          language: repo.language ?? null,
          defaultBranch: repo.default_branch ?? null,
        },
        lastVerifiedAt: now,
        // Strictly keep GitHub README previews inside cachedReadme (never sourceContent)
        cachedReadme:
          rm && rm.status === 'available' && rm.content
            ? {
                content: rm.content,
                source_url: null,
                html_url: rm.html_url,
                sha: rm.sha,
                default_branch: rm.default_branch,
                byte_size: rm.byte_size,
                is_truncated: rm.is_truncated,
                fetched_at: rm.fetched_at,
              }
            : null,
        sourceContent: null,
      };
    });

    return {
      items,
      status: items.length > 0 ? 'ok' : 'empty',
      cached: retrieval.cacheHit,
      message: retrieval.rateLimited ? 'GitHub rate limit reached; showing partial cached/retrieved repos.' : undefined,
      queriesUsed: retrieval.queriesUsed,
      filterOrigins: {
        query: 'api',
        language: effectiveIntent.language ? 'api' : 'local',
      },
    };
  },
};
