import type { SearchIntent } from '@/lib/intent';
import type {
  DiscoveryConnector,
  DiscoveryResourceKind,
  DiscoveryResponse,
  DiscoverySourceId,
  NativeMetrics,
  RelevanceTier,
} from '@/lib/discovery/types';
import type { ResourceStatus, ResourceType, SourceMetadata } from '@/types/database';

/**
 * Exact 9-value bucket taxonomy matching Phase 1 migration CHECK constraints
 * on public.ecosystem_tools and public.project_intelligence_recommendations.
 * Open-source projects are represented within their functional bucket
 * ('framework' | 'library' | 'tool' | 'mcp' | 'skill' | 'agent') and tagged
 * via compatibility_tags ('open-source') + metadata.is_open_source.
 */
export type IntelligenceBucket =
  | 'agent'
  | 'mcp'
  | 'skill'
  | 'framework'
  | 'library'
  | 'tool'
  | 'dataset'
  | 'paper'
  | 'docs';

export type IntegrationMode =
  | 'native'
  | 'manual_install'
  | 'adaptation_required'
  | 'reference_only';

export type AntigravityMode =
  | 'native_host'
  | 'native_marketplace'
  | 'generic_mcp'
  | 'manual_install'
  | 'adaptation_required'
  | 'reference_only'
  | 'not_applicable'
  | 'not_supported';

export type ClaudeCodeMode =
  | 'native_host'
  | 'native_plugin'
  | 'generic_mcp'
  | 'manual_install'
  | 'adaptation_required'
  | 'reference_only'
  | 'not_applicable'
  | 'not_supported';

export type PreferredAgent = 'antigravity' | 'claude_code';

export type VerificationLevel =
  | 'registry_verified'
  | 'live_api_verified'
  | 'user_library';

export type MaintenanceStatus = 'active' | 'reference' | 'deprecated' | 'archived';

export type InstallState = 'installed' | 'evaluating' | 'not_installed';

export type InstallScope = 'global' | 'project';

export type ResolvedAvailabilityState = 'installed' | 'saved' | 'available';

export type RecommendationDecision = 'none' | 'saved' | 'linked' | 'dismissed';

export type AnalysisMode = 'deterministic';

/**
 * Phase 3 analysis modes returned by the Edge Function and AI client bridge.
 * Mapped cleanly onto Phase 1 `project_intelligence_runs.analysis_mode`
 * ('ai' | 'deterministic') via `toDbAnalysisMode()`.
 */
export type Phase3AnalysisMode = 'gemini' | 'deterministic_fallback';

export type DbAnalysisMode = 'ai' | 'deterministic';

export function toDbAnalysisMode(mode: Phase3AnalysisMode): DbAnalysisMode {
  return mode === 'gemini' ? 'ai' : 'deterministic';
}

export type RequirementOrigin = 'user_provided' | 'ai_inferred' | 'assumption';

export type GeminiFallbackReason =
  | 'missing_config'
  | 'unauthenticated'
  | 'network_error'
  | 'timeout'
  | 'rate_limited'
  | 'provider_error'
  | 'malformed_json'
  | 'schema_invalid'
  | 'empty_response';

export interface AnalyzedRequirementItem {
  text: string;
  origin: RequirementOrigin;
  category?: string;
}

export interface AnalyzedCapability {
  id: string;
  label: string;
  bucket: IntelligenceBucket;
  priority: 'required' | 'recommended' | 'optional';
  origin: RequirementOrigin;
  match_terms: string[];
  required_evidence_terms: string[];
  reason: string;
}

export interface DiscoverySearchQuery {
  bucket: IntelligenceBucket;
  query: string;
  reason: string;
  target_discovery_kinds: DiscoveryResourceKind[];
  target_discovery_sources: DiscoverySourceId[];
}

