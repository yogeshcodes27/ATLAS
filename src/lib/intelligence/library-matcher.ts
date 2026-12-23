import { containsDiscoveryTerm, extractEvidenceSnippet } from '@/lib/discovery/normalizer';
import { normalizeDoi } from '@/lib/text';
import { normalizeUrl } from '@/lib/url';
import type { ResourceType } from '@/types/database';
import { deriveSupportedAgents, isValidPublicHttpUrl } from './schemas';
import type {
  AntigravityMode,
  ClaudeCodeMode,
  EvidenceRecord,
  ExtractedCapability,
  IntegrationMode,
  IntelligenceBucket,
  LibraryCandidateRecord,
  ProjectRequirements,
  RecommendationCandidate,
} from './types';

function mapLibraryBucket(resource: LibraryCandidateRecord): IntelligenceBucket {
  const prose = `${resource.title} ${resource.description ?? ''} ${(resource.tags ?? []).join(' ')} ${(resource.category_slugs ?? []).join(' ')} ${(resource.readme_content ?? '').slice(0, 1800)}`.toLowerCase();

  switch (resource.resource_type) {
    case 'mcp':
      return 'mcp';
    case 'skill':
      return 'skill';
    case 'dataset':
      return 'dataset';
    case 'paper':
      return 'paper';
    case 'docs':
    case 'tutorial':
    case 'article':
    case 'discussion':
      return 'docs';
    case 'ai_tool':
      if (/\bcoding\s+agent\b|\bantigravity\b|\bclaude\s*code\b/i.test(prose)) {
        return 'agent';
      }
      return 'tool';
    case 'ui_design':
      return 'library';
    case 'framework':
      if (/\bsdk\b|\bpackage\b|\blibrary\b|\butility\b|\bvalidator\b/i.test(prose) && !/\bapplication\s+framework\b|\bfull[- ]?stack\s+framework\b/i.test(prose)) {
        return 'library';
      }
      return 'framework';
    case 'tool':
    case 'model':
    case 'space':
      return 'tool';
    case 'repo':
    case 'opensource':
    case 'other':
    default: {
      if (containsDiscoveryTerm(prose, 'mcp server') || containsDiscoveryTerm(prose, 'model context protocol')) return 'mcp';
      if (containsDiscoveryTerm(prose, 'agent skill') || containsDiscoveryTerm(prose, 'skill.md')) return 'skill';
      if (containsDiscoveryTerm(prose, 'dataset') || containsDiscoveryTerm(prose, 'benchmark suite')) return 'dataset';
      if (containsDiscoveryTerm(prose, 'framework')) return 'framework';
      if (containsDiscoveryTerm(prose, 'sdk') || containsDiscoveryTerm(prose, 'library')) return 'library';
      return 'tool';
    }
  }
}

function inferEvidenceBasedAgentCompatibility(
  resource: LibraryCandidateRecord,
  bucket: IntelligenceBucket,
): {
  integration_mode: IntegrationMode;
  antigravity_mode: AntigravityMode;
  antigravity_setup: string | null;
  claude_code_mode: ClaudeCodeMode;
  claude_code_setup: string | null;
} {
  const prose = `${resource.title} ${resource.description ?? ''} ${(resource.tags ?? []).join(' ')} ${(resource.readme_content ?? '').slice(0, 6000)}`.toLowerCase();

  if (bucket === 'paper' || bucket === 'docs') {
    const mentionsAg = containsDiscoveryTerm(prose, 'antigravity');
    const mentionsCc = containsDiscoveryTerm(prose, 'claude code') || containsDiscoveryTerm(prose, 'claude-code');
    return {
      integration_mode: 'reference_only',
      antigravity_mode: mentionsAg ? 'reference_only' : 'not_applicable',
      antigravity_setup: mentionsAg ? 'Consult saved reference documentation; no installation required.' : null,
      claude_code_mode: mentionsCc ? 'reference_only' : 'not_applicable',
      claude_code_setup: mentionsCc ? 'Consult saved reference documentation; no installation required.' : null,
    };
  }

  if (bucket === 'mcp') {
    // Only claim generic MCP config when README/metadata actually evidences MCP server usage
    const hasMcpEvidence =
      containsDiscoveryTerm(prose, 'mcp') || containsDiscoveryTerm(prose, 'model context protocol');
    return {
      integration_mode: 'manual_install',
      antigravity_mode: hasMcpEvidence ? 'generic_mcp' : 'adaptation_required',
      antigravity_setup: hasMcpEvidence
        ? 'Evidenced as MCP-compatible in your saved Library metadata/README. Review upstream docs before adding to mcp_config.json.'
        : 'Saved under MCP, but protocol evidence was not found in cached metadata. Inspect repository docs before configuring.',
      claude_code_mode: hasMcpEvidence ? 'generic_mcp' : 'adaptation_required',
      claude_code_setup: hasMcpEvidence
        ? 'Evidenced as MCP-compatible in your saved Library metadata/README. Review upstream docs before registering with Claude Code.'
        : 'Saved under MCP, but protocol evidence was not found in cached metadata. Inspect repository docs before configuring.',
    };
  }

  if (bucket === 'skill') {
    const mentionsClaude = containsDiscoveryTerm(prose, 'claude') || containsDiscoveryTerm(prose, '.claude-plugin');
    const mentionsAg = containsDiscoveryTerm(prose, 'antigravity');
    return {
      integration_mode: mentionsAg && mentionsClaude ? 'manual_install' : 'adaptation_required',
      antigravity_mode: mentionsAg ? 'manual_install' : 'adaptation_required',
      antigravity_setup: mentionsAg
        ? 'Mentions Antigravity in your saved metadata/README; verify skill layout before copying.'
        : 'No explicit Antigravity support evidence in cached metadata; review SKILL.md for host-specific tool assumptions.',
      claude_code_mode: mentionsClaude ? 'manual_install' : 'adaptation_required',
      claude_code_setup: mentionsClaude
        ? 'Mentions Claude in your saved metadata/README; verify plugin or SKILL.md setup instructions upstream.'
        : 'No explicit Claude Code support evidence in cached metadata; inspect repository docs before installing.',
    };
  }

  return {
    integration_mode: 'manual_install',
    antigravity_mode: 'not_applicable',
    antigravity_setup: null,
    claude_code_mode: 'not_applicable',
    claude_code_setup: null,
  };
}

