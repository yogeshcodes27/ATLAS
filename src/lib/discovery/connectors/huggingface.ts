import { normalizeExternalId } from '@/lib/text';
import { readSourceCache, writeSourceCache } from '../cache';
import type {
  ConnectorResult,
  ConnectorSearchContext,
  DiscoveryConnector,
  RawDiscoveredItem,
} from '../types';

type HfKind = 'model' | 'dataset' | 'space';

interface HfItem {
  id?: string;
  author?: string;
  downloads?: number;
  likes?: number;
  lastModified?: string;
  createdAt?: string;
  pipeline_tag?: string;
  library_name?: string;
  tags?: string[];
  description?: string;
  cardData?: {
    license?: string | string[];
    pretty_name?: string;
    task_categories?: string[];
    pipeline_tag?: string;
  };
  sdk?: string;
}

function buildSearchTerm(ctx: ConnectorSearchContext): string {
  const { intent } = ctx;
  const preferred = [...intent.coreTerms, ...intent.technologies]
    .filter((t) => !['huggingface', 'hugging', 'face', 'model', 'models', 'dataset', 'datasets', 'space', 'spaces', 'videos', 'video', 'detecting', 'research', 'papers', 'implementations'].includes(t.toLowerCase()));
  // Prefer compact 1-2 keyword query for Hugging Face Hub search API (narrow multi-word strings often return 0)
  const unique = Array.from(new Set(preferred));
  return unique.slice(0, 2).join(' ').trim() || intent.rawQuery.trim();
}

function extractLicense(item: HfItem): string | null {
  const cardLic = item.cardData?.license;
  if (typeof cardLic === 'string' && cardLic.trim()) return cardLic.trim();
  if (Array.isArray(cardLic) && typeof cardLic[0] === 'string' && cardLic[0].trim()) return cardLic[0].trim();
  const tagLic = item.tags?.find((t) => t.startsWith('license:'));
  return tagLic ? tagLic.slice('license:'.length) : null;
}

function buildCardSummary(item: HfItem, kind: HfKind): string | null {
  const parts: string[] = [];
  if (item.cardData?.pretty_name) parts.push(item.cardData.pretty_name);
  if (item.description && item.description.trim()) parts.push(item.description.trim());
  const task = item.pipeline_tag || item.cardData?.pipeline_tag;
  if (task) parts.push(`Task: ${task}`);
  if (item.cardData?.task_categories?.length) {
    parts.push(`Categories: ${item.cardData.task_categories.slice(0, 5).join(', ')}`);
  }
  if (item.library_name) parts.push(`Library: ${item.library_name}`);
  if (kind === 'space' && item.sdk) parts.push(`SDK: ${item.sdk}`);
  return parts.length > 0 ? parts.join(' · ') : null;
}

function toCanonicalUrl(id: string, kind: HfKind): string {
  if (kind === 'dataset') return `https://huggingface.co/datasets/${id}`;
  if (kind === 'space') return `https://huggingface.co/spaces/${id}`;
  return `https://huggingface.co/${id}`;
}

