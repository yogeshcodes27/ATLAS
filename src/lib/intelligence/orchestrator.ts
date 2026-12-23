import { containsDiscoveryTerm } from '@/lib/discovery/normalizer';
import { runMultiSourceDiscovery } from '@/lib/discovery/orchestrator';
import type { DiscoveredResource, DiscoveryResponse } from '@/lib/discovery/types';
import { normalizeDoi } from '@/lib/text';
import { normalizeUrl } from '@/lib/url';
import { deriveDiscoveryTargets, deriveRequestedBuckets, extractCapabilities } from './capability-extractor';
import { deduplicateCandidates, resolveAvailabilityState } from './deduplicator';
import { matchLibraryResources } from './library-matcher';
import {
  computeRecommendationQuality,
  computeRecommendationRelevance,
  DEFAULT_MIN_RELEVANCE_SCORE,
  rankAndFilterRecommendations,
} from './recommendation-ranker';
import { matchEcosystemRegistry } from './registry-matcher';
import { analyzeProjectRequirements } from './requirement-analyzer';
import {
  intelligenceInputSchema,
  isValidPublicHttpUrl,
  recommendationItemSchema,
} from './schemas';
import type {
  EcosystemToolRecord,
  EvidenceRecord,
  ExtractedCapability,
  IntelligenceBucket,
  IntelligenceDataSources,
  IntelligenceInput,
  IntelligenceOptions,
  IntelligenceRunResult,
  LibraryCandidateRecord,
  ProjectBrief,
  QualityBreakdown,
  RecommendationCandidate,
  RecommendationItem,
  SourceRunStatus,
  UserToolStateRecord,
} from './types';

function mapDiscoveryKindToBucket(item: DiscoveredResource): IntelligenceBucket {
  switch (item.resourceKind) {
    case 'paper':
      return 'paper';
    case 'dataset':
      return 'dataset';
    case 'docs':
    case 'discussion':
      return 'docs';
    case 'model':
    case 'space':
    case 'tool':
      return 'tool';
    case 'repo':
    default: {
      const hay = `${item.title} ${item.description ?? ''} ${item.topics.join(' ')} ${(item.cachedReadme?.content ?? '').slice(0, 2000)}`.toLowerCase();
      if (/\bmcp\b|model context protocol/i.test(hay)) return 'mcp';
      if (/\bagent[- ]?skill\b|skill\.md/i.test(hay)) return 'skill';
      if (/\bframework\b/i.test(hay)) return 'framework';
      if (/\bsdk\b|\blibrary\b|\bpackage\b/i.test(hay)) return 'library';
      return 'tool';
    }
  }
}

function adaptDiscoveryQuality(item: DiscoveredResource): QualityBreakdown {
  if (item.qualityScore === null) {
    return {
      score: null,
      explanation: item.qualityExplanation || 'Quality unknown: no verifiable source signals were returned.',
      signals_used: item.qualitySignalsUsed,
      signals_missing: item.qualitySignalsMissing,
      source_reliability: null,
      documentation_quality: null,
      maintenance_evidence: null,
      verification_confidence: null,
    };
  }
  return {
    score: item.qualityScore,
    explanation: item.qualityExplanation,
    signals_used: item.qualitySignalsUsed,
    signals_missing: item.qualitySignalsMissing,
    source_reliability: item.qualityScore,
    documentation_quality: item.hasDocumentation === null ? null : item.hasDocumentation ? 90 : 35,
    maintenance_evidence: item.maintenanceScore,
    verification_confidence: item.lastVerifiedAt ? 75 : null,
  };
}