/**
 * Untrusted AI-generated analysis contract validated via Zod before entering Phase 2.
 * Never carries URLs, executable setup commands, versions, ratings, or verified
 * agent-compatibility claims.
 */
export interface AiProjectAnalysis {
  project_summary: string;
  project_domain: string | null;
  project_type: string | null;
  functional_requirements: AnalyzedRequirementItem[];
  non_functional_requirements: AnalyzedRequirementItem[];
  technical_constraints: AnalyzedRequirementItem[];
  required_capabilities: AnalyzedCapability[];
  architecture_considerations: AnalyzedRequirementItem[];
  important_assumptions: string[];
  ambiguities: string[];
  discovery_queries: DiscoverySearchQuery[];
}

export interface ProjectAnalysisResponse {
  analysis_mode: Phase3AnalysisMode;
  model_id: string | null;
  analysis: AiProjectAnalysis | null;
  fallback_reason: GeminiFallbackReason | null;
  message: string | null;
  analyzed_at: string;
}

export interface IntegratedIntelligenceResult extends Omit<IntelligenceRunResult, 'analysis_mode' | 'model_id'> {
  analysis_mode: Phase3AnalysisMode;
  model_id: string | null;
  db_analysis_mode: DbAnalysisMode;
  fallback_reason: GeminiFallbackReason | null;
  ai_analysis: AiProjectAnalysis;
  discovery_queries_used: DiscoverySearchQuery[];
}

export interface IntelligenceInputConstraints {
  open_source_only?: boolean;
  local_first?: boolean;
  self_hosted?: boolean;
  free_tier_only?: boolean;
  exclusions?: string[];
  preferred_languages?: string[];
}

export interface IntelligenceInput {
  idea_prompt: string;
  preferred_agents?: PreferredAgent[];
  constraints?: IntelligenceInputConstraints;
  project_id?: string | null;
  /** Optional existing project context (title/description/repo_url) */
  project_context?: {
    title?: string;
    description?: string | null;
    repo_url?: string | null;
  } | null;
}

export interface ProjectRequirements {
  raw_prompt: string;
  domain: string | null;
  project_type: string | null;
  required_capabilities: string[];
  technical_requirements: string[];
  framework_preferences: string[];
  infrastructure_requirements: string[];
  database_requirements: string[];
  ai_ml_requirements: string[];
  deployment_constraints: string[];
  workflow_requirements: string[];
  preferred_language: string | null;
  open_source_only: boolean;
  exclusions: string[];
  searchable_keywords: string[];
  is_ambiguous: boolean;
  ambiguities: string[];
  /** Underlying parsed search intent reused from src/lib/intent.ts */
  base_intent: SearchIntent;
}

export interface ExtractedCapability {
  id: string;
  label: string;
  bucket: IntelligenceBucket;
  priority: 'required' | 'recommended' | 'optional';
  match_terms: string[];
  /** Terms required when scoring evidence so unrelated tools do not match loosely */
  required_evidence_terms: string[];
  reason: string;
  origin: 'explicit' | 'inferred_from_intent';
  suggested_query: string | null;
  target_discovery_kinds: DiscoveryResourceKind[];
  target_discovery_sources: DiscoverySourceId[];
}

export interface ProjectBrief {
  summary: string;
  domain: string | null;
  project_type: string | null;
  requirements: ProjectRequirements;
  capabilities: ExtractedCapability[];
  requested_buckets: IntelligenceBucket[];
  risks: string[];
  notes: string[];
}

export interface AgentCompatibilityDetail {
  mode: AntigravityMode | ClaudeCodeMode;
  setup: string | null;
  command: string | null;
}

