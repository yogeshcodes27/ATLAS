import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { motion } from 'framer-motion';
import { AlertTriangle, Loader2, Search, Sparkles, Zap } from 'lucide-react';
import { useResources } from '@/hooks/useDevAtlasData';
import { useCaptureResource } from '@/hooks/useCaptureResource';
import { ALL_DISCOVERY_CONNECTORS } from '@/lib/discovery/connectors';
import { runMultiSourceDiscovery } from '@/lib/discovery/orchestrator';
import type {
  DiscoveredResource,
  DiscoveryResourceKind,
  DiscoverySortMode,
  DiscoverySourceId,
  SourceConnectorStatus,
} from '@/lib/discovery/types';
import { extractSearchIntent, type SearchIntent } from '@/lib/intent';
import { getSourcePlatformLabel } from '@/lib/constants';
import { navOrigin } from '@/lib/navigation';
import { normalizeDoi } from '@/lib/text';
import { normalizeUrl } from '@/lib/url';
import { useToast } from '@/context/ToastContext';
import { CardSkeleton, InlinePlaygroundLoader } from '@/components/common/BrandedLoader';
import { EmptyState } from '@/components/common/EmptyState';
import { DiscoveredCard, KIND_LABELS } from '@/components/discovery/DiscoveredCard';
import type { SourceMetadata } from '@/types/database';

const EXAMPLE_QUERIES = [
  'Find research papers, datasets and implementations for detecting deepfake videos',
  'Find open-source alternatives to Firebase that support authentication and realtime databases',
  'Find MCP servers for PostgreSQL',
  'React libraries for interactive node-based editors',
  'AI agents that can browse websites',
  'Local-first note-taking applications',
];

const KIND_TABS: { value: 'all' | DiscoveryResourceKind; label: string }[] = [
  { value: 'all', label: 'All types' },
  { value: 'repo', label: 'Repositories' },
  { value: 'model', label: 'AI Models' },
  { value: 'dataset', label: 'Datasets' },
  { value: 'space', label: 'Spaces' },
  { value: 'paper', label: 'Papers' },
  { value: 'tool', label: 'Tools' },
  { value: 'discussion', label: 'Discussions' },
];

const STATUS_STYLE: Record<SourceConnectorStatus['status'], string> = {
  ok: 'bg-primary-container text-on-primary-container border-primary/25',
  empty: 'bg-surface-muted text-on-surface-muted border-outline',
  rate_limited: 'bg-mustard-container text-on-mustard-container border-mustard/35',
  error: 'bg-tomato-container text-on-tomato-container border-tomato/35',
  unconfigured: 'bg-surface-muted text-on-surface-muted border-dashed border-outline',
};