function adaptDiscoveryItems(
  response: DiscoveryResponse,
  capabilities: ExtractedCapability[],
): { candidates: RecommendationCandidate[]; skippedInvalidUrls: number } {
  const candidates: RecommendationCandidate[] = [];
  let skippedInvalidUrls = 0;

  for (const item of response.results) {
    if (!isValidPublicHttpUrl(item.canonicalUrl)) {
      skippedInvalidUrls += 1;
      continue;
    }

    const bucket = mapDiscoveryKindToBucket(item);
    const hay = `${item.title} ${item.description ?? ''} ${item.topics.join(' ')} ${(item.cachedReadme?.content ?? item.sourceContent?.content ?? '').slice(0, 4000)}`;
    const matchingCaps = capabilities.filter((c) => {
      if (c.bucket !== bucket) return false;
      return c.match_terms.some((t) => containsDiscoveryTerm(hay, t));
    });
    const matchedTerms = Array.from(
      new Set(
        matchingCaps.flatMap((c) => c.match_terms.filter((t) => containsDiscoveryTerm(hay, t))),
      ),
    );

    const isRef = bucket === 'paper' || bucket === 'docs';
    const evidenceSource: EvidenceRecord['source'] = item.cachedReadme?.content
      ? 'live_readme'
      : item.sourceContent?.contentKind === 'abstract'
        ? 'live_abstract'
        : item.sourceContent?.content
          ? 'live_card'
          : 'live_api';

    const isOpenSource =
      item.source === 'github' || Boolean(item.license) || item.nativeMetrics.isOpenAccess === true;

    const compatTags = Array.from(
      new Set([
        ...(item.nativeMetrics.language ? [item.nativeMetrics.language.toLowerCase()] : []),
        ...item.topics.map((t) => t.toLowerCase()).slice(0, 6),
        ...(isOpenSource ? ['open-source'] : []),
      ]),
    );

    const setupMethod = isRef
      ? 'Read the linked source directly; no installation required.'
      : 'Review the upstream repository or documentation for verified installation steps.';

    const limitations =
      item.qualityScore === null
        ? 'Live API result with missing quality signals (marked unknown, not zeroed). Verify maintenance, license, and compatibility upstream.'
        : 'Discovered live via external API — not yet reviewed in the curated registry. Verify security, license, and exact setup instructions upstream.';

    candidates.push({
      bucket,
      title: item.title,
      source_url: item.canonicalUrl,
      canonical_key: normalizeUrl(item.canonicalUrl),
      source_platform: item.source,
      external_id: item.externalId,
      resource_id: null,
      ecosystem_tool_id: null,
      integration_mode: isRef ? 'reference_only' : 'manual_install',
      // Live discovery items never claim native agent support without curated verification
      antigravity_mode: isRef ? 'reference_only' : bucket === 'mcp' ? 'generic_mcp' : 'not_applicable',
      antigravity_setup: isRef
        ? 'Read online reference; no installation required.'
        : bucket === 'mcp'
          ? 'Candidate discovered live. Inspect README to verify MCP transport and configure manually in mcp_config.json.'
          : null,
      antigravity_command: null,
      claude_code_mode: isRef ? 'reference_only' : bucket === 'mcp' ? 'generic_mcp' : 'not_applicable',
      claude_code_setup: isRef
        ? 'Read online reference; no installation required.'
        : bucket === 'mcp'
          ? 'Candidate discovered live. Inspect README to verify MCP transport before registering with Claude Code.'
          : null,
      claude_code_command: null,
      supported_agents: isRef || bucket === 'mcp' ? ['antigravity', 'claude_code'] : [],
      verification_level: 'live_api_verified',
      purpose: item.description?.trim() || item.relevanceExplanation,
      compatibility_tags: compatTags,
      setup_method: setupMethod,
      setup_command: null,
      limitations,
      description: item.description,
      readme_or_prose: item.cachedReadme?.content ?? item.sourceContent?.content ?? null,
      has_documentation: item.hasDocumentation,
      updated_at: item.updatedAt,
      published_at: item.publishedAt,
      verified_at: item.lastVerifiedAt,
      maintenance_status:
        item.nativeMetrics.archived === true
          ? 'archived'
          : item.nativeMetrics.archived === false
            ? 'active'
            : null,
      native_metrics: item.nativeMetrics,
      resource_type: item.saveResourceType,
      is_open_source: isOpenSource ? true : null,
      doi: bucket === 'paper' ? normalizeDoi(item.nativeMetrics.doi) : null,
      evidence: [
        {
          source: evidenceSource,
          snippet: item.evidenceSnippet,
          source_url: item.canonicalUrl,
          verified_at: item.lastVerifiedAt,
          matched_terms: matchedTerms.slice(0, 6),
        },
      ],
      matched_capability_ids: matchingCaps.map((c) => c.id),
      matched_terms: matchedTerms.slice(0, 8),
      precomputed_quality: adaptDiscoveryQuality(item),
      metadata: {
        origin: 'discovery',
        resource_type: item.saveResourceType,
        discovery_source: item.source,
        is_open_source: isOpenSource ? true : undefined,
        also_on: item.alsoOn,
        metric_availability: item.metricAvailability,
        native_metrics: item.nativeMetrics,
      },
    });
  }

  return { candidates, skippedInvalidUrls };
}

