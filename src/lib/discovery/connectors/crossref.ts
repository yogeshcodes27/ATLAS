import { normalizeDoi, normalizeExternalId, stripMarkupTags } from '@/lib/text';
import { readSourceCache, writeSourceCache } from '../cache';
import type {
  ConnectorResult,
  ConnectorSearchContext,
  DiscoveryConnector,
  RawDiscoveredItem,
} from '../types';

interface CrossrefItem {
  DOI?: string;
  title?: string[];
  abstract?: string;
  URL?: string;
  'container-title'?: string[];
  'is-referenced-by-count'?: number;
  author?: { given?: string; family?: string; name?: string }[];
  subject?: string[];
  license?: { URL?: string }[];
  published?: { 'date-parts'?: number[][] };
  'published-print'?: { 'date-parts'?: number[][] };
  'published-online'?: { 'date-parts'?: number[][] };
}

function datePartsToIso(parts?: number[][]): string | null {
  const row = parts?.[0];
  if (!row || typeof row[0] !== 'number') return null;
  const year = String(row[0]).padStart(4, '0');
  const month = String(row[1] ?? 1).padStart(2, '0');
  const day = String(row[2] ?? 1).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function buildCrossrefQuery(ctx: ConnectorSearchContext): string {
  const tokens = ctx.intent.coreTerms
    .filter((t) => !['paper', 'papers', 'research', 'study', 'studies', 'implementations', 'implementation'].includes(t.toLowerCase()))
    .slice(0, 6);
  return tokens.join(' ').trim() || ctx.intent.rawQuery.trim();
}

export const crossrefConnector: DiscoveryConnector = {
  id: 'crossref',
  label: 'Crossref',
  supportedKinds: ['paper'],

  async search(ctx: ConnectorSearchContext): Promise<ConnectorResult> {
    const query = buildCrossrefQuery(ctx);
    if (!query) return { items: [], status: 'empty', cached: false };

    const cacheKey = query.toLowerCase();
    const cached = readSourceCache<{ items: RawDiscoveredItem[]; queriesUsed: string[] }>('crossref', cacheKey);
    if (cached) {
      return {
        items: cached.items,
        status: cached.items.length > 0 ? 'ok' : 'empty',
        cached: true,
        queriesUsed: cached.queriesUsed,
        filterOrigins: { query: 'api', resourceKind: 'api' },
      };
    }

    const url = `https://api.crossref.org/works?query=${encodeURIComponent(query)}&rows=8`;
    const queriesUsed = [`works?query=${query}`];
    const res = await fetch(url, { signal: ctx.signal });

    if (res.status === 429) {
      return {
        items: [],
        status: 'rate_limited',
        cached: false,
        message: 'Crossref public API rate limit reached (1 req/s). Retry shortly.',
        queriesUsed,
      };
    }
    if (!res.ok) {
      return {
        items: [],
        status: 'error',
        cached: false,
        message: `Crossref API returned HTTP ${res.status}.`,
        queriesUsed,
      };
    }

    const json = (await res.json()) as { message?: { items?: CrossrefItem[] } };
    const rows = Array.isArray(json.message?.items) ? json.message!.items! : [];
    const now = new Date().toISOString();

    const items: RawDiscoveredItem[] = rows
      .filter((r) => Boolean(r.title?.[0] && (r.DOI || r.URL)))
      .map((r) => {
        const doi = normalizeDoi(r.DOI);
        const abstract = r.abstract ? stripMarkupTags(r.abstract) : null;
        const authors = (r.author ?? [])
          .map((a) => (a.name ? a.name.trim() : [a.given, a.family].filter(Boolean).join(' ').trim()))
          .filter(Boolean)
          .slice(0, 6);
        const publishedAt =
          datePartsToIso(r.published?.['date-parts']) ??
          datePartsToIso(r['published-online']?.['date-parts']) ??
          datePartsToIso(r['published-print']?.['date-parts']);
        const canonicalUrl = doi ? `https://doi.org/${doi}` : r.URL!;

        return {
          externalId: normalizeExternalId('crossref', doi),
          source: 'crossref',
          resourceKind: 'paper',
          saveResourceType: 'paper',
          title: stripMarkupTags(r.title![0]),
          description: abstract ? `${abstract.slice(0, 260)}${abstract.length > 260 ? '…' : ''}` : null,
          canonicalUrl,
          author: authors.length > 0 ? authors.slice(0, 3).join(', ') : null,
          topics: Array.isArray(r.subject) ? r.subject.slice(0, 6) : [],
          publishedAt,
          updatedAt: publishedAt,
          license: r.license?.[0]?.URL ?? null,
          hasDocumentation: abstract ? true : null,
          nativeMetrics: {
            citations: typeof r['is-referenced-by-count'] === 'number' ? r['is-referenced-by-count'] : null,
            doi,
            venue: r['container-title']?.[0] ?? null,
            isOpenAccess: null,
            authors,
          },
          lastVerifiedAt: now,
          sourceContent: abstract
            ? {
                contentKind: 'abstract',
                format: 'plain',
                content: abstract,
                sourceUrl: canonicalUrl,
              }
            : null,
          cachedReadme: null,
        };
      });

    if (items.length > 0) {
      writeSourceCache('crossref', cacheKey, { items, queriesUsed });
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
