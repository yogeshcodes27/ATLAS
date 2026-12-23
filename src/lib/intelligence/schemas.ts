import { z } from 'zod';
import { isSafeHttpUrl } from '@/lib/url';
import type { AntigravityMode, ClaudeCodeMode, PreferredAgent } from './types';

export const INTELLIGENCE_BUCKETS = [
  'agent',
  'mcp',
  'skill',
  'framework',
  'library',
  'tool',
  'dataset',
  'paper',
  'docs',
] as const;

export const INTEGRATION_MODES = [
  'native',
  'manual_install',
  'adaptation_required',
  'reference_only',
] as const;

export const ANTIGRAVITY_MODES = [
  'native_host',
  'native_marketplace',
  'generic_mcp',
  'manual_install',
  'adaptation_required',
  'reference_only',
  'not_applicable',
  'not_supported',
] as const;

export const CLAUDE_CODE_MODES = [
  'native_host',
  'native_plugin',
  'generic_mcp',
  'manual_install',
  'adaptation_required',
  'reference_only',
  'not_applicable',
  'not_supported',
] as const;

export const PREFERRED_AGENTS = ['antigravity', 'claude_code'] as const;

export const VERIFICATION_LEVELS = [
  'registry_verified',
  'live_api_verified',
  'user_library',
] as const;

export const MAINTENANCE_STATUSES = [
  'active',
  'reference',
  'deprecated',
  'archived',
] as const;

export const INSTALL_STATES = ['installed', 'evaluating', 'not_installed'] as const;
export const INSTALL_SCOPES = ['global', 'project'] as const;
export const RECOMMENDATION_DECISIONS = ['none', 'saved', 'linked', 'dismissed'] as const;

