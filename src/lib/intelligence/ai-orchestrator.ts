import {
  buildDeterministicFallbackAnalysis,
  invokeProjectAnalysis,
  type ProjectAnalysisClientDeps,
} from './ai-client';
import { extractCapabilities } from './capability-extractor';
import { runDeterministicIntelligence } from './orchestrator';
import { analyzeProjectRequirements } from './requirement-analyzer';
import {
  intelligenceInputSchema,
  isMeaningfulSearchQuery,
  normalizeAiProjectAnalysis,
  projectAnalysisResponseSchema,
} from './schemas';
import {
  toDbAnalysisMode,
  type AiProjectAnalysis,
  type AnalyzedCapability,
  type DiscoverySearchQuery,
  type ExtractedCapability,
  type IntegratedIntelligenceResult,
  type IntelligenceDataSources,
  type IntelligenceInput,
  type IntelligenceOptions,
  type ProjectAnalysisResponse,
} from './types';

export interface IntegratedIntelligenceOptions extends Omit<IntelligenceOptions, 'externalCapabilities' | 'externalDiscoveryQueries'> {
  aiClient?: ProjectAnalysisClientDeps;
  /** Optional DI override for unit testing the Gemini -> Phase 2 bridge cleanly */
  analyzeProject?: (input: IntelligenceInput) => Promise<ProjectAnalysisResponse>;
  /** Skip remote Gemini call and run deterministic analysis explicitly */
  skipAi?: boolean;
}

function convertAiCapabilitiesToPhase2(
  aiCapabilities: AnalyzedCapability[],
  queries: DiscoverySearchQuery[],
): ExtractedCapability[] {
  return aiCapabilities.map((cap) => {
    const matchingQuery = queries.find((q) => q.bucket === cap.bucket && isMeaningfulSearchQuery(q.query));
    return {
      id: cap.id,
      label: cap.label,
      bucket: cap.bucket,
      priority: cap.priority,
      match_terms: cap.match_terms,
      required_evidence_terms: cap.required_evidence_terms,
      reason: cap.reason,
      origin: cap.origin === 'user_provided' ? 'explicit' : 'inferred_from_intent',
      suggested_query: matchingQuery?.query ?? null,
      target_discovery_kinds: matchingQuery?.target_discovery_kinds ?? [],
      target_discovery_sources: matchingQuery?.target_discovery_sources ?? [],
    };
  });
}

/**
 * Full Phase 3 -> Phase 2 Bridge:
 *   1. Validates user input.
 *   2. Runs Gemini analysis via the authenticated Edge Function (or falls back).
 *   3. Validates/normalizes AI output strictly — never trusts AI URLs, commands,
 *      versions, ratings, or compatibility claims as verified evidence.
 *   4. Feeds validated capabilities & discovery queries into `runDeterministicIntelligence()`.
 *   5. Preserves Library-first matching, verified registry enrichment, live discovery,
 *      deduplication, independent relevance & quality scoring, and provenance.
 */