export const huggingFaceConnector: DiscoveryConnector = {
  id: 'huggingface',
  label: 'Hugging Face',
  supportedKinds: ['model', 'dataset', 'space'],

  async search(ctx: ConnectorSearchContext): Promise<ConnectorResult> {
    const query = buildSearchTerm(ctx);
    if (!query) return { items: [], status: 'empty', cached: false };

    const requested = new Set<HfKind>();
    const activeKinds = ctx.filters?.resourceKinds?.length
      ? ctx.filters.resourceKinds
      : ctx.intent.targetResourceKinds ?? [];

    for (const k of activeKinds) {
      if (k === 'model' || k === 'dataset' || k === 'space') requested.add(k);
    }
    if (requested.size === 0) {
      requested.add('model');
      requested.add('dataset');
    }

    const kindsList = Array.from(requested);
    const cacheKey = `${kindsList.sort().join(',')}:${query.toLowerCase()}`;
    const cached = readSourceCache<{ items: RawDiscoveredItem[]; queriesUsed: string[] }>('huggingface', cacheKey);
    if (cached) {
      return {
        items: cached.items,
        status: cached.items.length > 0 ? 'ok' : 'empty',
        cached: true,
        queriesUsed: cached.queriesUsed,
        filterOrigins: { query: 'api', resourceKind: 'api' },
      };
    }

    const now = new Date().toISOString();
    const queriesUsed: string[] = [];
    const items: RawDiscoveredItem[] = [];
    let rateLimited = false;
    let errorMsg: string | undefined;

    await Promise.all(
      kindsList.map(async (kind) => {
        const endpointPath = kind === 'model' ? 'models' : kind === 'dataset' ? 'datasets' : 'spaces';
        const url = `https://huggingface.co/api/${endpointPath}?search=${encodeURIComponent(query)}&limit=6&full=true`;
        queriesUsed.push(`${endpointPath}?search=${query}`);
        try {
          const res = await fetch(url, { signal: ctx.signal });
          if (res.status === 429) {
            rateLimited = true;
            errorMsg = 'Hugging Face API rate limit reached.';
            return;
          }
          if (!res.ok) {
            errorMsg = `Hugging Face ${endpointPath} returned HTTP ${res.status}.`;
            return;
          }
          const rows = (await res.json()) as HfItem[];
          if (!Array.isArray(rows)) return;

          for (const row of rows) {
            if (!row.id) continue;
            const externalId = normalizeExternalId('huggingface', row.id, { hfKind: kind });
            const canonicalUrl = toCanonicalUrl(row.id, kind);
            const author = row.author ?? (row.id.includes('/') ? row.id.split('/')[0] : null);
            const summary = buildCardSummary(row, kind);
            const cleanTags = Array.isArray(row.tags)
              ? row.tags
                  .filter((t) => !t.startsWith('arxiv:') && !t.startsWith('region:') && !t.startsWith('license:'))
                  .slice(0, 8)
              : [];

            items.push({
              externalId,
              source: 'huggingface',
              resourceKind: kind,
              saveResourceType: kind,
              title: row.id,
              description: row.description?.trim() || summary,
              canonicalUrl,
              author,
              topics: cleanTags,
              publishedAt: row.createdAt ?? null,
              updatedAt: row.lastModified ?? null,
              license: extractLicense(row),
              hasDocumentation: summary ? true : null,
              nativeMetrics: {
                hfKind: kind,
                downloads: typeof row.downloads === 'number' ? row.downloads : null,
                likes: typeof row.likes === 'number' ? row.likes : null,
                pipelineTag: row.pipeline_tag ?? row.cardData?.pipeline_tag ?? null,
                libraryName: row.library_name ?? null,
              },
              lastVerifiedAt: now,
              // Non-README metadata goes strictly to resource_source_contents (never resource_readmes)
              sourceContent: summary
                ? {
                    contentKind:
                      kind === 'model' ? 'model_card' : kind === 'dataset' ? 'dataset_card' : 'space_card',
                    format: 'plain',
                    content: summary,
                    sourceUrl: canonicalUrl,
                  }
                : null,
              cachedReadme: null,
            });
          }
        } catch (err) {
          if (err instanceof Error && err.name !== 'AbortError') {
            errorMsg = 'Unable to reach Hugging Face API.';
          }
        }
      }),
    );

    if (items.length > 0) {
      writeSourceCache('huggingface', cacheKey, { items, queriesUsed });
    }

    return {
      items,
      status:
        items.length > 0
          ? 'ok'
          : rateLimited
            ? 'rate_limited'
            : errorMsg
              ? 'error'
              : 'empty',
      cached: false,
      message: items.length === 0 ? errorMsg : undefined,
      queriesUsed,
      filterOrigins: { query: 'api', resourceKind: 'api' },
    };
  },
};
