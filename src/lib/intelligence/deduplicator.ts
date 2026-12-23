import { normalizeDoi } from '@/lib/text';
import { normalizeUrl } from '@/lib/url';
import { isValidPublicHttpUrl } from './schemas';
import type {
  InstallState,
  RecommendationCandidate,
  ResolvedAvailabilityState,
  UserToolStateRecord,
  VerificationLevel,
} from './types';

const LAYER_PRIORITY: Record<VerificationLevel, number> = {
  user_library: 3,
  registry_verified: 2,
  live_api_verified: 1,
};

export interface DeduplicatedCandidate {
  candidate: RecommendationCandidate;
  alsoSeenIn: string[];
}

function mergeCandidates(
  primary: RecommendationCandidate,
  secondary: RecommendationCandidate,
  alsoSeenIn: Set<string>,
): RecommendationCandidate {
  alsoSeenIn.add(secondary.verification_level);
  if (secondary.source_platform !== primary.source_platform) {
    alsoSeenIn.add(secondary.source_platform);
  }
  alsoSeenIn.delete(primary.verification_level);

  // If primary is from Library and secondary is from verified Registry, enrich
  // with verified registry compatibility/setup/command data while keeping Library ownership.
  const secondaryIsRegistry = secondary.verification_level === 'registry_verified';
  const primaryIsRegistry = primary.verification_level === 'registry_verified';
  const registryDonor = primaryIsRegistry ? primary : secondaryIsRegistry ? secondary : null;

  return {
    ...primary,
    resource_id: primary.resource_id ?? secondary.resource_id,
    ecosystem_tool_id: primary.ecosystem_tool_id ?? secondary.ecosystem_tool_id,
    integration_mode: registryDonor ? registryDonor.integration_mode : primary.integration_mode,
    antigravity_mode: registryDonor ? registryDonor.antigravity_mode : primary.antigravity_mode,
    antigravity_setup: registryDonor ? registryDonor.antigravity_setup : (primary.antigravity_setup ?? secondary.antigravity_setup),
    antigravity_command: registryDonor ? registryDonor.antigravity_command : (primary.antigravity_command ?? secondary.antigravity_command),
    claude_code_mode: registryDonor ? registryDonor.claude_code_mode : primary.claude_code_mode,
    claude_code_setup: registryDonor ? registryDonor.claude_code_setup : (primary.claude_code_setup ?? secondary.claude_code_setup),
    claude_code_command: registryDonor ? registryDonor.claude_code_command : (primary.claude_code_command ?? secondary.claude_code_command),
    supported_agents: registryDonor ? registryDonor.supported_agents : primary.supported_agents,
    setup_method: registryDonor ? registryDonor.setup_method : primary.setup_method,
    setup_command: registryDonor ? registryDonor.setup_command : (primary.setup_command ?? secondary.setup_command),
    limitations: registryDonor ? registryDonor.limitations : primary.limitations,
    description: primary.description || secondary.description,
    readme_or_prose: primary.readme_or_prose || secondary.readme_or_prose,
    has_documentation: primary.has_documentation ?? secondary.has_documentation,
    updated_at: primary.updated_at ?? secondary.updated_at,
    published_at: primary.published_at ?? secondary.published_at,
    verified_at: registryDonor?.verified_at ?? primary.verified_at ?? secondary.verified_at,
    maintenance_status: registryDonor?.maintenance_status ?? primary.maintenance_status ?? secondary.maintenance_status,
    compatibility_tags: Array.from(new Set([...primary.compatibility_tags, ...secondary.compatibility_tags])),
    matched_capability_ids: Array.from(
      new Set([...primary.matched_capability_ids, ...secondary.matched_capability_ids]),
    ),
    matched_terms: Array.from(new Set([...primary.matched_terms, ...secondary.matched_terms])),
    evidence: [...primary.evidence, ...secondary.evidence],
    precomputed_quality: primary.precomputed_quality ?? secondary.precomputed_quality,
    metadata: {
      ...secondary.metadata,
      ...primary.metadata,
      ...(secondary.metadata.ecosystem_slug ? { ecosystem_slug: secondary.metadata.ecosystem_slug } : {}),
    },
  };
}

/**
 * Deduplicate recommendations enforcing Library > Registry > Live Discovery priority.
 * Keys checked:
 *  1. Normalized DOI (for research papers)
 *  2. canonical_key (e.g. ecosystem:<slug> or normalized URL)
 *  3. (source_platform, external_id) preserving case sensitivity
 *  4. Normalized URL (without colliding distinct same-source external_ids)
 */
