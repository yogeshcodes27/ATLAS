import { containsDiscoveryTerm } from '@/lib/discovery/normalizer';
import { computeQualityScore } from '@/lib/discovery/ranking';
import type { RawDiscoveredItem, RelevanceTier } from '@/lib/discovery/types';
import type {
  EmptyCategoryExplanation,
  ExtractedCapability,
  IntelligenceBucket,
  PreferredAgent,
  ProjectRequirements,
  QualityBreakdown,
  RecommendationCandidate,
  RecommendationItem,
  RelevanceBreakdown,
  SourceRunStatus,
} from './types';
import { INTELLIGENCE_BUCKETS } from './schemas';

export const DEFAULT_MIN_RELEVANCE_SCORE = 45;

export const DEFAULT_BUCKET_CAPS: Record<IntelligenceBucket, number> = {
  agent: 2,
  mcp: 4,
  skill: 4,
  framework: 5,
  library: 5,
  tool: 4,
  dataset: 3,
  paper: 3,
  docs: 3,
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function daysSince(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return Math.max(0, (Date.now() - ms) / (1000 * 60 * 60 * 24));
}

function computeVerificationFreshness(iso: string | null | undefined): number | null {
  const days = daysSince(iso);
  if (days === null) return null;
  if (days <= 30) return 98;
  if (days <= 90) return 88;
  if (days <= 180) return 75;
  if (days <= 365) return 60;
  return 40;
}

/**
 * Independent Relevance Score (0..100).
 * Measures fit for THIS project's requirements, capabilities, context,
 * and technical/agent compatibility — never mixed with quality.
 */
export function computeRecommendationRelevance(
  candidate: RecommendationCandidate,
  requirements: ProjectRequirements,
  capabilities: ExtractedCapability[],
  preferredAgents: PreferredAgent[],
): RelevanceBreakdown {
  const combined = `${candidate.title} ${candidate.description ?? ''} ${candidate.purpose} ${candidate.compatibility_tags.join(' ')} ${(candidate.readme_or_prose ?? '').slice(0, 12000)}`.toLowerCase();

  // 1. Requirement match (0..30)
  const reqTerms = Array.from(
    new Set([
      ...requirements.technical_requirements,
      ...requirements.database_requirements,
      ...requirements.framework_preferences,
      ...requirements.infrastructure_requirements,
      ...requirements.ai_ml_requirements,
    ]),
  ).filter((t) => t.length >= 2);
  const reqHits = reqTerms.filter((t) => containsDiscoveryTerm(combined, t));
  const requirementMatch =
    reqTerms.length > 0
      ? Math.min(30, Math.round((reqHits.length / Math.min(reqTerms.length, 3)) * 30))
      : candidate.matched_terms.length > 0
        ? 18
        : 6;

  // 2. Capability coverage (0..35)
  const relevantCaps = capabilities.filter((c) => c.bucket === candidate.bucket);
  let capabilityCoverage = 0;
  if (relevantCaps.length > 0) {
    const coveredCount = relevantCaps.filter((c) => candidate.matched_capability_ids.includes(c.id)).length;
    const hasRequiredHit = relevantCaps.some(
      (c) => c.priority === 'required' && candidate.matched_capability_ids.includes(c.id),
    );
    capabilityCoverage = Math.min(
      35,
      Math.round((coveredCount / relevantCaps.length) * 25 + (hasRequiredHit ? 10 : 0)),
    );
  } else if (candidate.matched_capability_ids.length > 0) {
    capabilityCoverage = 18;
  } else if (candidate.matched_terms.length >= 2) {
    capabilityCoverage = 12;
  }

  // 3. Project-context suitability (0..20)
  let contextSuitability = 6;
  if (candidate.verification_level === 'user_library') contextSuitability += 4;
  if (candidate.evidence.some((e) => Boolean(e.snippet))) contextSuitability += 5;
  else if (candidate.has_documentation === true) contextSuitability += 3;
  if (requirements.open_source_only && candidate.is_open_source === true) contextSuitability += 5;
  else if (requirements.deployment_constraints.includes('local-first') && containsDiscoveryTerm(combined, 'local-first')) {
    contextSuitability += 5;
  } else if (requirements.deployment_constraints.includes('self-hosted') && containsDiscoveryTerm(combined, 'self-hosted')) {
    contextSuitability += 5;
  } else if (candidate.bucket === 'agent' && !requirements.is_ambiguous) {
    contextSuitability += 5;
  }
  contextSuitability = clamp(contextSuitability, 0, 20);

  // 4. Technical & agent compatibility (0..15)
  let techCompat = 6;
  if (requirements.preferred_language) {
    const langLower = requirements.preferred_language.toLowerCase();
    const nativeLang = candidate.native_metrics.language?.toLowerCase();
    if (nativeLang === langLower) {
      techCompat = 15;
    } else if (containsDiscoveryTerm(combined, langLower)) {
      techCompat = 12;
    } else if (candidate.bucket === 'paper' || candidate.bucket === 'dataset' || candidate.bucket === 'agent' || candidate.bucket === 'docs') {
      techCompat = 8;
    } else {
      techCompat = 3;
    }
  } else if (preferredAgents.length > 0 && (candidate.bucket === 'agent' || candidate.bucket === 'mcp' || candidate.bucket === 'skill')) {
    const matchedAgents = preferredAgents.filter((a) => candidate.supported_agents.includes(a));
    if (matchedAgents.length === preferredAgents.length) techCompat = 15;
    else if (matchedAgents.length > 0) techCompat = 11;
    else techCompat = 2;
  } else if (candidate.compatibility_tags.some((t) => requirements.technical_requirements.includes(t.toLowerCase()))) {
    techCompat = 13;
  }

  // Exclusion penalty
  const exclusionHit = requirements.exclusions.find((ex) => containsDiscoveryTerm(combined, ex));
  const exclusionPenalty = exclusionHit ? 40 : 0;

  const score = clamp(
    requirementMatch + capabilityCoverage + contextSuitability + techCompat - exclusionPenalty,
    0,
    100,
  );

  let tier: RelevanceTier = 'weak';
  if (
    !exclusionHit &&
    score >= 68 &&
    (candidate.matched_capability_ids.length > 0 || reqHits.length > 0)
  ) {
    tier = 'strong';
  } else if (!exclusionHit && score >= DEFAULT_MIN_RELEVANCE_SCORE && (candidate.matched_capability_ids.length > 0 || candidate.matched_terms.length > 0)) {
    tier = 'partial';
  }

  const allMatchedTerms = Array.from(new Set([...reqHits, ...candidate.matched_terms]));
  const reasonParts: string[] = [];
  if (candidate.matched_capability_ids.length > 0) {
    const capLabels = capabilities
      .filter((c) => candidate.matched_capability_ids.includes(c.id))
      .map((c) => c.label)
      .slice(0, 2);
    if (capLabels.length > 0) reasonParts.push(`covers ${capLabels.join(' & ')}`);
  }
  if (allMatchedTerms.length > 0) {
    reasonParts.push(`matches ${allMatchedTerms.slice(0, 3).join(', ')}`);
  }
  if (candidate.verification_level === 'user_library') {
    reasonParts.push('already saved in your Library');
  } else if (candidate.verification_level === 'registry_verified') {
    reasonParts.push('verified in ecosystem registry');
  }
  if (exclusionHit) {
    reasonParts.push(`contains excluded term "${exclusionHit}"`);
  }

  const explanation =
    reasonParts.length > 0
      ? `Relevance ${score}/100 (${tier}): ${reasonParts.join(' · ')}.`
      : `Relevance ${score}/100 (${tier}): limited overlap with your stated requirements.`;

  return {
    score,
    tier,
    explanation,
    requirement_match: requirementMatch,
    capability_coverage: capabilityCoverage,
    context_suitability: contextSuitability,
    technical_compatibility: techCompat,
    exclusion_penalty: exclusionPenalty,
    matched_capability_ids: candidate.matched_capability_ids,
    matched_terms: allMatchedTerms,
  };
}

function buildRawDiscoveryAdapter(candidate: RecommendationCandidate): RawDiscoveredItem {
  const kind =
    candidate.bucket === 'paper'
      ? 'paper'
      : candidate.bucket === 'dataset'
        ? 'dataset'
        : candidate.bucket === 'docs'
          ? 'docs'
          : candidate.source_platform === 'github'
            ? 'repo'
            : 'tool';
  return {
    externalId: candidate.external_id,
    source: (['github', 'huggingface', 'openalex', 'crossref', 'stackexchange', 'producthunt'].includes(candidate.source_platform)
      ? candidate.source_platform
      : 'github') as RawDiscoveredItem['source'],
    resourceKind: kind,
    saveResourceType: candidate.resource_type ?? 'other',
    title: candidate.title,
    description: candidate.description,
    canonicalUrl: candidate.source_url,
    author: null,
    topics: candidate.compatibility_tags,
    publishedAt: candidate.published_at,
    updatedAt: candidate.updated_at,
    license: null,
    hasDocumentation: candidate.has_documentation,
    nativeMetrics: candidate.native_metrics,
    lastVerifiedAt: candidate.verified_at ?? new Date().toISOString(),
    cachedReadme:
      candidate.source_platform === 'github' && candidate.readme_or_prose
        ? {
            content: candidate.readme_or_prose,
            source_url: candidate.source_url,
            html_url: candidate.source_url,
            sha: null,
            default_branch: null,
            byte_size: candidate.readme_or_prose.length,
            is_truncated: false,
            fetched_at: candidate.verified_at ?? new Date().toISOString(),
          }
        : null,
  };
}

/**
 * Independent Quality Score (0..100 | null).
 * Reuses computeQualityScore() from src/lib/discovery/ranking.ts when native
 * metrics exist. Missing quality evidence ALWAYS remains null (unknown) rather
 * than receiving an invented or zeroed score.
 */
export function computeRecommendationQuality(
  candidate: RecommendationCandidate,
): QualityBreakdown {
  if (candidate.precomputed_quality) {
    return candidate.precomputed_quality;
  }

  const signalsUsed: string[] = [];
  const signalsMissing: string[] = [];
  const components: { weight: number; score: number }[] = [];

  let sourceReliability: number | null = null;
  let documentationQuality: number | null = null;
  let maintenanceEvidence: number | null = null;
  let verificationConfidence: number | null = null;

  if (candidate.verification_level === 'registry_verified') {
    sourceReliability = 95;
    signalsUsed.push('curated official source');
    components.push({ weight: 30, score: sourceReliability });

    if (candidate.has_documentation === true && candidate.setup_method) {
      documentationQuality = 90;
      signalsUsed.push('documented setup & evidence URL');
      components.push({ weight: 25, score: documentationQuality });
    } else {
      signalsMissing.push('documentation quality');
    }

    if (candidate.maintenance_status === 'active' || candidate.maintenance_status === 'reference') {
      maintenanceEvidence = candidate.maintenance_status === 'active' ? 90 : 85;
      signalsUsed.push(`maintenance status (${candidate.maintenance_status})`);
      components.push({ weight: 20, score: maintenanceEvidence });
    } else if (candidate.maintenance_status === 'deprecated' || candidate.maintenance_status === 'archived') {
      maintenanceEvidence = 15;
      signalsUsed.push(`maintenance status (${candidate.maintenance_status})`);
      components.push({ weight: 20, score: maintenanceEvidence });
    } else {
      signalsMissing.push('maintenance evidence');
    }

    verificationConfidence = computeVerificationFreshness(candidate.verified_at);
    if (verificationConfidence !== null) {
      signalsUsed.push('verification freshness');
      components.push({ weight: 25, score: verificationConfidence });
    } else {
      signalsMissing.push('verification timestamp');
    }
  } else {
    // Library item: reuse existing discovery quality scorer ONLY if native signals exist
    const hasNativeMetrics = Object.values(candidate.native_metrics).some(
      (v) => v !== null && v !== undefined && !(Array.isArray(v) && v.length === 0),
    );
    if (hasNativeMetrics || candidate.has_documentation !== null || candidate.updated_at !== null) {
      const reused = computeQualityScore(buildRawDiscoveryAdapter(candidate));
      if (reused.qualityScore !== null) {
        sourceReliability = reused.qualityScore;
        signalsUsed.push(...reused.qualitySignalsUsed);
        signalsMissing.push(...reused.qualitySignalsMissing);
        components.push({ weight: 60, score: reused.qualityScore });
      }
    }

    if (candidate.readme_or_prose && candidate.readme_or_prose.length >= 200) {
      documentationQuality = 85;
      if (!signalsUsed.includes('README docs')) signalsUsed.push('cached README/content');
      components.push({ weight: 20, score: documentationQuality });
    } else if (candidate.has_documentation === null) {
      signalsMissing.push('documentation quality');
    }

    if (candidate.maintenance_status === 'active') {
      maintenanceEvidence = 85;
      components.push({ weight: 10, score: maintenanceEvidence });
    } else if (candidate.maintenance_status === 'archived') {
      maintenanceEvidence = 10;
      components.push({ weight: 10, score: maintenanceEvidence });
    } else if (!signalsUsed.includes('maintenance recency')) {
      signalsMissing.push('maintenance evidence');
    }

    verificationConfidence = computeVerificationFreshness(candidate.verified_at);
    if (verificationConfidence !== null) {
      signalsUsed.push('verification freshness');
      components.push({ weight: 10, score: verificationConfidence });
    } else {
      signalsMissing.push('verification confidence');
    }
  }

  if (components.length === 0) {
    return {
      score: null,
      explanation: 'Quality unknown: no verifiable source, documentation, maintenance, or verification evidence was available.',
      signals_used: [],
      signals_missing: ['source reliability', 'documentation quality', 'maintenance evidence', 'verification confidence'],
      source_reliability: null,
      documentation_quality: null,
      maintenance_evidence: null,
      verification_confidence: null,
    };
  }

  const totalWeight = components.reduce((sum, c) => sum + c.weight, 0);
  const score = clamp(
    Math.round(components.reduce((sum, c) => sum + c.score * c.weight, 0) / totalWeight),
    0,
    100,
  );
  const missingNote =
    signalsMissing.length > 0
      ? ` Unknown (excluded, not zeroed): ${Array.from(new Set(signalsMissing)).join(', ')}.`
      : '';

  return {
    score,
    explanation: `Quality ${score}/100 using ${Array.from(new Set(signalsUsed)).join(', ')}.${missingNote}`,
    signals_used: Array.from(new Set(signalsUsed)),
    signals_missing: Array.from(new Set(signalsMissing)),
    source_reliability: sourceReliability,
    documentation_quality: documentationQuality,
    maintenance_evidence: maintenanceEvidence,
    verification_confidence: verificationConfidence,
  };
}

const LAYER_TIE_WEIGHT: Record<RecommendationItem['verification_level'], number> = {
  user_library: 3,
  registry_verified: 2,
  live_api_verified: 1,
};

const TIER_WEIGHT: Record<RelevanceTier, number> = {
  strong: 3,
  partial: 2,
  weak: 1,
};

/**
 * Category-aware ranking, relevance thresholding (no padding!), and per-bucket capping.
 */
export function rankAndFilterRecommendations(
  items: RecommendationItem[],
  requestedBuckets: IntelligenceBucket[],
  sourceStatuses: SourceRunStatus[],
  options?: {
    minRelevanceScore?: number;
    bucketCaps?: Partial<Record<IntelligenceBucket, number>>;
  },
): {
  kept: RecommendationItem[];
  byBucket: Record<IntelligenceBucket, RecommendationItem[]>;
  emptyCategories: EmptyCategoryExplanation[];
  filteredBelowThreshold: number;
} {
  const minRelevance = options?.minRelevanceScore ?? DEFAULT_MIN_RELEVANCE_SCORE;
  const caps = { ...DEFAULT_BUCKET_CAPS, ...(options?.bucketCaps ?? {}) };

  const byBucket: Record<IntelligenceBucket, RecommendationItem[]> = {
    agent: [],
    mcp: [],
    skill: [],
    framework: [],
    library: [],
    tool: [],
    dataset: [],
    paper: [],
    docs: [],
  };

  let filteredBelowThreshold = 0;
  const rawCountByBucket = new Map<IntelligenceBucket, number>();

  for (const item of items) {
    rawCountByBucket.set(item.bucket, (rawCountByBucket.get(item.bucket) ?? 0) + 1);
    if (item.relevance_score < minRelevance || item.relevance_tier === 'weak') {
      filteredBelowThreshold += 1;
      continue;
    }
    byBucket[item.bucket].push(item);
  }

  const kept: RecommendationItem[] = [];
  for (const bucket of INTELLIGENCE_BUCKETS) {
    const sorted = byBucket[bucket].sort((a, b) => {
      if (TIER_WEIGHT[b.relevance_tier] !== TIER_WEIGHT[a.relevance_tier]) {
        return TIER_WEIGHT[b.relevance_tier] - TIER_WEIGHT[a.relevance_tier];
      }
      if (b.relevance_score !== a.relevance_score) {
        return b.relevance_score - a.relevance_score;
      }
      // Prefer Library > Registry > Live on relevance ties
      if (LAYER_TIE_WEIGHT[b.verification_level] !== LAYER_TIE_WEIGHT[a.verification_level]) {
        return LAYER_TIE_WEIGHT[b.verification_level] - LAYER_TIE_WEIGHT[a.verification_level];
      }
      // Quality only breaks ties; missing quality (-1) never drops a relevant item below threshold
      return (b.quality_score ?? -1) - (a.quality_score ?? -1);
    });
    const capped = sorted.slice(0, caps[bucket]);
    byBucket[bucket] = capped;
    kept.push(...capped);
  }

  const failedSources = sourceStatuses.filter((s) => s.status === 'error' || s.status === 'rate_limited');
  const emptyCategories: EmptyCategoryExplanation[] = [];

  for (const bucket of requestedBuckets) {
    if (byBucket[bucket].length > 0) continue;
    const rawCount = rawCountByBucket.get(bucket) ?? 0;
    let reason: string;
    let suggestion: string;

    if (rawCount > 0) {
      reason = `${rawCount} candidate(s) in "${bucket}" scored below the relevance threshold (${minRelevance}/100) and were excluded to avoid padding.`;
      suggestion = 'Add more concrete technical requirements, libraries, or target workflows to narrow the match.';
    } else if (failedSources.length > 0) {
      reason = `No verified "${bucket}" match was found, and ${failedSources.map((s) => s.label).join(', ')} returned partial or failed responses.`;
      suggestion = 'Retry later or save relevant resources manually into your Library.';
    } else {
      reason = `No verified high-confidence "${bucket}" recommendation matched your project requirements.`;
      suggestion = `Clarify specific "${bucket}" needs (language, runtime, or integration target) or search Discover directly.`;
    }

    emptyCategories.push({ bucket, reason, suggestion });
  }

  return { kept, byBucket, emptyCategories, filteredBelowThreshold };
}