function buildLibraryNativeMetrics(resource: LibraryCandidateRecord) {
  const m = resource.source_metadata ?? {};
  return {
    repoId: typeof m.repo_id === 'number' ? m.repo_id : null,
    owner: m.owner ?? null,
    fullName: m.full_name ?? null,
    stars: typeof m.stars === 'number' ? m.stars : null,
    forks: typeof m.forks === 'number' ? m.forks : null,
    openIssues: typeof m.open_issues === 'number' ? m.open_issues : null,
    archived: typeof m.archived === 'boolean' ? m.archived : null,
    language: m.language ?? null,
    defaultBranch: m.default_branch ?? null,
    hfKind: m.hf_kind,
    downloads: typeof m.downloads === 'number' ? m.downloads : null,
    likes: typeof m.likes === 'number' ? m.likes : null,
    pipelineTag: m.pipeline_tag ?? null,
    libraryName: m.library_name ?? null,
    citations: typeof m.citations === 'number' ? m.citations : null,
    doi: m.doi ?? null,
    venue: m.venue ?? null,
    isOpenAccess: typeof m.is_open_access === 'boolean' ? m.is_open_access : null,
    authors: Array.isArray(m.authors) ? m.authors : undefined,
    site: m.site ?? null,
    score: typeof m.score === 'number' ? m.score : null,
    answerCount: typeof m.answer_count === 'number' ? m.answer_count : null,
    isAnswered: typeof m.is_answered === 'boolean' ? m.is_answered : null,
    acceptedAnswerId: typeof m.accepted_answer_id === 'number' ? m.accepted_answer_id : null,
    viewCount: typeof m.view_count === 'number' ? m.view_count : null,
    votesCount: typeof m.votes_count === 'number' ? m.votes_count : null,
    commentsCount: typeof m.comments_count === 'number' ? m.comments_count : null,
    tagline: m.tagline ?? null,
  };
}

export interface LibraryMatchResult {
  candidates: RecommendationCandidate[];
  skippedInvalidUrls: number;
}

/**
 * Priority 1 matcher: searches the user's saved DevAtlas Library first.
 * Never invents URLs, commands, ratings, or unsupported agent claims.
 */