function buildBriefSummary(
  requirements: ReturnType<typeof analyzeProjectRequirements>,
  capabilities: ExtractedCapability[],
): ProjectBrief {
  const parts: string[] = [];
  if (requirements.domain) parts.push(`Domain: ${requirements.domain}.`);
  if (requirements.project_type) parts.push(`Type: ${requirements.project_type}.`);
  if (requirements.technical_requirements.length > 0) {
    parts.push(`Detected tech: ${requirements.technical_requirements.slice(0, 6).join(', ')}.`);
  }
  if (parts.length === 0) {
    parts.push('Conservative deterministic brief derived strictly from terms in your description.');
  }

  const risks: string[] = [];
  if (requirements.is_ambiguous) {
    risks.push('Ambiguous or incomplete project description — recommendations are intentionally kept conservative.');
  }
  if (requirements.exclusions.length > 0) {
    risks.push(`Excluded terms applied: ${requirements.exclusions.join(', ')}.`);
  }

  const notes: string[] = [
    'Deterministic analysis mode: zero LLM calls, zero fabricated URLs, commands, or quality scores.',
    'Open-source projects are classified under their functional bucket (framework, library, tool, mcp, or skill) and tagged open-source.',
  ];

  return {
    summary: parts.join(' '),
    domain: requirements.domain,
    project_type: requirements.project_type,
    requirements,
    capabilities,
    requested_buckets: deriveRequestedBuckets(capabilities),
    risks,
    notes,
  };
}

/**
 * Deterministic Project Intelligence Orchestrator.
 * - Works completely offline/without any LLM or live Supabase connection via DI.
 * - Priority order: Library -> Verified Ecosystem Registry -> Live Discovery.
 * - Isolates partial failures so healthy sources still return results.
 */