export async function runProjectIntelligenceWithAi(
  rawInput: IntelligenceInput,
  dataSources: IntelligenceDataSources = {},
  options: IntegratedIntelligenceOptions = {},
): Promise<IntegratedIntelligenceResult> {
  const parsedInput = intelligenceInputSchema.parse(rawInput);

  let analysisResponse: ProjectAnalysisResponse;
  if (options.skipAi) {
    analysisResponse = {
      analysis_mode: 'deterministic_fallback',
      model_id: null,
      analysis: null,
      fallback_reason: 'missing_config',
      message: 'AI analysis skipped; ran deterministic analyzer directly.',
      analyzed_at: new Date().toISOString(),
    };
  } else if (options.analyzeProject) {
    try {
      const candidate = await options.analyzeProject(parsedInput);
      const checked = projectAnalysisResponseSchema.safeParse(candidate);
      if (!checked.success) {
        analysisResponse = {
          analysis_mode: 'deterministic_fallback',
          model_id: null,
          analysis: null,
          fallback_reason: 'schema_invalid',
          message: 'AI analysis payload failed schema validation; using deterministic fallback.',
          analyzed_at: new Date().toISOString(),
        };
      } else if (checked.data.analysis_mode === 'gemini' && checked.data.analysis) {
        analysisResponse = {
          ...checked.data,
          analysis: normalizeAiProjectAnalysis(checked.data.analysis),
        };
      } else {
        analysisResponse = {
          ...checked.data,
          model_id: null,
          analysis: null,
        };
      }
    } catch (err) {
      analysisResponse = {
        analysis_mode: 'deterministic_fallback',
        model_id: null,
        analysis: null,
        fallback_reason: err instanceof Error && err.name === 'AbortError' ? 'timeout' : 'provider_error',
        message: err instanceof Error ? err.message : 'AI analysis failed; using deterministic fallback.',
        analyzed_at: new Date().toISOString(),
      };
    }
  } else {
    analysisResponse = await invokeProjectAnalysis(parsedInput, options.aiClient);
  }

  let effectiveAnalysis: AiProjectAnalysis;
  let phase2Capabilities: ExtractedCapability[] | undefined;
  let discoveryQueriesUsed: DiscoverySearchQuery[] = [];

  if (analysisResponse.analysis_mode === 'gemini' && analysisResponse.analysis) {
    effectiveAnalysis = analysisResponse.analysis;
    discoveryQueriesUsed = effectiveAnalysis.discovery_queries.filter((q) =>
      isMeaningfulSearchQuery(q.query),
    );

    const convertedAiCaps = convertAiCapabilitiesToPhase2(
      effectiveAnalysis.required_capabilities,
      discoveryQueriesUsed,
    );

    // Ensure preferred coding-agent host matching remains available without inventing other requirements
    const baselineReqs = analyzeProjectRequirements(parsedInput);
    const baselineCaps = extractCapabilities(baselineReqs, parsedInput.preferred_agents);
    const agentHostCap = baselineCaps.find((c) => c.bucket === 'agent');
    const hasAgentCap = convertedAiCaps.some((c) => c.bucket === 'agent');

    phase2Capabilities = [
      ...convertedAiCaps,
      ...(!hasAgentCap && agentHostCap ? [agentHostCap] : []),
    ];
  } else {
    effectiveAnalysis = buildDeterministicFallbackAnalysis(parsedInput);
    discoveryQueriesUsed = effectiveAnalysis.discovery_queries;
  }

  const deterministicResult = await runDeterministicIntelligence(parsedInput, dataSources, {
    signal: options.signal,
    perSourceTimeoutMs: options.perSourceTimeoutMs,
    minRelevanceScore: options.minRelevanceScore,
    includeDiscovery: options.includeDiscovery,
    bucketCaps: options.bucketCaps,
    externalCapabilities: phase2Capabilities,
    externalDiscoveryQueries:
      analysisResponse.analysis_mode === 'gemini' ? discoveryQueriesUsed : undefined,
  });

  const extraWarnings: string[] = [];
  if (analysisResponse.analysis_mode === 'deterministic_fallback') {
    extraWarnings.push(
      `Gemini analysis unavailable (${analysisResponse.fallback_reason ?? 'unknown'}); fell back to deterministic analyzer.`,
    );
  }

  return {
    ...deterministicResult,
    analysis_mode: analysisResponse.analysis_mode,
    db_analysis_mode: toDbAnalysisMode(analysisResponse.analysis_mode),
    model_id: analysisResponse.analysis_mode === 'gemini' ? analysisResponse.model_id : null,
    fallback_reason: analysisResponse.fallback_reason,
    ai_analysis: effectiveAnalysis,
    discovery_queries_used: discoveryQueriesUsed,
    warnings: [...extraWarnings, ...deterministicResult.warnings],
    structured_brief: {
      ...deterministicResult.structured_brief,
      summary:
        analysisResponse.analysis_mode === 'gemini'
          ? effectiveAnalysis.project_summary
          : deterministicResult.structured_brief.summary,
      notes:
        analysisResponse.analysis_mode === 'gemini'
          ? [
              `AI analysis mode: gemini (${analysisResponse.model_id ?? 'gemini-2.5-flash'}). AI output generates requirements and discovery intent only — never verified URLs, commands, or quality scores.`,
              ...deterministicResult.structured_brief.notes.filter(
                (n) => !n.startsWith('Deterministic analysis mode:'),
              ),
            ]
          : [
              `Fallback mode: deterministic_fallback (${analysisResponse.fallback_reason ?? 'unavailable'}).`,
              ...deterministicResult.structured_brief.notes,
            ],
    },
  };
}