export function deduplicateCandidates(items: RecommendationCandidate[]): DeduplicatedCandidate[] {
  const ordered = [...items].sort(
    (a, b) => LAYER_PRIORITY[b.verification_level] - LAYER_PRIORITY[a.verification_level],
  );

  const entries: { candidate: RecommendationCandidate; alsoSeenIn: Set<string> }[] = [];
  const doiIdx = new Map<string, number>();
  const keyIdx = new Map<string, number>();
  const identityIdx = new Map<string, number>();
  const urlIdx = new Map<string, number>();

  for (const item of ordered) {
    if (!isValidPublicHttpUrl(item.source_url)) continue;

    const normDoi = item.bucket === 'paper' ? normalizeDoi(item.doi ?? item.native_metrics.doi) : null;
    const normUrl = normalizeUrl(item.source_url);
    const idKey = item.external_id ? `${item.source_platform}\0${item.external_id}` : null;

    let matchIdx: number | undefined;
    if (normDoi && doiIdx.has(normDoi)) {
      matchIdx = doiIdx.get(normDoi);
    } else if (keyIdx.has(item.canonical_key)) {
      matchIdx = keyIdx.get(item.canonical_key);
    } else if (idKey && identityIdx.has(idKey)) {
      matchIdx = identityIdx.get(idKey);
    } else if (urlIdx.has(normUrl)) {
      const candidateIdx = urlIdx.get(normUrl)!;
      const existing = entries[candidateIdx].candidate;
      const sameSourceDistinctId =
        existing.source_platform === item.source_platform &&
        existing.external_id !== null &&
        item.external_id !== null &&
        existing.external_id !== item.external_id;
      if (!sameSourceDistinctId) {
        matchIdx = candidateIdx;
      }
    }

    if (matchIdx !== undefined) {
      const slot = entries[matchIdx];
      slot.candidate = mergeCandidates(slot.candidate, item, slot.alsoSeenIn);
      // Register additional lookup keys so future duplicates collapse into this slot
      if (normDoi) doiIdx.set(normDoi, matchIdx);
      if (!keyIdx.has(item.canonical_key)) keyIdx.set(item.canonical_key, matchIdx);
      if (idKey && !identityIdx.has(idKey)) identityIdx.set(idKey, matchIdx);
      if (!urlIdx.has(normUrl)) urlIdx.set(normUrl, matchIdx);
      continue;
    }

    const idx = entries.length;
    entries.push({ candidate: item, alsoSeenIn: new Set<string>() });
    if (normDoi) doiIdx.set(normDoi, idx);
    keyIdx.set(item.canonical_key, idx);
    if (idKey) identityIdx.set(idKey, idx);
    if (!urlIdx.has(normUrl)) urlIdx.set(normUrl, idx);
  }

  return entries.map((e) => ({
    candidate: e.candidate,
    alsoSeenIn: Array.from(e.alsoSeenIn),
  }));
}

/**
 * Resolve availability state using strict precedence:
 *   installed (user-attested) > saved (in Library) > available.
 * Project-scoped tool states take priority over global states when projectId matches.
 */
export function resolveAvailabilityState(
  candidate: RecommendationCandidate,
  userToolStates: UserToolStateRecord[],
  projectId?: string | null,
): { availability_state: ResolvedAvailabilityState; install_state: InstallState | null } {
  const normUrl = (() => {
    try {
      return normalizeUrl(candidate.source_url);
    } catch {
      return candidate.canonical_key;
    }
  })();

  const matches = userToolStates.filter((s) => {
    if (candidate.ecosystem_tool_id && s.ecosystem_tool_id === candidate.ecosystem_tool_id) return true;
    if (candidate.resource_id && s.resource_id === candidate.resource_id) return true;
    if (s.canonical_key === candidate.canonical_key || s.canonical_key === normUrl) return true;
    return false;
  });

  const projectMatch = projectId
    ? matches.find((m) => m.install_scope === 'project' && m.project_id === projectId)
    : undefined;
  const globalMatch = matches.find((m) => m.install_scope === 'global' && m.project_id === null);
  const chosen = projectMatch ?? globalMatch ?? null;

  if (chosen?.install_state === 'installed') {
    return { availability_state: 'installed', install_state: 'installed' };
  }
  if (candidate.resource_id) {
    return {
      availability_state: 'saved',
      install_state: chosen?.install_state ?? null,
    };
  }
  return {
    availability_state: 'available',
    install_state: chosen?.install_state ?? null,
  };
}