export interface EcosystemToolRecord {
  id: string;
  slug: string;
  registry_version: number;
  bucket: IntelligenceBucket;
  title: string;
  description: string;
  purpose_template: string;
  canonical_url: string;
  evidence_url: string;
  source_platform: string;
  external_id: string | null;
  integration_mode: IntegrationMode;
  antigravity_mode: AntigravityMode;
  antigravity_setup: string | null;
  antigravity_command: string | null;
  claude_code_mode: ClaudeCodeMode;
  claude_code_setup: string | null;
  claude_code_command: string | null;
  supported_agents: PreferredAgent[];
  compatibility_tags: string[];
  setup_method: string;
  setup_command: string | null;
  limitations: string;
  maintenance_status: MaintenanceStatus;
  verification_source: string;
  verified_at: string;
  is_active: boolean;
}

export interface UserToolStateRecord {
  id: string;
  user_id?: string;
  canonical_key: string;
  resource_id: string | null;
  ecosystem_tool_id: string | null;
  project_id: string | null;
  install_state: InstallState;
  install_scope: InstallScope;
  notes?: string | null;
}

export interface LibraryCandidateRecord {
  id: string;
  url: string;
  normalized_url: string;
  title: string;
  description: string | null;
  resource_type: ResourceType;
  status: ResourceStatus;
  is_pinned?: boolean;
  is_bookmarked?: boolean;
  source_platform: string;
  external_id: string | null;
  source_verified_at: string | null;
  source_metadata: SourceMetadata;
  tags?: string[];
  category_slugs?: string[];
  readme_content?: string | null;
  readme_fetched_at?: string | null;
  source_content_text?: string | null;
  source_content_kind?: string | null;
  updated_at?: string | null;
  created_at?: string | null;
}

export interface EvidenceRecord {
  source: 'library_metadata' | 'library_readme' | 'library_content' | 'registry_verified' | 'live_api' | 'live_readme' | 'live_abstract' | 'live_card';
  snippet: string | null;
  source_url: string;
  verified_at: string | null;
  matched_terms: string[];
}

export interface QualityBreakdown {
  /** 0..100 or null when zero verifiable quality signals exist (never 0 for missing). */
  score: number | null;
  explanation: string;
  signals_used: string[];
  signals_missing: string[];
  source_reliability: number | null;
  documentation_quality: number | null;
  maintenance_evidence: number | null;
  verification_confidence: number | null;
}

export interface RelevanceBreakdown {
  score: number;
  tier: RelevanceTier;
  explanation: string;
  requirement_match: number;
  capability_coverage: number;
  context_suitability: number;
  technical_compatibility: number;
  exclusion_penalty: number;
  matched_capability_ids: string[];
  matched_terms: string[];
}

/**
 * Intermediate normalized candidate produced by library-matcher,
 * registry-matcher, or discovery connector adaptation before final ranking.
 */
export interface RecommendationCandidate {
  bucket: IntelligenceBucket;
  title: string;
  source_url: string;
  canonical_key: string;
  source_platform: string;
  external_id: string | null;
  resource_id: string | null;
  ecosystem_tool_id: string | null;
  integration_mode: IntegrationMode;
  antigravity_mode: AntigravityMode;
  antigravity_setup: string | null;
  antigravity_command: string | null;
  claude_code_mode: ClaudeCodeMode;
  claude_code_setup: string | null;
  claude_code_command: string | null;
  supported_agents: PreferredAgent[];
  verification_level: VerificationLevel;
  purpose: string;
  compatibility_tags: string[];
  setup_method: string;
  setup_command: string | null;
  limitations: string;
  description: string | null;
  readme_or_prose: string | null;
  has_documentation: boolean | null;
  updated_at: string | null;
  published_at: string | null;
  verified_at: string | null;
  maintenance_status: MaintenanceStatus | null;
  native_metrics: NativeMetrics;
  resource_type: ResourceType | null;
  is_open_source: boolean | null;
  doi: string | null;
  evidence: EvidenceRecord[];
  matched_capability_ids: string[];
  matched_terms: string[];
  /** Existing quality score reused directly from discovery ranking.ts when available */
  precomputed_quality?: QualityBreakdown;
  metadata: Record<string, unknown>;
}

