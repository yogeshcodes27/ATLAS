import { normalizeDoi, normalizeExternalId } from '@/lib/text';
import { readSourceCache, writeSourceCache } from '../cache';
import { reconstructOpenAlexAbstract } from '../normalizer';
import type {
  ConnectorResult,
  ConnectorSearchContext,
  DiscoveryConnector,
  RawDiscoveredItem,
} from '../types';

interface OpenAlexWork {
  id?: string;
  doi?: string | null;
  title?: string | null;
  publication_date?: string | null;
  cited_by_count?: number;
  abstract_inverted_index?: Record<string, number[]> | null;
  open_access?: { is_oa?: boolean; oa_url?: string | null } | null;
  primary_location?: {
    landing_page_url?: string | null;
    license?: string | null;
    source?: { display_name?: string | null } | null;
  } | null;
  authorships?: { author?: { display_name?: string | null } }[];
  topics?: { display_name?: string | null }[];
}

function buildPaperQuery(ctx: ConnectorSearchContext): string {
  const tokens = ctx.intent.coreTerms
    .filter((t) => !['paper', 'papers', 'research', 'study', 'studies', 'implementations', 'implementation'].includes(t.toLowerCase()))
    .slice(0, 6);
  return tokens.join(' ').trim() || ctx.intent.rawQuery.trim();
}

export const openAlexConnector: DiscoveryConnector = {
  id: 'openalex',
  label: 'OpenAlex',
  supportedKinds: ['paper'],

  async search(ctx: ConnectorSearchContext): Promise<ConnectorResult> {
    const query = buildPaperQuery(ctx);
    if (!query) return { items: [], status: 'empty', cached: false };

    const cacheKey = query.toLowerCase();
    const cached = readSourceCache<{ items: RawDiscoveredItem[]; queriesUsed: string[] }>('openalex', cacheKey);
    if (cached) {
      return {
        items: cached.items,
        status: cached.items.length > 0 ? 'ok' : 'empty',
        cached: true,
        queriesUsed: cached.queriesUsed,
        filterOrigins: { query: 'api', resourceKind: 'api' },
      };
    }

    const url = `https://api.openalex.org/works?search=${encodeURIComponent(query)}&per-page=10`;
    const queriesUsed = [`works?search=${query}`];
    const res = await fetch(url, { signal: ctx.signal });

    if (res.status === 429) {
      return {
        items: [],
        status: 'rate_limited',
        cached: false,
        message: 'OpenAlex anonymous daily credit budget or rate limit reached.',
        queriesUsed,
      };
    }
    if (!res.ok) {
      return {
        items: [],
        status: 'error',
        cached: false,
        message: `OpenAlex API returned HTTP ${res.status}.`,
        queriesUsed,
      };
    }

    const json = (await res.json()) as { results?: OpenAlexWork[] };
    const works = Array.isArray(json.results) ? json.results : [];
    const now = new Date().toISOString();

    const items: RawDiscoveredItem[] = works
      .filter((w) => Boolean(w.id && w.title))
      .map((w) => {
        const doi = normalizeDoi(w.doi);
        const abstract = reconstructOpenAlexAbstract(w.abstract_inverted_index);
        const authors = (w.authorships ?? [])
          .map((a) => a.author?.display_name?.trim())
          .filter((n): n is string => Boolean(n))
          .slice(0, 6);
        const topics = (w.topics ?? [])
          .map((t) => t.display_name?.trim())
          .filter((t): t is string => Boolean(t))
          .slice(0, 6);
        const canonicalUrl =
          (doi ? `https://doi.org/${doi}` : null) ||
          w.primary_location?.landing_page_url ||
          w.open_access?.oa_url ||
          w.id!;

        return {
          externalId: normalizeExternalId('openalex', w.id),
          source: 'openalex',
          resourceKind: 'paper',
          saveResourceType: 'paper',
          title: w.title!.trim(),
          description: abstract ? `${abstract.slice(0, 260)}${abstract.length > 260 ? '…' : ''}` : null,
          canonicalUrl,
          author: authors.length > 0 ? authors.slice(0, 3).join(', ') : null,
          topics,
          publishedAt: w.publication_date ?? null,
          updatedAt: w.publication_date ?? null,
          license: w.primary_location?.license ?? null,
          hasDocumentation: abstract ? true : null,
          nativeMetrics: {
            citations: typeof w.cited_by_count === 'number' ? w.cited_by_count : null,
            doi,
            venue: w.primary_location?.source?.display_name ?? null,
            isOpenAccess: typeof w.open_access?.is_oa === 'boolean' ? w.open_access.is_oa : null,
            authors,
          },
          lastVerifiedAt: now,
          // Store research abstracts strictly in resource_source_contents (never resource_readmes)
          sourceContent: abstract
            ? {
                contentKind: 'abstract',
                format: 'plain',
                content: abstract,
                sourceUrl: w.id ?? canonicalUrl,
              }
            : null,
          cachedReadme: null,
        };
      });

    if (items.length > 0) {
      writeSourceCache('openalex', cacheKey, { items, queriesUsed });
    }

    return {
      items,
      status: items.length > 0 ? 'ok' : 'empty',
      cached: false,
      queriesUsed,
      filterOrigins: { query: 'api', resourceKind: 'api' },
    };
  },
};