export async function runDeterministicIntelligence(
  rawInput: IntelligenceInput,
  dataSources: IntelligenceDataSources = {},
  options: IntelligenceOptions = {},
): Promise<IntelligenceRunResult> {
  const parsedInput = intelligenceInputSchema.parse(rawInput);
  const preferredAgents = parsedInput.preferred_agents;
  const requirements = analyzeProjectRequirements(parsedInput);
  const capabilities =
    options.externalCapabilities && options.externalCapabilities.length > 0
      ? options.externalCapabilities
      : extractCapabilities(requirements, preferredAgents);
  const brief = buildBriefSummary(requirements, capabilities);

  // Merge validated external discovery query terms ONLY as search concepts (never unverified facts)
  const discoveryIntent =
    options.externalDiscoveryQueries && options.externalDiscoveryQueries.length > 0
      ? {
          ...requirements.base_intent,
          expandedConcepts: Array.from(
            new Set([
              ...requirements.base_intent.expandedConcepts,
              ...options.externalDiscoveryQueries.map((q) => q.query),
            ]),
          ).slice(0, 16),
        }
      : requirements.base_intent;

  const sourceStatuses: SourceRunStatus[] = [];
  const warnings: string[] = [];

  const includeDiscovery = options.includeDiscovery !== false;
  const discoveryTargets = deriveDiscoveryTargets(capabilities);
  const hasDiscoverySource =
    includeDiscovery &&
    (Boolean(dataSources.runDiscovery) ||
      (dataSources.discoveryConnectors && dataSources.discoveryConnectors.length > 0));

  const startLib = Date.now();
  const startReg = Date.now();
  const startStates = Date.now();
  const startDisc = Date.now();

  const shouldRunDiscovery =
    hasDiscoverySource &&
    (!requirements.is_ambiguous ||
      Boolean(options.externalDiscoveryQueries && options.externalDiscoveryQueries.length > 0));

  const [libSettled, regSettled, statesSettled, discSettled] = await Promise.allSettled([
    dataSources.getLibraryResources ? dataSources.getLibraryResources() : Promise.resolve([] as LibraryCandidateRecord[]),
    dataSources.getEcosystemTools ? dataSources.getEcosystemTools() : Promise.resolve([] as EcosystemToolRecord[]),
    dataSources.getUserToolStates ? dataSources.getUserToolStates() : Promise.resolve([] as UserToolStateRecord[]),
    shouldRunDiscovery
      ? dataSources.runDiscovery
        ? dataSources.runDiscovery(discoveryIntent, options.signal)
        : runMultiSourceDiscovery(discoveryIntent, dataSources.discoveryConnectors ?? [], {
            filters: {
              resourceKinds: discoveryTargets.kinds.length > 0 ? discoveryTargets.kinds : undefined,
              sources: discoveryTargets.sources.length > 0 ? discoveryTargets.sources : undefined,
            },
            signal: options.signal,
            perSourceTimeoutMs: options.perSourceTimeoutMs,
          })
      : Promise.resolve(null),
  ]);

  let libraryCandidates: RecommendationCandidate[] = [];
  if (libSettled.status === 'fulfilled') {
    const libRes = matchLibraryResources(libSettled.value, requirements, capabilities);
    libraryCandidates = libRes.candidates;
    if (libRes.skippedInvalidUrls > 0) {
      warnings.push(`Skipped ${libRes.skippedInvalidUrls} Library resource(s) with invalid public HTTP(S) URLs.`);
    }
    sourceStatuses.push({
      layer: 'library',
      source: 'devatlas_library',
      label: 'DevAtlas Library',
      status: dataSources.getLibraryResources
        ? libraryCandidates.length > 0
          ? 'ok'
          : 'empty'
        : 'skipped',
      count: libraryCandidates.length,
      latency_ms: Date.now() - startLib,
    });
  } else {
    const msg = libSettled.reason instanceof Error ? libSettled.reason.message : 'Library lookup failed.';
    warnings.push(`Library matching failed: ${msg}`);
    sourceStatuses.push({
      layer: 'library',
      source: 'devatlas_library',
      label: 'DevAtlas Library',
      status: 'error',
      count: 0,
      latency_ms: Date.now() - startLib,
      message: msg,
    });
  }

  let registryCandidates: RecommendationCandidate[] = [];
  if (regSettled.status === 'fulfilled') {
    const regRes = matchEcosystemRegistry(regSettled.value, requirements, capabilities, preferredAgents);
    registryCandidates = regRes.candidates;
    if (regRes.skippedInvalidRecords > 0) {
      warnings.push(`Skipped ${regRes.skippedInvalidRecords} malformed registry record(s) failing schema validation.`);
    }
    if (regRes.skippedInactiveRecords > 0) {
      warnings.push(`Excluded ${regRes.skippedInactiveRecords} inactive/deprecated/archived registry record(s).`);
    }
    sourceStatuses.push({
      layer: 'registry',
      source: 'ecosystem_tools',
      label: 'Verified Ecosystem Registry',
      status: dataSources.getEcosystemTools
        ? registryCandidates.length > 0
          ? 'ok'
          : 'empty'
        : 'skipped',
      count: registryCandidates.length,
      latency_ms: Date.now() - startReg,
    });
  } else {
    const msg = regSettled.reason instanceof Error ? regSettled.reason.message : 'Registry lookup failed.';
    warnings.push(`Registry matching failed: ${msg}`);
    sourceStatuses.push({
      layer: 'registry',
      source: 'ecosystem_tools',
      label: 'Verified Ecosystem Registry',
      status: 'error',
      count: 0,
      latency_ms: Date.now() - startReg,
      message: msg,
    });
  }

  let userToolStates: UserToolStateRecord[] = [];
  if (statesSettled.status === 'fulfilled') {
    userToolStates = statesSettled.value;
  } else {
    const msg = statesSettled.reason instanceof Error ? statesSettled.reason.message : 'Tool state lookup failed.';
    warnings.push(`User tool state lookup failed (availability defaults to saved/available): ${msg}`);
    sourceStatuses.push({
      layer: 'library',
      source: 'user_tool_states',
      label: 'Installed Tool States',
      status: 'error',
      count: 0,
      latency_ms: Date.now() - startStates,
      message: msg,
    });
  }

  let discoveryCandidates: RecommendationCandidate[] = [];
  if (discSettled.status === 'fulfilled' && discSettled.value !== null) {
    const discResponse = discSettled.value;
    const adapted = adaptDiscoveryItems(discResponse, capabilities);
    discoveryCandidates = adapted.candidates;
    if (adapted.skippedInvalidUrls > 0) {
      warnings.push(`Skipped ${adapted.skippedInvalidUrls} discovery item(s) with invalid public HTTP(S) URLs.`);
    }
    for (const s of discResponse.statuses) {
      sourceStatuses.push({
        layer: 'discovery',
        source: s.source,
        label: s.label,
        status: s.status,
        count: s.count,
        cached: s.cached,
        latency_ms: s.latencyMs,
        message: s.message,
      });
      if (s.status === 'error' || s.status === 'rate_limited') {
        warnings.push(`${s.label}: ${s.message ?? s.status}`);
      }
    }
  } else if (discSettled.status === 'rejected') {
    const msg = discSettled.reason instanceof Error ? discSettled.reason.message : 'Discovery orchestration failed.';
    warnings.push(`External discovery failed: ${msg}`);
    sourceStatuses.push({
      layer: 'discovery',
      source: 'multi_source_discovery',
      label: 'Multi-Source Discovery',
      status: 'error',
      count: 0,
      latency_ms: Date.now() - startDisc,
      message: msg,
    });
  } else if (requirements.is_ambiguous && hasDiscoverySource) {
    sourceStatuses.push({
      layer: 'discovery',
      source: 'multi_source_discovery',
      label: 'Multi-Source Discovery',
      status: 'skipped',
      count: 0,
      latency_ms: 0,
      message: 'Skipped live discovery because project description is too ambiguous to query reliably.',
    });
  }

  // Deduplicate enforcing Library > Registry > Discovery priority
  const deduped = deduplicateCandidates([
    ...libraryCandidates,
    ...registryCandidates,
    ...discoveryCandidates,
  ]);

  // Score relevance and quality independently, then validate every item with Zod
  const validatedItems: RecommendationItem[] = [];
  let droppedBySchema = 0;

  for (const { candidate, alsoSeenIn } of deduped) {
    const rel = computeRecommendationRelevance(candidate, requirements, capabilities, preferredAgents);
    const qual = computeRecommendationQuality(candidate);
    const state = resolveAvailabilityState(candidate, userToolStates, parsedInput.project_id ?? null);

    const item: RecommendationItem = {
      bucket: candidate.bucket,
      title: candidate.title,
      source_url: candidate.source_url,
      source_platform: candidate.source_platform,
      external_id: candidate.external_id,
      resource_id: candidate.resource_id,
      ecosystem_tool_id: candidate.ecosystem_tool_id,
      integration_mode: candidate.integration_mode,
      antigravity_mode: candidate.antigravity_mode,
      antigravity_setup: candidate.antigravity_setup,
      antigravity_command: candidate.antigravity_command,
      claude_code_mode: candidate.claude_code_mode,
      claude_code_setup: candidate.claude_code_setup,
      claude_code_command: candidate.claude_code_command,
      supported_agents: candidate.supported_agents,
      verification_level: candidate.verification_level,
      relevance_score: rel.score,
      quality_score: qual.score,
      purpose: candidate.purpose,
      relevance_reason: rel.explanation,
      compatibility_tags: candidate.compatibility_tags,
      setup_method: candidate.setup_method,
      setup_command: candidate.setup_command,
      limitations: candidate.limitations,
      metadata: {
        ...candidate.metadata,
        ...(alsoSeenIn.length > 0 ? { also_seen_in: alsoSeenIn } : {}),
      },
      user_decision: 'none',
      availability_state: state.availability_state,
      install_state: state.install_state,
      relevance_tier: rel.tier,
      relevance_breakdown: rel,
      quality_breakdown: qual,
      evidence: candidate.evidence,
      also_seen_in: alsoSeenIn,
    };

    const check = recommendationItemSchema.safeParse(item);
    if (!check.success) {
      droppedBySchema += 1;
      continue;
    }
    validatedItems.push(check.data);
  }

  if (droppedBySchema > 0) {
    warnings.push(`Dropped ${droppedBySchema} recommendation(s) failing final schema validation.`);
    sourceStatuses.push({
      layer: 'validation',
      source: 'zod_contract',
      label: 'Schema Validation',
      status: 'error',
      count: droppedBySchema,
      latency_ms: 0,
      message: `${droppedBySchema} invalid item(s) dropped.`,
    });
  }

  const ranked = rankAndFilterRecommendations(
    validatedItems,
    brief.requested_buckets,
    sourceStatuses,
    {
      minRelevanceScore: options.minRelevanceScore ?? DEFAULT_MIN_RELEVANCE_SCORE,
      bucketCaps: options.bucketCaps,
    },
  );

  return {
    project_id: parsedInput.project_id ?? null,
    idea_prompt: parsedInput.idea_prompt,
    preferred_agents: preferredAgents,
    constraints: parsedInput.constraints ?? {},
    analysis_mode: 'deterministic',
    model_id: null,
    structured_brief: brief,
    recommendations: ranked.kept,
    recommendations_by_bucket: ranked.byBucket,
    empty_categories: ranked.emptyCategories,
    source_statuses: sourceStatuses,
    warnings,
    executed_at: new Date().toISOString(),
  };
}
