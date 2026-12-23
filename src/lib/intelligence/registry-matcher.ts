import { containsDiscoveryTerm } from '@/lib/discovery/normalizer';
import { ecosystemToolRecordSchema } from './schemas';
import type {
  EcosystemToolRecord,
  ExtractedCapability,
  PreferredAgent,
  ProjectRequirements,
  RecommendationCandidate,
} from './types';

export interface RegistryMatchResult {
  candidates: RecommendationCandidate[];
  skippedInvalidRecords: number;
  skippedInactiveRecords: number;
}

/**
 * Priority 2 matcher: evaluates verified curated records from public.ecosystem_tools.
 * - Rejects malformed records (Zod validation against Phase 1 constraints).
 * - Excludes inactive, deprecated, and archived registry records.
 * - Preserves exact per-agent compatibility modes, setup prose, and verified commands verbatim.
 * - Only returns coding agents requested in `preferredAgents`.
 */
export function matchEcosystemRegistry(
  tools: EcosystemToolRecord[],
  requirements: ProjectRequirements,
  capabilities: ExtractedCapability[],
  preferredAgents: PreferredAgent[] = ['antigravity', 'claude_code'],
): RegistryMatchResult {
  const candidates: RecommendationCandidate[] = [];
  let skippedInvalidRecords = 0;
  let skippedInactiveRecords = 0;

  const preferredSet = new Set<PreferredAgent>(preferredAgents);

  for (const rawTool of tools) {
    const parsed = ecosystemToolRecordSchema.safeParse(rawTool);
    if (!parsed.success) {
      skippedInvalidRecords += 1;
      continue;
    }
    const tool = parsed.data;

    if (!tool.is_active || tool.maintenance_status === 'deprecated' || tool.maintenance_status === 'archived') {
      skippedInactiveRecords += 1;
      continue;
    }

    const searchable = `${tool.slug} ${tool.title} ${tool.description} ${tool.purpose_template} ${tool.compatibility_tags.join(' ')}`.toLowerCase();

    // Respect explicit exclusions
    if (requirements.exclusions.some((ex) => containsDiscoveryTerm(searchable, ex))) {
      continue;
    }

    // Strict coding-agent filtering: never suggest an agent excluded from preferred_agents
    if (tool.bucket === 'agent') {
      const matchesPreferred =
        (tool.slug === 'google-antigravity' && preferredSet.has('antigravity')) ||
        (tool.slug === 'claude-code' && preferredSet.has('claude_code')) ||
        tool.supported_agents.some((a) => preferredSet.has(a));
      if (!matchesPreferred) continue;
    }

    const matchedCapIds: string[] = [];
    const matchedTerms = new Set<string>();

    for (const cap of capabilities) {
      if (cap.bucket !== tool.bucket) continue;
      if (tool.bucket === 'agent') {
        const isPreferredHost =
          (tool.slug === 'google-antigravity' && preferredSet.has('antigravity')) ||
          (tool.slug === 'claude-code' && preferredSet.has('claude_code'));
        if (isPreferredHost) {
          matchedCapIds.push(cap.id);
          matchedTerms.add(tool.slug === 'google-antigravity' ? 'antigravity' : 'claude code');
        }
        continue;
      }

      const capHits = cap.match_terms.filter((t) => containsDiscoveryTerm(searchable, t));
      const hasRequired =
        cap.required_evidence_terms.length === 0 ||
        cap.required_evidence_terms.some((t) => containsDiscoveryTerm(searchable, t));
      if (capHits.length > 0 && hasRequired) {
        matchedCapIds.push(cap.id);
        for (const h of capHits) matchedTerms.add(h);
      }
    }

    // Avoid adding registry entries that match zero extracted capabilities
    if (matchedCapIds.length === 0) continue;

    // Also capture direct requirement/tech hits for explanation accuracy
    for (const reqTerm of [...requirements.technical_requirements, ...requirements.workflow_requirements]) {
      const clean = reqTerm.replace(/^agent:/, '');
      if (containsDiscoveryTerm(searchable, clean)) {
        matchedTerms.add(clean);
      }
    }

    // Check explicit antigravity SDK relevance: only surface antigravity-sdk-python if Python or Antigravity SDK asked
    if (tool.slug === 'antigravity-sdk-python') {
      const wantsPython = requirements.preferred_language?.toLowerCase() === 'python' ||
        requirements.technical_requirements.includes('python');
      const wantsProgrammaticSdk = /\bsdk\b|programmatic|orchestrat|python/i.test(requirements.raw_prompt);
      if (!wantsPython && !wantsProgrammaticSdk) continue;
    }

    const hitList = Array.from(matchedTerms);
    const isOpenSource = tool.source_platform === 'github';

    candidates.push({
      bucket: tool.bucket,
      title: tool.title,
      source_url: tool.canonical_url,
      canonical_key: `ecosystem:${tool.slug}`,
      source_platform: tool.source_platform,
      external_id: tool.external_id,
      resource_id: null,
      ecosystem_tool_id: tool.id,
      integration_mode: tool.integration_mode,
      antigravity_mode: tool.antigravity_mode,
      antigravity_setup: tool.antigravity_setup,
      antigravity_command: tool.antigravity_command,
      claude_code_mode: tool.claude_code_mode,
      claude_code_setup: tool.claude_code_setup,
      claude_code_command: tool.claude_code_command,
      supported_agents: [...tool.supported_agents],
      verification_level: 'registry_verified',
      purpose: tool.purpose_template,
      compatibility_tags: Array.from(
        new Set([
          ...tool.compatibility_tags,
          ...(isOpenSource ? ['open-source'] : []),
        ]),
      ),
      setup_method: tool.setup_method,
      setup_command: tool.setup_command,
      limitations: tool.limitations,
      description: tool.description,
      readme_or_prose: `${tool.description} ${tool.purpose_template}`,
      has_documentation: true,
      updated_at: tool.verified_at,
      published_at: null,
      verified_at: tool.verified_at,
      maintenance_status: tool.maintenance_status,
      native_metrics: {},
      resource_type: tool.bucket === 'agent' ? 'ai_tool' : tool.bucket === 'library' ? 'framework' : tool.bucket,
      is_open_source: isOpenSource ? true : null,
      doi: null,
      evidence: [
        {
          source: 'registry_verified',
          snippet: tool.verification_source,
          source_url: tool.evidence_url,
          verified_at: tool.verified_at,
          matched_terms: hitList.slice(0, 6),
        },
      ],
      matched_capability_ids: matchedCapIds,
      matched_terms: hitList,
      metadata: {
        origin: 'registry',
        ecosystem_slug: tool.slug,
        registry_version: tool.registry_version,
        evidence_url: tool.evidence_url,
        verification_source: tool.verification_source,
        is_open_source: isOpenSource ? true : undefined,
      },
    });
  }

  return { candidates, skippedInvalidRecords, skippedInactiveRecords };
}
