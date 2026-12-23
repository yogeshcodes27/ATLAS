import type { SearchIntent } from '@/lib/intent';
import { deduplicateDiscovered } from './normalizer';
import { scoreDiscoveredEntries, sortDiscoveredResults } from './ranking';
import type {
  DiscoveredResource,
  DiscoveryConnector,
  DiscoveryFilters,
  DiscoveryResponse,
  DiscoverySortMode,
  RawDiscoveredItem,
  SourceConnectorStatus,
} from './types';

const DEFAULT_PER_SOURCE_TIMEOUT_MS = 12_000;

function withTimeout(parentSignal: AbortSignal | undefined, timeoutMs: number): {
  signal: AbortSignal;
  cleanup: () => void;
  didTimeout: () => boolean;
} {
  const controller = new AbortController();
  let timedOut = false;
  const timer = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onAbort = () => controller.abort();
  if (parentSignal) {
    if (parentSignal.aborted) {
      controller.abort();
    } else {
      parentSignal.addEventListener('abort', onAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    cleanup: () => {
      globalThis.clearTimeout(timer);
      if (parentSignal) {
        parentSignal.removeEventListener('abort', onAbort);
      }
    },
  };
}

function defaultFilterOrigins(): SourceConnectorStatus['filterOrigins'] {
  return {
    query: 'api',
    resourceKind: 'local',
    language: 'local',
    updatedWithin: 'local',
    tech: 'local',
    minRelevance: 'local',
    savedState: 'local',
  };
}

export function selectConnectorsForIntent(
  allConnectors: DiscoveryConnector[],
  intent: SearchIntent,
  filters?: DiscoveryFilters,
): DiscoveryConnector[] {
  let pool = allConnectors;

  if (filters?.sources && filters.sources.length > 0) {
    const allowed = new Set(filters.sources);
    pool = pool.filter((c) => allowed.has(c.id));
    if (filters?.resourceKinds && filters.resourceKinds.length > 0) {
      const wantedKinds = new Set(filters.resourceKinds);
      pool = pool.filter((c) => c.supportedKinds.some((k) => wantedKinds.has(k)));
    }
  } else if (filters?.resourceKinds && filters.resourceKinds.length > 0) {
    const wantedKinds = new Set(filters.resourceKinds);
    pool = pool.filter((c) => c.supportedKinds.some((k) => wantedKinds.has(k)));
  } else if (intent.targetPlatforms && intent.targetPlatforms.length > 0) {
    const preferred = new Set(intent.targetPlatforms);
    pool = pool.filter((c) => preferred.has(c.id));
  }

  return pool;
}

export function applyLocalFilters(
  items: DiscoveredResource[],
  filters?: DiscoveryFilters,
): DiscoveredResource[] {
  if (!filters) return items;
  const techNeedle = filters.tech?.trim().toLowerCase() ?? '';
  const langNeedle = filters.language && filters.language !== 'all' ? filters.language.toLowerCase() : null;

  return items.filter((item) => {
    if (filters.resourceKinds && filters.resourceKinds.length > 0 && !filters.resourceKinds.includes(item.resourceKind)) {
      return false;
    }
    if (filters.sources && filters.sources.length > 0) {
      const matchesSource =
        filters.sources.includes(item.source) ||
        Boolean(item.alsoOn?.some((s) => filters.sources!.includes(s)));
      if (!matchesSource) return false;
    }
    if (filters.minRelevance === 'strong' && item.relevanceTier !== 'strong') {
      return false;
    }
    if (filters.minRelevance === 'partial' && item.relevanceTier === 'weak') {
      return false;
    }
    if (langNeedle && item.nativeMetrics.language?.toLowerCase() !== langNeedle) {
      return false;
    }
    if (techNeedle) {
      const hay = `${item.title} ${item.description ?? ''} ${item.nativeMetrics.language ?? ''} ${item.topics.join(' ')} ${item.cachedReadme?.content ?? ''} ${item.sourceContent?.content ?? ''}`.toLowerCase();
      if (!hay.includes(techNeedle)) return false;
    }
    if (typeof filters.updatedWithinDays === 'number' && filters.updatedWithinDays > 0) {
      const refDate = item.updatedAt ?? item.publishedAt;
      if (!refDate) return false;
      const ageDays = (Date.now() - Date.parse(refDate)) / (1000 * 60 * 60 * 24);
      if (!Number.isFinite(ageDays) || ageDays > filters.updatedWithinDays) return false;
    }
    return true;
  });
}

/**
 * Multi-source discovery orchestrator.
 * - Executes connectors concurrently with isolated timeouts & AbortSignal.
 * - One failing/rate-limited/unconfigured connector NEVER blocks healthy sources.
 * - Deduplicates papers by DOI and other items by canonical URL / externalId.
 * - Scores relevance & source-specific quality separately (never zeroing missing metrics).
 */
export async function runMultiSourceDiscovery(
  intent: SearchIntent,
  connectors: DiscoveryConnector[],
  options?: {
    filters?: DiscoveryFilters;
    sort?: DiscoverySortMode;
    signal?: AbortSignal;
    perSourceTimeoutMs?: number;
  },
): Promise<DiscoveryResponse> {
  const activeConnectors = selectConnectorsForIntent(connectors, intent, options?.filters);
  const timeoutMs = options?.perSourceTimeoutMs ?? DEFAULT_PER_SOURCE_TIMEOUT_MS;

  const settled = await Promise.allSettled(
    activeConnectors.map(async (connector) => {
      const start = Date.now();
      const { signal, cleanup, didTimeout } = withTimeout(options?.signal, timeoutMs);
      try {
        const res = await connector.search({ intent, filters: options?.filters, signal });
        const latencyMs = Date.now() - start;
        const status: SourceConnectorStatus = {
          source: connector.id,
          label: connector.label,
          status:
            res.status === 'ok' && res.items.length === 0 ? 'empty' : res.status,
          count: res.items.length,
          cached: res.cached,
          latencyMs,
          message: res.message,
          queriesUsed: res.queriesUsed,
          filterOrigins: { ...defaultFilterOrigins(), ...(res.filterOrigins ?? {}) },
        };
        return { items: res.items, status };
      } catch (err) {
        const latencyMs = Date.now() - start;
        const aborted = err instanceof Error && err.name === 'AbortError';
        const status: SourceConnectorStatus = {
          source: connector.id,
          label: connector.label,
          status: 'error',
          count: 0,
          cached: false,
          latencyMs,
          message: didTimeout()
            ? `${connector.label} timed out after ${Math.round(timeoutMs / 1000)}s.`
            : aborted
              ? 'Request cancelled.'
              : err instanceof Error
                ? err.message
                : `${connector.label} encountered an unexpected error.`,
          filterOrigins: defaultFilterOrigins(),
        };
        return { items: [] as RawDiscoveredItem[], status };
      } finally {
        cleanup();
      }
    }),
  );

  const rawItems: RawDiscoveredItem[] = [];
  const statuses: SourceConnectorStatus[] = [];

  for (let i = 0; i < settled.length; i += 1) {
    const outcome = settled[i];
    if (outcome.status === 'fulfilled') {
      rawItems.push(...outcome.value.items);
      statuses.push(outcome.value.status);
    } else {
      const connector = activeConnectors[i];
      statuses.push({
        source: connector.id,
        label: connector.label,
        status: 'error',
        count: 0,
        cached: false,
        latencyMs: 0,
        message: outcome.reason instanceof Error ? outcome.reason.message : `${connector.label} failed.`,
        filterOrigins: defaultFilterOrigins(),
      });
    }
  }

  const deduped = deduplicateDiscovered(rawItems);
  const scored = scoreDiscoveredEntries(deduped, intent);
  const filtered = applyLocalFilters(scored, options?.filters);
  const sorted = sortDiscoveredResults(filtered, options?.sort ?? 'best_match');

  return {
    intent,
    results: sorted,
    statuses,
    totalBeforeFilter: scored.length,
    cacheHitAny: statuses.some((s) => s.cached),
    executedAt: new Date().toISOString(),
  };
}
