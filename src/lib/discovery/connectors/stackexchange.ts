import { normalizeExternalId, stripMarkupTags } from '@/lib/text';
import { readSourceCache, writeSourceCache } from '../cache';
import type {
  ConnectorResult,
  ConnectorSearchContext,
  DiscoveryConnector,
  RawDiscoveredItem,
} from '../types';

interface StackExchangeItem {
  question_id?: number;
  title?: string;
  link?: string;
  tags?: string[];
  score?: number;
  answer_count?: number;
  is_answered?: boolean;
  accepted_answer_id?: number;
  view_count?: number;
  creation_date?: number;
  last_activity_date?: number;
  owner?: { display_name?: string };
}

function unixToIso(sec?: number): string | null {
  if (typeof sec !== 'number' || !Number.isFinite(sec)) return null;
  return new Date(sec * 1000).toISOString();
}

export const stackExchangeConnector: DiscoveryConnector = {
  id: 'stackexchange',
  label: 'Stack Exchange',
  supportedKinds: ['discussion'],

  async search(ctx: ConnectorSearchContext): Promise<ConnectorResult> {
    const query = ctx.intent.coreTerms.slice(0, 5).join(' ').trim() || ctx.intent.rawQuery.trim();
    if (!query) return { items: [], status: 'empty', cached: false };

    const cacheKey = `so:${query.toLowerCase()}`;
    const cached = readSourceCache<{ items: RawDiscoveredItem[]; queriesUsed: string[] }>('stackexchange', cacheKey);
    if (cached) {
      return {
        items: cached.items,
        status: cached.items.length > 0 ? 'ok' : 'empty',
        cached: true,
        queriesUsed: cached.queriesUsed,
        filterOrigins: { query: 'api', resourceKind: 'api' },
      };
    }

    const url = `https://api.stackexchange.com/2.3/search/advanced?order=desc&sort=relevance&site=stackoverflow&pagesize=8&q=${encodeURIComponent(query)}`;
    const queriesUsed = [`stackoverflow?q=${query}`];

    let res: Response;
    try {
      res = await fetch(url, { signal: ctx.signal });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') throw err;
      // Stack Exchange error/throttle responses may omit CORS headers, appearing as network errors in browser
      return {
        items: [],
        status: 'error',
        cached: false,
        message: 'Stack Exchange request was blocked, throttled, or unreachable (anonymous quota: 300/day/IP).',
        queriesUsed,
      };
    }

    if (res.status === 400 || res.status === 429 || res.status === 502) {
      return {
        items: [],
        status: res.status === 429 ? 'rate_limited' : 'error',
        cached: false,
        message: `Stack Exchange API returned HTTP ${res.status}.`,
        queriesUsed,
      };
    }
    if (!res.ok) {
      return {
        items: [],
        status: 'error',
        cached: false,
        message: `Stack Exchange API returned HTTP ${res.status}.`,
        queriesUsed,
      };
    }

    const json = (await res.json()) as {
      items?: StackExchangeItem[];
      backoff?: number;
      error_message?: string;
    };
    if (json.error_message) {
      return {
        items: [],
        status: 'error',
        cached: false,
        message: `Stack Exchange: ${json.error_message}`,
        queriesUsed,
      };
    }

    const rows = Array.isArray(json.items) ? json.items : [];
    const now = new Date().toISOString();

    const items: RawDiscoveredItem[] = rows
      .filter((q) => Boolean(q.question_id && q.title && q.link))
      .map((q) => {
        const cleanTitle = stripMarkupTags(q.title);
        const ownerName = q.owner?.display_name ? stripMarkupTags(q.owner.display_name) : null;
        return {
          externalId: normalizeExternalId('stackexchange', q.question_id!, { site: 'stackoverflow' }),
          source: 'stackexchange',
          resourceKind: 'discussion',
          saveResourceType: 'discussion',
          title: cleanTitle,
          description: `Stack Overflow discussion${q.accepted_answer_id ? ' with accepted answer' : ''}.`,
          canonicalUrl: q.link!,
          author: ownerName,
          topics: Array.isArray(q.tags) ? q.tags.slice(0, 6) : [],
          publishedAt: unixToIso(q.creation_date),
          updatedAt: unixToIso(q.last_activity_date ?? q.creation_date),
          license: 'CC BY-SA 4.0',
          hasDocumentation: null,
          nativeMetrics: {
            site: 'stackoverflow',
            score: typeof q.score === 'number' ? q.score : null,
            answerCount: typeof q.answer_count === 'number' ? q.answer_count : null,
            isAnswered: typeof q.is_answered === 'boolean' ? q.is_answered : null,
            acceptedAnswerId: typeof q.accepted_answer_id === 'number' ? q.accepted_answer_id : null,
            viewCount: typeof q.view_count === 'number' ? q.view_count : null,
          },
          lastVerifiedAt: now,
          sourceContent: null,
          cachedReadme: null,
        };
      });

    if (items.length > 0) {
      writeSourceCache('stackexchange', cacheKey, { items, queriesUsed });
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