export function DiscoverPage() {
  const { showToast } = useToast();
  const { data: resources = [] } = useResources();
  const { capture } = useCaptureResource();

  const [inputQuery, setInputQuery] = useState(EXAMPLE_QUERIES[0]);
  const [activeQuery, setActiveQuery] = useState(EXAMPLE_QUERIES[0]);
  const [intent, setIntent] = useState<SearchIntent>(() => extractSearchIntent(EXAMPLE_QUERIES[0]));
  const [results, setResults] = useState<DiscoveredResource[]>([]);
  const [statuses, setStatuses] = useState<SourceConnectorStatus[]>([]);
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);

  // Filters (preserving original query!)
  const [kindFilter, setKindFilter] = useState<'all' | DiscoveryResourceKind>('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | DiscoverySourceId>('all');
  const [sortMode, setSortMode] = useState<DiscoverySortMode>('best_match');
  const [minRelevance, setMinRelevance] = useState<'strong' | 'partial' | 'all'>('partial');
  const [languageFilter, setLanguageFilter] = useState<string>('all');
  const [techFilter, setTechFilter] = useState<string>('');
  const [recencyFilter, setRecencyFilter] = useState<'any' | '30' | '90' | '365'>('any');
  const [savedFilter, setSavedFilter] = useState<'all' | 'unsaved' | 'saved'>('all');
  const [openAccessOnly, setOpenAccessOnly] = useState(false);
  const [acceptedAnswerOnly, setAcceptedAnswerOnly] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  const savedLookup = useMemo(() => {
    const byUrl = new Map<string, string>();
    const byIdentity = new Map<string, string>();
    const byDoi = new Map<string, string>();
    for (const r of resources) {
      byUrl.set(r.normalized_url, r.id);
      if (r.external_id) byIdentity.set(`${r.source_platform}:${r.external_id}`, r.id);
      const doi = normalizeDoi(r.source_metadata?.doi);
      if (doi) byDoi.set(doi, r.id);
    }
    return { byUrl, byIdentity, byDoi };
  }, [resources]);

  const getSavedId = (item: DiscoveredResource): string | undefined => {
    if (item.externalId) {
      const idHit = savedLookup.byIdentity.get(`${item.source}:${item.externalId}`);
      if (idHit) return idHit;
    }
    const urlHit = savedLookup.byUrl.get(normalizeUrl(item.canonicalUrl));
    if (urlHit) return urlHit;
    const doi = normalizeDoi(item.nativeMetrics.doi);
    return doi ? savedLookup.byDoi.get(doi) : undefined;
  };

  useEffect(() => {
    const trimmed = activeQuery.trim();
    if (!trimmed) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const parsedIntent = extractSearchIntent(trimmed);
    setIntent(parsedIntent);
    setLoading(true);

    (async () => {
      const response = await runMultiSourceDiscovery(parsedIntent, ALL_DISCOVERY_CONNECTORS, {
        filters: {
          resourceKinds: kindFilter === 'all' ? undefined : [kindFilter],
          sources: sourceFilter === 'all' ? undefined : [sourceFilter],
        },
        sort: sortMode,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setResults(response.results);
      setStatuses(response.statuses);
      setLoading(false);
    })();

    return () => {
      controller.abort();
    };
  }, [activeQuery, kindFilter, sourceFilter, sortMode]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = inputQuery.trim();
    if (!trimmed) return;
    setActiveQuery(trimmed);
  };

  const handlePickExample = (example: string) => {
    setKindFilter('all');
    setSourceFilter('all');
    setOpenAccessOnly(false);
    setAcceptedAnswerOnly(false);
    setInputQuery(example);
    setActiveQuery(example);
  };

  const availableLanguages = useMemo(() => {
    const set = new Set<string>();
    for (const item of results) {
      if (item.nativeMetrics.language) set.add(item.nativeMetrics.language);
    }
    return Array.from(set).sort();
  }, [results]);

  const filteredResults = useMemo(() => {
    const techNeedle = techFilter.trim().toLowerCase();
    return results.filter((item) => {
      if (minRelevance === 'strong' && item.relevanceTier !== 'strong') return false;
      if (minRelevance === 'partial' && item.relevanceTier === 'weak') return false;
      if (languageFilter !== 'all' && item.nativeMetrics.language !== languageFilter) return false;
      if (techNeedle) {
        const hay = `${item.title} ${item.description ?? ''} ${item.nativeMetrics.language ?? ''} ${item.topics.join(' ')} ${item.cachedReadme?.content ?? ''} ${item.sourceContent?.content ?? ''}`.toLowerCase();
        if (!hay.includes(techNeedle)) return false;
      }
      if (recencyFilter !== 'any') {
        const refDate = item.updatedAt ?? item.publishedAt;
        if (!refDate) return false;
        const ageDays = (Date.now() - Date.parse(refDate)) / (1000 * 60 * 60 * 24);
        if (!Number.isFinite(ageDays) || ageDays > Number(recencyFilter)) return false;
      }
      const isSaved = Boolean(getSavedId(item));
      if (savedFilter === 'unsaved' && isSaved) return false;
      if (savedFilter === 'saved' && !isSaved) return false;
      if (openAccessOnly && item.nativeMetrics.isOpenAccess !== true) return false;
      if (acceptedAnswerOnly && typeof item.nativeMetrics.acceptedAnswerId !== 'number') return false;
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [results, minRelevance, languageFilter, techFilter, recencyFilter, savedFilter, openAccessOnly, acceptedAnswerOnly, savedLookup]);

  const groupedByKind = useMemo(() => {
    if (sortMode !== 'best_match' || kindFilter !== 'all') return null;
    const order: DiscoveryResourceKind[] = ['paper', 'dataset', 'model', 'space', 'repo', 'tool', 'discussion', 'docs'];
    const map = new Map<DiscoveryResourceKind, DiscoveredResource[]>();
    for (const item of filteredResults) {
      const list = map.get(item.resourceKind) ?? [];
      list.push(item);
      map.set(item.resourceKind, list);
    }
    if (map.size <= 1) return null;
    return order
      .filter((k) => (map.get(k)?.length ?? 0) > 0)
      .map((kind) => ({ kind, items: map.get(kind)! }));
  }, [filteredResults, sortMode, kindFilter]);

  const handleSave = async (item: DiscoveredResource) => {
    setSavingId(item.id);
    const m = item.nativeMetrics;
    const metadata: SourceMetadata = {
      repo_id: m.repoId ?? undefined,
      owner: m.owner ?? undefined,
      full_name: m.fullName ?? undefined,
      stars: typeof m.stars === 'number' ? m.stars : undefined,
      forks: typeof m.forks === 'number' ? m.forks : undefined,
      open_issues: typeof m.openIssues === 'number' ? m.openIssues : undefined,
      archived: typeof m.archived === 'boolean' ? m.archived : undefined,
      language: m.language ?? null,
      default_branch: m.defaultBranch ?? undefined,
      license: item.license,
      pushed_at: item.source === 'github' ? item.updatedAt : null,
      topics: item.topics.slice(0, 8),
      hf_kind: m.hfKind,
      downloads: m.downloads ?? null,
      likes: m.likes ?? null,
      pipeline_tag: m.pipelineTag ?? null,
      library_name: m.libraryName ?? null,
      citations: m.citations ?? null,
      doi: m.doi ?? null,
      venue: m.venue ?? null,
      is_open_access: m.isOpenAccess ?? null,
      authors: m.authors,
      published_at: item.publishedAt,
      site: m.site ?? null,
      score: m.score ?? null,
      answer_count: m.answerCount ?? null,
      is_answered: m.isAnswered ?? null,
      accepted_answer_id: m.acceptedAnswerId ?? null,
      view_count: m.viewCount ?? null,
      votes_count: m.votesCount ?? null,
      comments_count: m.commentsCount ?? null,
      tagline: m.tagline ?? null,
      also_on: item.alsoOn,
      metric_availability: item.metricAvailability,
      last_verified_at: item.lastVerifiedAt,
      fetched_at: item.lastVerifiedAt,
    };

    const outcome = await capture({
      url: item.canonicalUrl,
      title: item.title,
      description: item.description,
      resource_type: item.saveResourceType,
      status: 'inbox',
      tags: item.topics.slice(0, 4),
      source_platform: item.source,
      external_id: item.externalId,
      source_verified_at: item.lastVerifiedAt,
      source_metadata: metadata,
      autoFetchMetadata: false,
      // GitHub READMEs stay strictly in resource_readmes
      cachedReadme: item.source === 'github' ? item.cachedReadme ?? null : null,
      // Non-README prose (abstract, model/dataset/Space card, summary) goes to resource_source_contents
      sourceContent: item.sourceContent
        ? {
            content_kind: item.sourceContent.contentKind,
            format: item.sourceContent.format,
            content: item.sourceContent.content,
            source_url: item.sourceContent.sourceUrl,
            fetched_at: item.lastVerifiedAt,
          }
        : null,
    });

    setSavingId(null);
    if (!outcome.ok) {
      showToast(outcome.error ?? 'Could not save resource.', outcome.duplicate ? 'info' : 'error');
      return;
    }
    showToast(`Saved "${item.title}" from ${getSourcePlatformLabel(item.source)} to Library (Inbox).`);
  };

  const strongCount = results.filter((e) => e.relevanceTier === 'strong').length;
  const partialCount = results.filter((e) => e.relevanceTier === 'partial').length;
  const weakCount = results.filter((e) => e.relevanceTier === 'weak').length;
  const origin = navOrigin('/discover', 'Discover');
  const cacheHitAny = statuses.some((s) => s.cached);

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <section className="flex flex-col gap-1 border-b border-outline pb-5">
        <span className="font-mono text-mono-xs uppercase text-tomato tracking-wider">
          DISCOVER // MULTI-SOURCE ENGINE
        </span>
        <h1 className="font-display text-headline-serif sm:text-display-editorial text-on-background">
          Describe what you need to build.
        </h1>
        <p className="font-body text-body-md text-on-surface-muted max-w-3xl">
          Search across GitHub, Hugging Face, OpenAlex, Crossref, Stack Exchange, and Product Hunt.
          Relevance and source-specific quality are scored separately — missing metrics are never faked or zeroed.
        </p>
      </section>

      {/* Search Box */}
      <section className="bg-surface border border-outline rounded-md p-4 sm:p-5 ink-shadow flex flex-col gap-3">
        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search
              className="w-4 h-4 text-on-surface-muted absolute left-3.5 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <label htmlFor="discover-nl-search" className="sr-only">
              Describe the resource you want to discover
            </label>
            <input
              id="discover-nl-search"
              type="search"
              value={inputQuery}
              onChange={(e) => setInputQuery(e.target.value)}
              placeholder="e.g., Find research papers, datasets and implementations for detecting deepfake videos"
              className="w-full pl-10 pr-3 py-2.5 rounded-xs border border-outline bg-background/70 font-body text-body-md focus:border-primary focus:ring-primary"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="btn-tactile btn-cta-glow inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-full bg-primary text-on-primary ink-shadow-sm font-label text-label-lg shrink-0 disabled:opacity-60"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles className="w-4 h-4" aria-hidden="true" />
            )}
            <span>{loading ? 'Searching sources...' : 'Discover'}</span>
          </button>
        </form>

        <div className="flex flex-wrap gap-1.5">
          {EXAMPLE_QUERIES.map((example) => (
            <button
              key={example}
              type="button"
              onClick={() => handlePickExample(example)}
              className={`btn-tactile px-3 py-1 rounded-full border font-mono text-[11px] text-left ${
                activeQuery === example
                  ? 'bg-ink-black text-surface border-transparent shadow-sm'
                  : 'bg-surface-muted/70 border-outline text-on-surface hover:bg-mustard-container'
              }`}
            >
              {example}
            </button>
          ))}
        </div>
      </section>

      {/* Interpreted Intent & Per-Source Status Bar */}
      <section className="bg-mustard-container/50 border border-mustard/35 rounded-md p-3.5 flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-mono-xs text-on-mustard-container">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="uppercase font-semibold">Intent:</span>
            <span>{intent.purpose}</span>
            {intent.language && (
              <span className="px-2 py-0.5 bg-surface border border-outline rounded-full">
                Lang: {intent.language}
              </span>
            )}
            {intent.exclusions.map((ex) => (
              <span
                key={ex}
                className="px-2 py-0.5 bg-tomato-container text-on-tomato-container rounded-full"
              >
                −{ex}
              </span>
            ))}
          </div>
          {cacheHitAny && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-primary-container text-on-primary-container rounded-full">
              <Zap className="w-3 h-3" aria-hidden="true" />
              Cached
            </span>
          )}
        </div>

        {statuses.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {statuses.map((s) => {
              const selected = sourceFilter === s.source;
              return (
                <button
                  key={s.source}
                  type="button"
                  onClick={() => setSourceFilter(selected ? 'all' : s.source)}
                  title={s.message || `Filter to ${s.label} (${s.count} results in ${s.latencyMs}ms)`}
                  className={`btn-tactile inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border font-mono text-[10.5px] ${
                    selected ? 'ring-2 ring-primary' : ''
                  } ${STATUS_STYLE[s.status]}`}
                >
                  <span className="font-semibold">{s.label}:</span>
                  <span>
                    {s.status === 'ok'
                      ? `${s.count}${s.cached ? ' cached' : ''}`
                      : s.status === 'unconfigured'
                        ? 'not configured'
                        : s.status === 'rate_limited'
                          ? 'rate limited'
                          : s.status === 'empty'
                            ? '0'
                            : 'failed'}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {statuses.some((s) => s.status === 'error' || s.status === 'rate_limited') && (
          <div className="flex items-start gap-1.5 font-mono text-[11px] text-on-mustard-container">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              {statuses
                .filter((s) => s.status === 'error' || s.status === 'rate_limited')
                .map((s) => `${s.label}: ${s.message ?? s.status}`)
                .join(' · ')}
            </span>
          </div>
        )}
      </section>

      {/* Resource Type Tabs */}
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Resource types">
        {KIND_TABS.map((tab) => {
          const active = kindFilter === tab.value;
          return (
            <button
              key={tab.value}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setKindFilter(tab.value)}
              className={`relative btn-tactile px-3.5 py-1.5 rounded-full border font-mono text-[11.5px] ${
                active
                  ? 'text-on-primary border-transparent'
                  : 'bg-surface border-outline text-on-surface hover:bg-surface-muted'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="discover-kind-pill"
                  transition={{ type: 'spring', stiffness: 440, damping: 32 }}
                  className="absolute inset-0 rounded-full bg-primary ink-shadow-sm -z-0"
                />
              )}
              <span className="relative z-10">{tab.label}</span>
              <span className="relative z-10 ml-1 opacity-70 text-[9.5px]">API</span>
            </button>
          );
        })}
      </div>

      {/* Filters & Sort (with explicit API vs Local badges) */}
      <section className="bg-surface border border-outline rounded-md p-4 ink-shadow-sm flex flex-col gap-3">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 items-end">
          <div className="flex flex-col gap-1">
            <label htmlFor="disc-source" className="font-mono text-[10.5px] text-on-surface-muted uppercase flex items-center justify-between gap-1">
              <span>Source</span>
              <span className="px-1.5 py-0.5 bg-primary-container text-on-primary-container border border-primary/20 rounded-full text-[9px]">API</span>
            </label>
            <select
              id="disc-source"
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value as 'all' | DiscoverySourceId)}
              className="rounded-xs border border-outline bg-background/60 pl-2.5 pr-8 py-1.5 font-mono text-mono-xs focus:border-primary focus:ring-primary"
            >
              <option value="all">Auto (by intent)</option>
              {ALL_DISCOVERY_CONNECTORS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="disc-sort" className="font-mono text-[10.5px] text-on-surface-muted uppercase flex items-center justify-between gap-1">
              <span>Sort</span>
              <span className="px-1.5 py-0.5 bg-surface-muted border border-outline rounded-full text-[9px]">Local</span>
            </label>
            <select
              id="disc-sort"
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as DiscoverySortMode)}
              className="rounded-xs border border-outline bg-background/60 pl-2.5 pr-8 py-1.5 font-mono text-mono-xs focus:border-primary focus:ring-primary"
            >
              <option value="best_match">Best match</option>
              <option value="most_popular">Most popular (by type)</option>
              <option value="recently_updated">Recently updated</option>
              <option value="most_maintained">Most maintained</option>
              <option value="newest">Newest</option>
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="disc-min-rel" className="font-mono text-[10.5px] text-on-surface-muted uppercase flex items-center justify-between gap-1">
              <span>Relevance</span>
              <span className="px-1.5 py-0.5 bg-surface-muted border border-outline rounded-full text-[9px]">Local</span>
            </label>
            <select
              id="disc-min-rel"
              value={minRelevance}
              onChange={(e) => setMinRelevance(e.target.value as typeof minRelevance)}
              className="rounded-xs border border-outline bg-background/60 pl-2.5 pr-8 py-1.5 font-mono text-mono-xs focus:border-primary focus:ring-primary"
            >
              <option value="partial">Strong &amp; Partial ({strongCount + partialCount})</option>
              <option value="strong">Strong only ({strongCount})</option>
              <option value="all">All ({results.length})</option>
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="disc-lang" className="font-mono text-[10.5px] text-on-surface-muted uppercase flex items-center justify-between gap-1">
              <span>Language</span>
              <span className="px-1.5 py-0.5 bg-surface-muted border border-outline rounded-full text-[9px]">Local</span>
            </label>
            <select
              id="disc-lang"
              value={languageFilter}
              onChange={(e) => setLanguageFilter(e.target.value)}
              className="rounded-xs border border-outline bg-background/60 pl-2.5 pr-8 py-1.5 font-mono text-mono-xs focus:border-primary focus:ring-primary"
            >
              <option value="all">All</option>
              {availableLanguages.map((lang) => (
                <option key={lang} value={lang}>
                  {lang}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="disc-tech" className="font-mono text-[10.5px] text-on-surface-muted uppercase flex items-center justify-between gap-1">
              <span>Keyword</span>
              <span className="px-1.5 py-0.5 bg-surface-muted border border-outline rounded-full text-[9px]">Local</span>
            </label>
            <input
              id="disc-tech"
              type="text"
              value={techFilter}
              onChange={(e) => setTechFilter(e.target.value)}
              placeholder="e.g., pytorch"
              className="rounded-xs border border-outline bg-background/60 px-2.5 py-1.5 font-mono text-mono-xs focus:border-primary focus:ring-primary"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="disc-recency" className="font-mono text-[10.5px] text-on-surface-muted uppercase flex items-center justify-between gap-1">
              <span>Updated</span>
              <span className="px-1.5 py-0.5 bg-surface-muted border border-outline rounded-full text-[9px]">Local</span>
            </label>
            <select
              id="disc-recency"
              value={recencyFilter}
              onChange={(e) => setRecencyFilter(e.target.value as typeof recencyFilter)}
              className="rounded-xs border border-outline bg-background/60 pl-2.5 pr-8 py-1.5 font-mono text-mono-xs focus:border-primary focus:ring-primary"
            >
              <option value="any">Any time</option>
              <option value="30">Last 30 days</option>
              <option value="90">Last 90 days</option>
              <option value="365">Last year</option>
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="disc-saved" className="font-mono text-[10.5px] text-on-surface-muted uppercase flex items-center justify-between gap-1">
              <span>Library</span>
              <span className="px-1.5 py-0.5 bg-surface-muted border border-outline rounded-full text-[9px]">Local</span>
            </label>
            <select
              id="disc-saved"
              value={savedFilter}
              onChange={(e) => setSavedFilter(e.target.value as typeof savedFilter)}
              className="rounded-xs border border-outline bg-background/60 pl-2.5 pr-8 py-1.5 font-mono text-mono-xs focus:border-primary focus:ring-primary"
            >
              <option value="all">All</option>
              <option value="unsaved">Not saved</option>
              <option value="saved">Already saved</option>
            </select>
          </div>
        </div>

        {(results.some((r) => r.resourceKind === 'paper') ||
          results.some((r) => r.resourceKind === 'discussion')) && (
          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-outline font-mono text-[11px] text-on-surface">
            <span className="text-on-surface-muted uppercase text-[10px]">Source-specific filters (Local):</span>
            {results.some((r) => r.resourceKind === 'paper') && (
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={openAccessOnly}
                  onChange={(e) => setOpenAccessOnly(e.target.checked)}
                  className="rounded-xs border-outline-strong text-primary focus:ring-primary"
                />
                <span>Open Access papers only</span>
              </label>
            )}
            {results.some((r) => r.resourceKind === 'discussion') && (
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={acceptedAnswerOnly}
                  onChange={(e) => setAcceptedAnswerOnly(e.target.checked)}
                  className="rounded-xs border-outline-strong text-primary focus:ring-primary"
                />
                <span>Accepted answer only</span>
              </label>
            )}
          </div>
        )}
      </section>

      {/* Results */}
      {loading ? (
        <div className="flex flex-col gap-3">
          <InlinePlaygroundLoader label="Querying selected sources in parallel & scoring evidence..." />
          <CardSkeleton count={6} />
        </div>
      ) : filteredResults.length === 0 ? (
        <EmptyState
          icon={<Sparkles className="w-6 h-6" aria-hidden="true" />}
          title="No strong matches found"
          description={
            weakCount > 0 && minRelevance !== 'all'
              ? `Filtered out ${weakCount} weak match${weakCount === 1 ? '' : 'es'}. Broaden your phrasing or switch Relevance to "All".`
              : 'Try broadening your query, selecting "All types", or checking source status badges above.'
          }
          action={
            weakCount > 0 && minRelevance !== 'all' ? (
              <button
                type="button"
                onClick={() => setMinRelevance('all')}
                className="btn-tactile px-4 py-2 rounded-full bg-surface-muted border border-outline font-mono text-mono-xs"
              >
                Show all {results.length} results
              </button>
            ) : undefined
          }
        />
      ) : groupedByKind ? (
        <div className="flex flex-col gap-8">
          {groupedByKind.map((group) => (
            <section key={group.kind} className="flex flex-col gap-3">
              <div className="flex items-center justify-between border-b border-outline pb-2">
                <h2 className="font-headline text-headline-md text-on-background">
                  {KIND_LABELS[group.kind]}s
                </h2>
                <span className="font-mono text-mono-xs text-on-surface-muted tabular-nums">
                  {group.items.length}
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-stretch">
                {group.items.map((item, idx) => (
                  <DiscoveredCard
                    key={item.id}
                    item={item}
                    index={idx}
                    savedId={getSavedId(item)}
                    saving={savingId === item.id}
                    originState={origin}
                    onSave={(i) => void handleSave(i)}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <section className="grid grid-cols-1 md:grid-cols-2 gap-5 items-stretch">
          {filteredResults.map((item, idx) => (
            <DiscoveredCard
              key={item.id}
              item={item}
              index={idx}
              savedId={getSavedId(item)}
              saving={savingId === item.id}
              originState={origin}
              onSave={(i) => void handleSave(i)}
            />
          ))}
        </section>
      )}
    </div>
  );
}