const DISALLOWED_RAW_URL_CHARS_RE = /[\s\u0000-\u001f\u007f<>"{}|\\^`]/;
const DNS_HOST_RE = /^([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+([A-Za-z]{2,63}|xn--[A-Za-z0-9]([A-Za-z0-9-]{0,57}[A-Za-z0-9])?)$/;
const STRICT_PORT_RE = /^[1-9][0-9]{0,4}$/;
const PLACEHOLDER_COMMAND_RE = /<[^>\s]+>|YOUR_[A-Z0-9_]+|\/path\/to\/|\/real\/allowed\/dir/i;
const SOURCE_PLATFORM_RE = /^[a-z][a-z0-9_-]{0,31}$/;
const SLUG_RE = /^[a-z0-9][a-z0-9_-]{1,63}$/;

/**
 * Syntactic HTTP(S) URL validator matching Phase 1 public.is_valid_http_url(text)
 * using native `new URL()` as an additional parser check.
 *
 * IMPORTANT: Syntactic validation ONLY — NOT complete SSRF protection.
 * Server-side fetchers must still resolve DNS to block private/loopback/
 * link-local/reserved IPs, revalidate redirects, and enforce timeouts and size limits.
 */
export function isValidPublicHttpUrl(raw: string | null | undefined): boolean {
  if (typeof raw !== 'string') return false;
  if (raw.length === 0 || raw.length > 2048) return false;
  if (DISALLOWED_RAW_URL_CHARS_RE.test(raw)) return false;
  if (!raw.startsWith('http://') && !raw.startsWith('https://')) return false;
  if (!isSafeHttpUrl(raw)) return false;

  const authorityMatch = /^https?:\/\/([^/?#]+)/.exec(raw);
  if (!authorityMatch || !authorityMatch[1]) return false;
  const rawAuthority = authorityMatch[1];
  if (rawAuthority.includes('@')) return false;

  if (rawAuthority.includes(':')) {
    const colonIdx = rawAuthority.indexOf(':');
    const portPart = rawAuthority.slice(colonIdx + 1);
    if (!STRICT_PORT_RE.test(portPart)) return false;
    const portNum = Number(portPart);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) return false;
    const hostPart = rawAuthority.slice(0, colonIdx);
    if (hostPart.length === 0 || hostPart.length > 253 || !DNS_HOST_RE.test(hostPart)) {
      return false;
    }
  } else {
    if (rawAuthority.length > 253 || !DNS_HOST_RE.test(rawAuthority)) {
      return false;
    }
  }

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  if (parsed.username !== '' || parsed.password !== '') return false;
  if (parsed.hostname.length > 253 || !DNS_HOST_RE.test(parsed.hostname)) return false;

  if (parsed.port !== '') {
    if (!STRICT_PORT_RE.test(parsed.port)) return false;
    const parsedPort = Number(parsed.port);
    if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) return false;
  }

  const tail = raw.replace(/^https?:\/\/[^/?#]+/, '');
  if (tail.length > 0 && !/^[/?#]/.test(tail)) return false;

  return true;
}

/**
 * Guard against accidental placeholder strings leaking into copyable command slots.
 */
export function isConcreteSetupCommand(cmd: string | null | undefined): boolean {
  if (cmd === null || cmd === undefined) return true;
  const trimmed = cmd.trim();
  if (trimmed.length === 0) return false;
  return !PLACEHOLDER_COMMAND_RE.test(trimmed);
}

export function deriveSupportedAgents(
  antigravityMode: AntigravityMode,
  claudeCodeMode: ClaudeCodeMode,
): PreferredAgent[] {
  const agents: PreferredAgent[] = [];
  if (antigravityMode !== 'not_supported' && antigravityMode !== 'not_applicable') {
    agents.push('antigravity');
  }
  if (claudeCodeMode !== 'not_supported' && claudeCodeMode !== 'not_applicable') {
    agents.push('claude_code');
  }
  return agents;
}

function hasSyncedAgents(
  antigravityMode: AntigravityMode,
  claudeCodeMode: ClaudeCodeMode,
  supportedAgents: PreferredAgent[],
): boolean {
  const expected = deriveSupportedAgents(antigravityMode, claudeCodeMode);
  if (supportedAgents.length !== expected.length) return false;
  const seen = new Set(supportedAgents);
  if (seen.size !== supportedAgents.length) return false;
  return expected.every((a) => seen.has(a));
}

function hasSafeCommands(
  integrationMode: (typeof INTEGRATION_MODES)[number],
  antigravityMode: AntigravityMode,
  claudeCodeMode: ClaudeCodeMode,
  setupCommand: string | null,
  antigravityCommand: string | null,
  claudeCodeCommand: string | null,
): boolean {
  if (integrationMode === 'reference_only' && (setupCommand || antigravityCommand || claudeCodeCommand)) {
    return false;
  }
  const noCmdModes = new Set(['reference_only', 'not_supported', 'not_applicable', 'adaptation_required']);
  if (noCmdModes.has(antigravityMode) && antigravityCommand !== null) return false;
  if (noCmdModes.has(claudeCodeMode) && claudeCodeCommand !== null) return false;
  return (
    isConcreteSetupCommand(setupCommand) &&
    isConcreteSetupCommand(antigravityCommand) &&
    isConcreteSetupCommand(claudeCodeCommand)
  );
}

export const REQUIREMENT_ORIGINS = ['user_provided', 'ai_inferred', 'assumption'] as const;
export const PHASE3_ANALYSIS_MODES = ['gemini', 'deterministic_fallback'] as const;
export const GEMINI_FALLBACK_REASONS = [
  'missing_config',
  'unauthenticated',
  'network_error',
  'timeout',
  'rate_limited',
  'provider_error',
  'malformed_json',
  'schema_invalid',
  'empty_response',
] as const;

export const DISCOVERY_RESOURCE_KINDS = [
  'repo',
  'model',
  'dataset',
  'space',
  'paper',
  'tool',
  'discussion',
  'docs',
] as const;

export const DISCOVERY_SOURCE_IDS = [
  'github',
  'huggingface',
  'openalex',
  'crossref',
  'stackexchange',
  'producthunt',
] as const;

const QUERY_STOPWORDS = new Set([
  'a', 'an', 'the', 'for', 'to', 'of', 'in', 'on', 'with', 'and', 'or',
  'is', 'are', 'be', 'as', 'at', 'by', 'from', 'it', 'this', 'that',
  'app', 'project', 'tool', 'tools', 'best', 'good', 'something', 'stuff',
]);

const URL_IN_TEXT_RE = /(?:https?|ftp|file|javascript|data|vbscript):|\bwww\./i;
const CONTROL_CHARS_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

export const isMeaningfulSearchQuery = (raw: string): boolean => {
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (trimmed.length < 3 || trimmed.length > 200) return false;
  if (CONTROL_CHARS_RE.test(raw)) return false;
  if (URL_IN_TEXT_RE.test(trimmed)) return false;
  const tokens = trimmed
    .toLowerCase()
    .split(/[^a-z0-9+#.-]+/)
    .filter((t) => t.length >= 2 && !QUERY_STOPWORDS.has(t));
  return tokens.length >= 1;
};

const ORIGIN_PRIORITY: Record<(typeof REQUIREMENT_ORIGINS)[number], number> = {
  user_provided: 3,
  ai_inferred: 2,
  assumption: 1,
};

const CAP_PRIORITY_RANK: Record<'required' | 'recommended' | 'optional', number> = {
  required: 3,
  recommended: 2,
  optional: 1,
};

const safeShortText = (max: number) =>
  z
    .string()
    .transform((v) => v.trim())
    .refine((v) => v.length >= 1 && v.length <= max, `Text must be 1..${max} characters`);

const nullableShortText = (max: number) =>
  z
    .string()
    .transform((v) => v.trim())
    .refine((v) => v.length <= max, `Text must be at most ${max} characters`)
    .transform((v) => (v.length === 0 ? null : v))
    .nullable();

export const analyzedRequirementItemSchema = z
  .object({
    text: safeShortText(400),
    origin: z.enum(REQUIREMENT_ORIGINS),
    category: z.string().trim().min(1).max(60).optional(),
  })
  .strict();

export const analyzedCapabilitySchema = z
  .object({
    id: z.string().trim().min(1).max(80).regex(/^[a-z0-9][a-z0-9_-]*$/i),
    label: safeShortText(120),
    bucket: z.enum(INTELLIGENCE_BUCKETS),
    priority: z.enum(['required', 'recommended', 'optional']),
    origin: z.enum(REQUIREMENT_ORIGINS),
    match_terms: z.array(safeShortText(60)).min(1).max(12),
    required_evidence_terms: z.array(safeShortText(60)).max(6).default([]),
    reason: safeShortText(400),
  })
  .strict();

export const discoverySearchQuerySchema = z
  .object({
    bucket: z.enum(INTELLIGENCE_BUCKETS),
    query: z
      .string()
      .transform((v) => v.trim().replace(/\s+/g, ' '))
      .refine(
        isMeaningfulSearchQuery,
        'Search query must be meaningful (3..200 chars, non-stopword, no URLs)',
      ),
    reason: safeShortText(300),
    target_discovery_kinds: z.array(z.enum(DISCOVERY_RESOURCE_KINDS)).max(6).default([]),
    target_discovery_sources: z.array(z.enum(DISCOVERY_SOURCE_IDS)).max(6).default([]),
  })
  .strict();

/**
 * Strict schema for untrusted Gemini structured analysis payloads.
 * `.strict()` rejects any hallucinated verification fields such as `url`,
 * `source_url`, `setup_command`, `stars`, `quality_score`, or `verified`.
 */
export const rawGeminiAnalysisSchema = z
  .object({
    project_summary: safeShortText(800),
    project_domain: nullableShortText(80),
    project_type: nullableShortText(80),
    functional_requirements: z.array(analyzedRequirementItemSchema).max(20).default([]),
    non_functional_requirements: z.array(analyzedRequirementItemSchema).max(15).default([]),
    technical_constraints: z.array(analyzedRequirementItemSchema).max(15).default([]),
    required_capabilities: z.array(analyzedCapabilitySchema).max(20).default([]),
    architecture_considerations: z.array(analyzedRequirementItemSchema).max(15).default([]),
    important_assumptions: z.array(safeShortText(300)).max(15).default([]),
    ambiguities: z.array(safeShortText(300)).max(15).default([]),
    discovery_queries: z.array(discoverySearchQuerySchema).max(12).default([]),
  })
  .strict();

function normalizeTermList(terms: string[], max: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const term of terms) {
    const clean = term.trim().toLowerCase();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= max) break;
  }
  return out;
}

export function normalizeAiProjectAnalysis(
  raw: z.infer<typeof rawGeminiAnalysisSchema>,
) {
  // Normalize duplicate capabilities by (bucket, normalized label) OR normalized id
  const capMap = new Map<string, z.infer<typeof analyzedCapabilitySchema>>();
  const idToKey = new Map<string, string>();

  for (const cap of raw.required_capabilities) {
    const normId = cap.id.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
    const labelKey = `${cap.bucket}::${cap.label.trim().toLowerCase().replace(/\s+/g, ' ')}`;
    const existingKey = idToKey.get(normId) ?? (capMap.has(labelKey) ? labelKey : undefined);

    if (existingKey) {
      const existing = capMap.get(existingKey)!;
      const mergedTerms = normalizeTermList([...existing.match_terms, ...cap.match_terms], 12);
      const mergedEvidence = normalizeTermList(
        [...existing.required_evidence_terms, ...cap.required_evidence_terms],
        6,
      );
      const bestPriority =
        CAP_PRIORITY_RANK[cap.priority] > CAP_PRIORITY_RANK[existing.priority]
          ? cap.priority
          : existing.priority;
      const bestOrigin =
        ORIGIN_PRIORITY[cap.origin] > ORIGIN_PRIORITY[existing.origin]
          ? cap.origin
          : existing.origin;
      capMap.set(existingKey, {
        ...existing,
        priority: bestPriority,
        origin: bestOrigin,
        match_terms: mergedTerms,
        required_evidence_terms: mergedEvidence,
        reason: existing.reason.length >= cap.reason.length ? existing.reason : cap.reason,
      });
      idToKey.set(normId, existingKey);
      continue;
    }

    capMap.set(labelKey, {
      ...cap,
      id: normId,
      match_terms: normalizeTermList(cap.match_terms, 12),
      required_evidence_terms: normalizeTermList(cap.required_evidence_terms, 6),
    });
    idToKey.set(normId, labelKey);
  }

  // Deduplicate discovery queries by (bucket, lowercase query)
  const querySeen = new Set<string>();
  const dedupedQueries: z.infer<typeof discoverySearchQuerySchema>[] = [];
  for (const q of raw.discovery_queries) {
    const key = `${q.bucket}::${q.query.toLowerCase()}`;
    if (querySeen.has(key)) continue;
    querySeen.add(key);
    dedupedQueries.push({
      ...q,
      target_discovery_kinds: Array.from(new Set(q.target_discovery_kinds)),
      target_discovery_sources: Array.from(new Set(q.target_discovery_sources)),
    });
  }

  const dedupeStrings = (arr: string[]) => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const s of arr) {
      const k = s.trim().toLowerCase();
      if (!k || seen.has(k)) continue;
      seen.add(k);
      out.push(s.trim());
    }
    return out;
  };

  return {
    project_summary: raw.project_summary,
    project_domain: raw.project_domain,
    project_type: raw.project_type,
    functional_requirements: raw.functional_requirements,
    non_functional_requirements: raw.non_functional_requirements,
    technical_constraints: raw.technical_constraints,
    required_capabilities: Array.from(capMap.values()),
    architecture_considerations: raw.architecture_considerations,
    important_assumptions: dedupeStrings(raw.important_assumptions),
    ambiguities: dedupeStrings(raw.ambiguities),
    discovery_queries: dedupedQueries,
  };
}

export type ParseGeminiResult =
  | { ok: true; analysis: ReturnType<typeof normalizeAiProjectAnalysis> }
  | { ok: false; reason: 'empty_response' | 'malformed_json' | 'schema_invalid'; message: string };

const MAX_GEMINI_JSON_BYTES = 128 * 1024;

/**
 * Parse and strictly validate raw JSON text returned by Gemini before it can
 * enter the deterministic intelligence engine.
 */
export function parseAndNormalizeGeminiAnalysis(rawText: string | null | undefined): ParseGeminiResult {
  if (typeof rawText !== 'string' || rawText.trim().length === 0) {
    return { ok: false, reason: 'empty_response', message: 'Gemini returned an empty response.' };
  }
  if (new TextEncoder().encode(rawText).byteLength > MAX_GEMINI_JSON_BYTES) {
    return { ok: false, reason: 'schema_invalid', message: 'Gemini response exceeded maximum allowed size.' };
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch {
    return { ok: false, reason: 'malformed_json', message: 'Gemini response was not valid JSON.' };
  }

  if (!parsedJson || typeof parsedJson !== 'object' || Array.isArray(parsedJson)) {
    return { ok: false, reason: 'schema_invalid', message: 'Gemini response root must be a JSON object.' };
  }

  const validated = rawGeminiAnalysisSchema.safeParse(parsedJson);
  if (!validated.success) {
    const firstIssue = validated.error.issues[0];
    const where = firstIssue?.path?.length ? firstIssue.path.join('.') : 'root';
    return {
      ok: false,
      reason: 'schema_invalid',
      message: `Gemini response failed schema validation at ${where}: ${firstIssue?.message ?? 'invalid value'}.`,
    };
  }

  return { ok: true, analysis: normalizeAiProjectAnalysis(validated.data) };
}

export const publicHttpUrlSchema = z
  .string()
  .min(1)
  .max(2048)
  .refine(isValidPublicHttpUrl, 'Must be a valid public HTTP(S) URL without credentials, whitespace, invalid ports, or localhost/IP hosts');

export const nonEmptyTextSchema = z.string().refine((v) => v.trim().length > 0, 'Must not be empty or whitespace');
export const nullableNonEmptyTextSchema = nonEmptyTextSchema.nullable();

export const projectAnalysisResponseSchema = z
  .object({
    analysis_mode: z.enum(PHASE3_ANALYSIS_MODES),
    model_id: nullableNonEmptyTextSchema,
    analysis: rawGeminiAnalysisSchema.nullable(),
    fallback_reason: z.enum(GEMINI_FALLBACK_REASONS).nullable(),
    message: nullableNonEmptyTextSchema,
    analyzed_at: nonEmptyTextSchema,
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.analysis_mode === 'deterministic_fallback' && val.model_id !== null) {
      ctx.addIssue({
        code: 'custom',
        path: ['model_id'],
        message: 'model_id must be null when analysis_mode is deterministic_fallback',
      });
    }
    if (val.analysis_mode === 'gemini' && (val.analysis === null || val.model_id === null)) {
      ctx.addIssue({
        code: 'custom',
        path: ['analysis'],
        message: 'gemini analysis mode requires both model_id and validated analysis',
      });
    }
  });
export const sourcePlatformSchema = z.string().regex(SOURCE_PLATFORM_RE, 'Invalid source platform format');
export const preferredAgentsSchema = z
  .array(z.enum(PREFERRED_AGENTS))
  .max(2)
  .refine((arr) => new Set(arr).size === arr.length, 'Duplicate agents are not allowed');

export const intelligenceInputSchema = z.object({
  idea_prompt: z
    .string()
    .transform((v) => v.trim())
    .refine((v) => v.length >= 1 && v.length <= 2000, 'Idea prompt must be between 1 and 2000 characters'),
  preferred_agents: preferredAgentsSchema.default(['antigravity', 'claude_code']),
  constraints: z
    .object({
      open_source_only: z.boolean().optional(),
      local_first: z.boolean().optional(),
      self_hosted: z.boolean().optional(),
      free_tier_only: z.boolean().optional(),
      exclusions: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
      preferred_languages: z.array(z.string().trim().min(1).max(30)).max(10).optional(),
    })
    .optional(),
  project_id: z.string().uuid().nullable().optional(),
  project_context: z
    .object({
      title: z.string().trim().min(1).max(160).optional(),
      description: z.string().trim().max(1500).nullable().optional(),
      repo_url: publicHttpUrlSchema.nullable().optional(),
    })
    .nullable()
    .optional(),
});

export const extractedCapabilitySchema = z.object({
  id: z.string().min(1).max(80),
  label: nonEmptyTextSchema,
  bucket: z.enum(INTELLIGENCE_BUCKETS),
  priority: z.enum(['required', 'recommended', 'optional']),
  match_terms: z.array(z.string().min(1)).min(1),
  required_evidence_terms: z.array(z.string().min(1)),
  reason: nonEmptyTextSchema,
  origin: z.enum(['explicit', 'inferred_from_intent']),
  suggested_query: nullableNonEmptyTextSchema,
  target_discovery_kinds: z.array(
    z.enum(['repo', 'model', 'dataset', 'space', 'paper', 'tool', 'discussion', 'docs']),
  ),
  target_discovery_sources: z.array(
    z.enum(['github', 'huggingface', 'openalex', 'crossref', 'stackexchange', 'producthunt']),
  ),
});

export const projectRequirementsSchema = z.object({
  raw_prompt: nonEmptyTextSchema,
  domain: nullableNonEmptyTextSchema,
  project_type: nullableNonEmptyTextSchema,
  required_capabilities: z.array(z.string().min(1)),
  technical_requirements: z.array(z.string().min(1)),
  framework_preferences: z.array(z.string().min(1)),
  infrastructure_requirements: z.array(z.string().min(1)),
  database_requirements: z.array(z.string().min(1)),
  ai_ml_requirements: z.array(z.string().min(1)),
  deployment_constraints: z.array(z.string().min(1)),
  workflow_requirements: z.array(z.string().min(1)),
  preferred_language: nullableNonEmptyTextSchema,
  open_source_only: z.boolean(),
  exclusions: z.array(z.string().min(1)),
  searchable_keywords: z.array(z.string().min(1)),
  is_ambiguous: z.boolean(),
  ambiguities: z.array(z.string().min(1)),
  base_intent: z.object({
    rawQuery: z.string(),
    purpose: z.string(),
    resourceType: z.string().nullable(),
    capabilities: z.array(z.string()),
    expandedConcepts: z.array(z.string()),
    technologies: z.array(z.string()),
    language: z.string().nullable(),
    integrations: z.array(z.string()),
    openSourceOnly: z.boolean(),
    exclusions: z.array(z.string()),
    coreTerms: z.array(z.string()),
    targetResourceKinds: z.array(z.string()).optional(),
    targetPlatforms: z.array(z.string()).optional(),
  }),
});

export const ecosystemToolRecordSchema = z
  .object({
    id: z.string().min(1),
    slug: z.string().regex(SLUG_RE),
    registry_version: z.number().int().min(1),
    bucket: z.enum(INTELLIGENCE_BUCKETS),
    title: nonEmptyTextSchema,
    description: nonEmptyTextSchema,
    purpose_template: nonEmptyTextSchema,
    canonical_url: publicHttpUrlSchema,
    evidence_url: publicHttpUrlSchema,
    source_platform: sourcePlatformSchema,
    external_id: nullableNonEmptyTextSchema,
    integration_mode: z.enum(INTEGRATION_MODES),
    antigravity_mode: z.enum(ANTIGRAVITY_MODES),
    antigravity_setup: nullableNonEmptyTextSchema,
    antigravity_command: nullableNonEmptyTextSchema,
    claude_code_mode: z.enum(CLAUDE_CODE_MODES),
    claude_code_setup: nullableNonEmptyTextSchema,
    claude_code_command: nullableNonEmptyTextSchema,
    supported_agents: preferredAgentsSchema,
    compatibility_tags: z.array(z.string()),
    setup_method: nonEmptyTextSchema,
    setup_command: nullableNonEmptyTextSchema,
    limitations: nonEmptyTextSchema,
    maintenance_status: z.enum(MAINTENANCE_STATUSES),
    verification_source: nonEmptyTextSchema,
    verified_at: nonEmptyTextSchema,
    is_active: z.boolean(),
  })
  .superRefine((val, ctx) => {
    if (!hasSyncedAgents(val.antigravity_mode, val.claude_code_mode, val.supported_agents)) {
      ctx.addIssue({
        code: 'custom',
        path: ['supported_agents'],
        message: 'supported_agents must match active antigravity_mode / claude_code_mode without duplicates',
      });
    }
    if (
      !hasSafeCommands(
        val.integration_mode,
        val.antigravity_mode,
        val.claude_code_mode,
        val.setup_command,
        val.antigravity_command,
        val.claude_code_command,
      )
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['setup_command'],
        message: 'Disallowed or placeholder executable command detected for integration/agent mode',
      });
    }
    if ((val.maintenance_status === 'deprecated' || val.maintenance_status === 'archived') && val.is_active) {
      ctx.addIssue({
        code: 'custom',
        path: ['is_active'],
        message: 'Deprecated or archived registry records must have is_active = false',
      });
    }
  });

export const evidenceRecordSchema = z.object({
  source: z.enum([
    'library_metadata',
    'library_readme',
    'library_content',
    'registry_verified',
    'live_api',
    'live_readme',
    'live_abstract',
    'live_card',
  ]),
  snippet: z.string().nullable(),
  source_url: publicHttpUrlSchema,
  verified_at: z.string().nullable(),
  matched_terms: z.array(z.string()),
});

export const qualityBreakdownSchema = z.object({
  score: z.number().int().min(0).max(100).nullable(),
  explanation: nonEmptyTextSchema,
  signals_used: z.array(z.string()),
  signals_missing: z.array(z.string()),
  source_reliability: z.number().min(0).max(100).nullable(),
  documentation_quality: z.number().min(0).max(100).nullable(),
  maintenance_evidence: z.number().min(0).max(100).nullable(),
  verification_confidence: z.number().min(0).max(100).nullable(),
});

export const relevanceBreakdownSchema = z.object({
  score: z.number().int().min(0).max(100),
  tier: z.enum(['strong', 'partial', 'weak']),
  explanation: nonEmptyTextSchema,
  requirement_match: z.number().min(0).max(30),
  capability_coverage: z.number().min(0).max(35),
  context_suitability: z.number().min(0).max(20),
  technical_compatibility: z.number().min(0).max(15),
  exclusion_penalty: z.number().min(0).max(100),
  matched_capability_ids: z.array(z.string()),
  matched_terms: z.array(z.string()),
});

export const recommendationItemSchema = z
  .object({
    bucket: z.enum(INTELLIGENCE_BUCKETS),
    title: nonEmptyTextSchema,
    source_url: publicHttpUrlSchema,
    source_platform: sourcePlatformSchema,
    external_id: nullableNonEmptyTextSchema,
    resource_id: z.string().nullable(),
    ecosystem_tool_id: z.string().nullable(),
    integration_mode: z.enum(INTEGRATION_MODES),
    antigravity_mode: z.enum(ANTIGRAVITY_MODES),
    antigravity_setup: nullableNonEmptyTextSchema,
    antigravity_command: nullableNonEmptyTextSchema,
    claude_code_mode: z.enum(CLAUDE_CODE_MODES),
    claude_code_setup: nullableNonEmptyTextSchema,
    claude_code_command: nullableNonEmptyTextSchema,
    supported_agents: preferredAgentsSchema,
    verification_level: z.enum(VERIFICATION_LEVELS),
    relevance_score: z.number().int().min(0).max(100),
    quality_score: z.number().int().min(0).max(100).nullable(),
    purpose: nonEmptyTextSchema,
    relevance_reason: nonEmptyTextSchema,
    compatibility_tags: z.array(z.string()),
    setup_method: nonEmptyTextSchema,
    setup_command: nullableNonEmptyTextSchema,
    limitations: nonEmptyTextSchema,
    metadata: z.record(z.string(), z.unknown()),
    user_decision: z.enum(RECOMMENDATION_DECISIONS),
    availability_state: z.enum(['installed', 'saved', 'available']),
    install_state: z.enum(INSTALL_STATES).nullable(),
    relevance_tier: z.enum(['strong', 'partial', 'weak']),
    relevance_breakdown: relevanceBreakdownSchema,
    quality_breakdown: qualityBreakdownSchema,
    evidence: z.array(evidenceRecordSchema),
    also_seen_in: z.array(z.string()),
  })
  .superRefine((val, ctx) => {
    if (val.verification_level === 'registry_verified' && !val.ecosystem_tool_id) {
      ctx.addIssue({
        code: 'custom',
        path: ['ecosystem_tool_id'],
        message: 'registry_verified recommendations must reference an ecosystem_tool_id',
      });
    }
    if (!hasSyncedAgents(val.antigravity_mode, val.claude_code_mode, val.supported_agents)) {
      ctx.addIssue({
        code: 'custom',
        path: ['supported_agents'],
        message: 'supported_agents must stay synced with antigravity_mode and claude_code_mode',
      });
    }
    if (
      !hasSafeCommands(
        val.integration_mode,
        val.antigravity_mode,
        val.claude_code_mode,
        val.setup_command,
        val.antigravity_command,
        val.claude_code_command,
      )
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['setup_command'],
        message: 'Disallowed or placeholder executable command detected for integration/agent mode',
      });
    }
    if (val.quality_score !== val.quality_breakdown.score) {
      ctx.addIssue({
        code: 'custom',
        path: ['quality_score'],
        message: 'quality_score must match quality_breakdown.score exactly',
      });
    }
    if (val.relevance_score !== val.relevance_breakdown.score) {
      ctx.addIssue({
        code: 'custom',
        path: ['relevance_score'],
        message: 'relevance_score must match relevance_breakdown.score exactly',
      });
    }
  });
