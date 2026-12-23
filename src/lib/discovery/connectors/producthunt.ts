import { supabase } from '@/lib/supabase';
import { normalizeExternalId } from '@/lib/text';
import { readSourceCache, writeSourceCache } from '../cache';
import type {
  ConnectorResult,
  ConnectorSearchContext,
  DiscoveryConnector,
  RawDiscoveredItem,
} from '../types';

interface EdgeProductPost {
  id: string;
  name: string;
  tagline?: string | null;
  description?: string | null;
  url: string;
  website?: string | null;
  votesCount?: number | null;
  commentsCount?: number | null;
  createdAt?: string | null;
  topics?: string[];
}

interface EdgeResponse {
  status?: 'ok' | 'unconfigured' | 'error' | 'rate_limited';
  message?: string;
  items?: EdgeProductPost[];
}

/**
 * Product Hunt GraphQL v2 requires an OAuth Bearer token and blocks browser CORS.
 * Calls the optional Supabase Edge Function `producthunt-search` which reads
 * PRODUCT_HUNT_TOKEN from server secrets (never exposed in VITE_* env vars).
 * Returns an honest `unconfigured` status when unavailable — zero mock data.
 */
export const productHuntConnector: DiscoveryConnector = {
  id: 'producthunt',
  label: 'Product Hunt',
  supportedKinds: ['tool'],

  async search(ctx: ConnectorSearchContext): Promise<ConnectorResult> {
    const query = ctx.intent.coreTerms.slice(0, 4).join(' ').trim() || ctx.intent.rawQuery.trim();
    if (!query) return { items: [], status: 'empty', cached: false };

    const cacheKey = query.toLowerCase();
    const cached = readSourceCache<RawDiscoveredItem[]>('producthunt', cacheKey);
    if (cached) {
      return {
        items: cached,
        status: cached.length > 0 ? 'ok' : 'empty',
        cached: true,
        filterOrigins: { query: 'api', resourceKind: 'api' },
      };
    }

    try {
      const { data, error } = await supabase.functions.invoke<EdgeResponse>('producthunt-search', {
        body: { query, limit: 8 },
      });

      if (error) {
        return {
          items: [],
          status: 'unconfigured',
          cached: false,
          message:
            'Product Hunt requires deploying the producthunt-search Supabase Edge Function with a PRODUCT_HUNT_TOKEN secret.',
        };
      }

      if (!data || data.status === 'unconfigured') {
        return {
          items: [],
          status: 'unconfigured',
          cached: false,
          message:
            data?.message ??
            'Product Hunt is not configured (set PRODUCT_HUNT_TOKEN in Supabase Edge Function secrets).',
        };
      }

      if (data.status === 'rate_limited' || data.status === 'error') {
        return {
          items: [],
          status: data.status,
          cached: false,
          message: data.message ?? 'Product Hunt request failed.',
        };
      }

      const now = new Date().toISOString();
      const items: RawDiscoveredItem[] = (data.items ?? [])
        .filter((p) => Boolean(p.id && p.name && p.url))
        .map((p) => ({
          // Preserve exact opaque GraphQL node ID casing
          externalId: normalizeExternalId('producthunt', p.id),
          source: 'producthunt',
          resourceKind: 'tool',
          saveResourceType: 'tool',
          title: p.name.trim(),
          description: p.description?.trim() || p.tagline?.trim() || null,
          canonicalUrl: p.url,
          author: null,
          topics: Array.isArray(p.topics) ? p.topics.slice(0, 6) : [],
          publishedAt: p.createdAt ?? null,
          updatedAt: p.createdAt ?? null,
          license: null,
          hasDocumentation: p.website ? true : null,
          nativeMetrics: {
            votesCount: typeof p.votesCount === 'number' ? p.votesCount : null,
            commentsCount: typeof p.commentsCount === 'number' ? p.commentsCount : null,
            tagline: p.tagline ?? null,
          },
          lastVerifiedAt: now,
          sourceContent: p.description?.trim()
            ? {
                contentKind: 'product_summary',
                format: 'plain',
                content: p.description.trim(),
                sourceUrl: p.url,
              }
            : null,
          cachedReadme: null,
        }));

      if (items.length > 0) {
        writeSourceCache('producthunt', cacheKey, items);
      }

      return {
        items,
        status: items.length > 0 ? 'ok' : 'empty',
        cached: false,
        queriesUsed: [`producthunt:${query}`],
        filterOrigins: { query: 'api', resourceKind: 'api' },
      };
    } catch {
      return {
        items: [],
        status: 'unconfigured',
        cached: false,
        message: 'Product Hunt Edge Function is not deployed yet.',
      };
    }
  },
};
