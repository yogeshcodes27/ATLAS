import type { ResourceType, SourceContentKind } from '@/types/database';
import type { SearchIntent } from '@/lib/intent';

export type DiscoverySourceId =
  | 'github'
  | 'huggingface'
  | 'openalex'
  | 'crossref'
  | 'stackexchange'
  | 'producthunt';

export type DiscoveryResourceKind =
  | 'repo'
  | 'model'
  | 'dataset'
  | 'space'
  | 'paper'
  | 'tool'
  | 'discussion'
  | 'docs';

export type DiscoverySortMode =
  | 'best_match'
  | 'most_popular'
  | 'recently_updated'
  | 'most_maintained'
  | 'newest';

export type DiscoveryFilterOrigin = 'api' | 'local';

export type RelevanceTier = 'strong' | 'partial' | 'weak';

export interface NativeMetrics {
  // GitHub
  repoId?: number | null;
  owner?: string | null;
  fullName?: string | null;
  stars?: number | null;
  forks?: number | null;
  openIssues?: number | null;
  archived?: boolean | null;
  language?: string | null;
  defaultBranch?: string | null;
  // Hugging Face
  hfKind?: 'model' | 'dataset' | 'space';
  downloads?: number | null;
  likes?: number | null;
  pipelineTag?: string | null;
  libraryName?: string | null;
  // OpenAlex / Crossref
  citations?: number | null;
  doi?: string | null;
  venue?: string | null;
  isOpenAccess?: boolean | null;
  authors?: string[];
  // Stack Exchange
  site?: string | null;
  score?: number | null;
  answerCount?: number | null;
  isAnswered?: boolean | null;
  acceptedAnswerId?: number | null;
  viewCount?: number | null;
  // Product Hunt
  votesCount?: number | null;
  commentsCount?: number | null;
  tagline?: string | null;
}

export interface DiscoveredSourceContent {
  contentKind: SourceContentKind;
  format: 'plain' | 'markdown';
  content: string;
  sourceUrl: string | null;
}

export interface DiscoveredReadmePreview {
  content: string;
  source_url: string | null;
  html_url: string | null;
  sha: string | null;
  default_branch: string | null;
  byte_size: number;
  is_truncated: boolean;
  fetched_at: string;
}

export interface RawDiscoveredItem {
  externalId: string | null;
  source: DiscoverySourceId;
  resourceKind: DiscoveryResourceKind;
  saveResourceType: ResourceType;
  title: string;
  description: string | null;
  canonicalUrl: string;
  author: string | null;
  topics: string[];
  publishedAt: string | null;
  updatedAt: string | null;
  license: string | null;
  hasDocumentation: boolean | null;
  nativeMetrics: NativeMetrics;
  lastVerifiedAt: string;
  /** Non-README content stored in public.resource_source_contents */
  sourceContent?: DiscoveredSourceContent | null;
  /** GitHub README ONLY — stored in public.resource_readmes */
  cachedReadme?: DiscoveredReadmePreview | null;
}

export interface DiscoveredResource extends RawDiscoveredItem {
  id: string;
  alsoOn?: DiscoverySourceId[];
  metricAvailability: Record<string, boolean>;
  relevanceScore: number;
  relevanceTier: RelevanceTier;
  relevanceExplanation: string;
  evidenceSnippet: string | null;
  /** Null when no verifiable quality signals were returned (never 0 for missing). */
  qualityScore: number | null;
  qualityExplanation: string;
  qualitySignalsUsed: string[];
  qualitySignalsMissing: string[];
  /** Normalized 0..1 ONLY within items sharing the same resourceKind. */
  normalizedPopularity: number | null;
  /** Maintenance 0..100 or null when no recency/activity signals are available. */
  maintenanceScore: number | null;
}

export interface SourceConnectorStatus {
  source: DiscoverySourceId;
  label: string;
  status: 'ok' | 'empty' | 'error' | 'rate_limited' | 'unconfigured';
  count: number;
  cached: boolean;
  latencyMs: number;
  message?: string;
  queriesUsed?: string[];
  filterOrigins: {
    query: DiscoveryFilterOrigin;
    resourceKind: DiscoveryFilterOrigin;
    language: DiscoveryFilterOrigin;
    updatedWithin: DiscoveryFilterOrigin;
    tech: DiscoveryFilterOrigin;
    minRelevance: DiscoveryFilterOrigin;
    savedState: DiscoveryFilterOrigin;
  };
}

export interface DiscoveryFilters {
  resourceKinds?: DiscoveryResourceKind[];
  sources?: DiscoverySourceId[];
  language?: string;
  updatedWithinDays?: number;
  tech?: string;
  minRelevance?: 'strong' | 'partial' | 'all';
}

export interface ConnectorSearchContext {
  intent: SearchIntent;
  filters?: DiscoveryFilters;
  signal: AbortSignal;
}

export interface ConnectorResult {
  items: RawDiscoveredItem[];
  status: SourceConnectorStatus['status'];
  cached: boolean;
  message?: string;
  queriesUsed?: string[];
  filterOrigins?: Partial<SourceConnectorStatus['filterOrigins']>;
}

export interface DiscoveryConnector {
  id: DiscoverySourceId;
  label: string;
  supportedKinds: DiscoveryResourceKind[];
  search(ctx: ConnectorSearchContext): Promise<ConnectorResult>;
}

export interface DiscoveryResponse {
  intent: SearchIntent;
  results: DiscoveredResource[];
  statuses: SourceConnectorStatus[];
  totalBeforeFilter: number;
  cacheHitAny: boolean;
  executedAt: string;
}