/**
 * Final persisted-compatible recommendation item matching Phase 1
 * public.project_intelligence_recommendations columns cleanly.
 */
export interface RecommendationItem {
  bucket: IntelligenceBucket;
  title: string;
  source_url: string;
  source_platform: string;
  external_id: string | null;
  resource_id: string | null;
  ecosystem_tool_id: string | null;
  integration_mode: IntegrationMode;
  antigravity_mode: AntigravityMode;
  antigravity_setup: string | null;
  antigravity_command: string | null;
  claude_code_mode: ClaudeCodeMode;
  claude_code_setup: string | null;
  claude_code_command: string | null;
  supported_agents: PreferredAgent[];
  verification_level: VerificationLevel;
  relevance_score: number;
  quality_score: number | null;
  purpose: string;
  relevance_reason: string;
  compatibility_tags: string[];
  setup_method: string;
  setup_command: string | null;
  limitations: string;
  metadata: Record<string, unknown>;
  user_decision: RecommendationDecision;
  // Derived read-only analysis fields for callers (not extra conflicting DB columns)
  availability_state: ResolvedAvailabilityState;
  install_state: InstallState | null;
  relevance_tier: RelevanceTier;
  relevance_breakdown: RelevanceBreakdown;
  quality_breakdown: QualityBreakdown;
  evidence: EvidenceRecord[];
  also_seen_in: string[];
}

export interface SourceRunStatus {
  layer: 'library' | 'registry' | 'discovery' | 'validation';
  source: string;
  label: string;
  status: 'ok' | 'empty' | 'error' | 'rate_limited' | 'unconfigured' | 'skipped';
  count: number;
  cached?: boolean;
  latency_ms: number;
  message?: string;
}

export interface EmptyCategoryExplanation {
  bucket: IntelligenceBucket;
  reason: string;
  suggestion: string;
}

export interface IntelligenceRunResult {
  project_id: string | null;
  idea_prompt: string;
  preferred_agents: PreferredAgent[];
  constraints: Record<string, unknown>;
  analysis_mode: AnalysisMode;
  model_id: null;
  structured_brief: ProjectBrief;
  recommendations: RecommendationItem[];
  recommendations_by_bucket: Record<IntelligenceBucket, RecommendationItem[]>;
  empty_categories: EmptyCategoryExplanation[];
  source_statuses: SourceRunStatus[];
  warnings: string[];
  executed_at: string;
}

export interface IntelligenceDataSources {
  getLibraryResources?: () => Promise<LibraryCandidateRecord[]>;
  getEcosystemTools?: () => Promise<EcosystemToolRecord[]>;
  getUserToolStates?: () => Promise<UserToolStateRecord[]>;
  discoveryConnectors?: DiscoveryConnector[];
  /** Optional override for unit testing discovery orchestration cleanly */
  runDiscovery?: (intent: SearchIntent, signal?: AbortSignal) => Promise<DiscoveryResponse>;
}

export interface IntelligenceOptions {
  signal?: AbortSignal;
  perSourceTimeoutMs?: number;
  minRelevanceScore?: number;
  includeDiscovery?: boolean;
  bucketCaps?: Partial<Record<IntelligenceBucket, number>>;
  /** Optional pre-validated capabilities from Phase 3 AI analysis */
  externalCapabilities?: ExtractedCapability[];
  /** Optional pre-validated discovery query terms from Phase 3 AI analysis */
  externalDiscoveryQueries?: DiscoverySearchQuery[];
}

export function isOpenSourceRecommendation(item: Pick<RecommendationItem, 'compatibility_tags' | 'metadata'>): boolean {
  if (item.metadata.is_open_source === true) return true;
  if (item.metadata.resource_type === 'opensource') return true;
  return item.compatibility_tags.some((t) => {
    const low = t.toLowerCase();
    return low === 'open-source' || low === 'self-hosted';
  });
}