export function matchLibraryResources(
  resources: LibraryCandidateRecord[],
  requirements: ProjectRequirements,
  capabilities: ExtractedCapability[],
): LibraryMatchResult {
  const candidates: RecommendationCandidate[] = [];
  let skippedInvalidUrls = 0;

  const allReqTerms = Array.from(
    new Set([
      ...requirements.searchable_keywords,
      ...requirements.technical_requirements,
      ...requirements.required_capabilities,
      ...requirements.base_intent.coreTerms,
    ]),
  ).filter((t) => t.length >= 2);

  for (const resource of resources) {
    if (resource.status === 'archived') continue;
    if (!isValidPublicHttpUrl(resource.url)) {
      skippedInvalidUrls += 1;
      continue;
    }

    const prose = resource.readme_content ?? resource.source_content_text ?? null;
    const topics = [
      ...(resource.tags ?? []),
      ...(resource.category_slugs ?? []),
      ...(resource.source_metadata?.topics ?? []),
    ];
    const searchable = `${resource.title} ${resource.description ?? ''} ${topics.join(' ')} ${(prose ?? '').slice(0, 12000)}`.toLowerCase();

    // Respect explicit exclusions strictly
    if (requirements.exclusions.some((ex) => containsDiscoveryTerm(searchable, ex))) {
      continue;
    }

    const bucket = mapLibraryBucket(resource);
    const matchedCapIds: string[] = [];
    const matchedTerms = new Set<string>();

    for (const cap of capabilities) {
      if (cap.bucket !== bucket && !(bucket === 'library' && cap.bucket === 'framework') && !(bucket === 'framework' && cap.bucket === 'library')) {
        continue;
      }
      const capHits = cap.match_terms.filter((t) => containsDiscoveryTerm(searchable, t));
      const hasRequiredEvidence =
        cap.required_evidence_terms.length === 0 ||
        cap.required_evidence_terms.some((t) => containsDiscoveryTerm(searchable, t));
      if (capHits.length > 0 && hasRequiredEvidence) {
        matchedCapIds.push(cap.id);
        for (const h of capHits) matchedTerms.add(h);
      }
    }

    const reqTermHits = allReqTerms.filter((t) => containsDiscoveryTerm(searchable, t));
    for (const h of reqTermHits) matchedTerms.add(h);

    // Require genuine term or capability overlap before admitting a Library candidate
    if (matchedCapIds.length === 0 && reqTermHits.length === 0) {
      continue;
    }

    const agentCompat = inferEvidenceBasedAgentCompatibility(resource, bucket);
    const supportedAgents = deriveSupportedAgents(
      agentCompat.antigravity_mode,
      agentCompat.claude_code_mode,
    );

    const evidence: EvidenceRecord[] = [];
    const hitList = Array.from(matchedTerms);
    const snippetSource = prose || resource.description;
    const snippet = extractEvidenceSnippet(snippetSource, hitList);

    if (resource.readme_content) {
      evidence.push({
        source: 'library_readme',
        snippet,
        source_url: resource.url,
        verified_at: resource.readme_fetched_at ?? resource.source_verified_at ?? null,
        matched_terms: hitList.slice(0, 6),
      });
    } else if (resource.source_content_text) {
      evidence.push({
        source: 'library_content',
        snippet,
        source_url: resource.url,
        verified_at: resource.source_verified_at ?? null,
        matched_terms: hitList.slice(0, 6),
      });
    } else {
      evidence.push({
        source: 'library_metadata',
        snippet,
        source_url: resource.url,
        verified_at: resource.source_verified_at ?? null,
        matched_terms: hitList.slice(0, 6),
      });
    }

    const isOpenSource =
      resource.resource_type === 'opensource' ||
      resource.source_platform === 'github' ||
      Boolean(resource.source_metadata?.license);
    const compatTags = Array.from(
      new Set([
        ...(resource.source_metadata?.language ? [resource.source_metadata.language.toLowerCase()] : []),
        ...topics.map((t) => t.toLowerCase()).slice(0, 6),
        ...(isOpenSource ? ['open-source'] : []),
      ]),
    );

    const doi = bucket === 'paper' ? normalizeDoi(resource.source_metadata?.doi) : null;
    const canonicalKey = normalizeUrl(resource.url);
    const resourceType: ResourceType = resource.resource_type;

    candidates.push({
      bucket,
      title: resource.title,
      source_url: resource.url,
      canonical_key: canonicalKey,
      source_platform: resource.source_platform,
      external_id: resource.external_id,
      resource_id: resource.id,
      ecosystem_tool_id: null,
      integration_mode: agentCompat.integration_mode,
      antigravity_mode: agentCompat.antigravity_mode,
      antigravity_setup: agentCompat.antigravity_setup,
      antigravity_command: null,
      claude_code_mode: agentCompat.claude_code_mode,
      claude_code_setup: agentCompat.claude_code_setup,
      claude_code_command: null,
      supported_agents: supportedAgents,
      verification_level: 'user_library',
      purpose:
        resource.description?.trim() ||
        `Already saved in your DevAtlas Library and overlaps with ${hitList.slice(0, 3).join(', ')}.`,
      compatibility_tags: compatTags,
      setup_method:
        agentCompat.integration_mode === 'reference_only'
          ? 'Open the saved reference from your Library; no installation required.'
          : 'Already saved in your Library. Review upstream README or documentation for exact setup commands.',
      setup_command: null,
      limitations: resource.readme_content || resource.source_content_text
        ? 'Matched against your saved Library copy; verify upstream updates, license, and runtime requirements before adopting.'
        : 'Limited cached metadata (no README or abstract cached). Refresh metadata before relying on setup details.',
      description: resource.description,
      readme_or_prose: prose,
      has_documentation: resource.readme_content ? true : resource.source_content_text ? true : null,
      updated_at: resource.source_metadata?.pushed_at ?? resource.updated_at ?? null,
      published_at: resource.source_metadata?.published_at ?? resource.created_at ?? null,
      verified_at: resource.source_verified_at ?? resource.readme_fetched_at ?? null,
      maintenance_status:
        resource.source_metadata?.archived === true
          ? 'archived'
          : resource.source_metadata?.archived === false
            ? 'active'
            : null,
      native_metrics: buildLibraryNativeMetrics(resource),
      resource_type: resourceType,
      is_open_source: isOpenSource ? true : null,
      doi,
      evidence,
      matched_capability_ids: matchedCapIds,
      matched_terms: hitList,
      metadata: {
        origin: 'library',
        library_status: resource.status,
        resource_type: resourceType,
        is_open_source: isOpenSource ? true : undefined,
        is_pinned: Boolean(resource.is_pinned),
        is_bookmarked: Boolean(resource.is_bookmarked),
      },
    });
  }

  return { candidates, skippedInvalidUrls };
}
