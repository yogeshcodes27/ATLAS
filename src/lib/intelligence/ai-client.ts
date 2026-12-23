import { extractCapabilities } from './capability-extractor';
import { analyzeProjectRequirements } from './requirement-analyzer';
import {
  intelligenceInputSchema,
  normalizeAiProjectAnalysis,
  parseAndNormalizeGeminiAnalysis,
  projectAnalysisResponseSchema,
} from './schemas';
import type {
  AiProjectAnalysis,
  AnalyzedCapability,
  DiscoverySearchQuery,
  GeminiFallbackReason,
  IntelligenceInput,
  ProjectAnalysisResponse,
} from './types';

const DEFAULT_EDGE_TIMEOUT_MS = 16_000;
const MAX_EDGE_RESPONSE_BYTES = 256 * 1024;

class ResponseTooLargeError extends Error {
  constructor() {
    super('Edge Function response exceeded maximum allowed byte size.');
    this.name = 'ResponseTooLargeError';
  }
}

async function readResponseWithByteLimit(res: Response, maxBytes: number): Promise<string> {
  if (!res.body) {
    const text = await res.text();
    if (new TextEncoder().encode(text).byteLength > maxBytes) {
      throw new ResponseTooLargeError();
    }
    return text;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let totalBytes = 0;
  let result = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new ResponseTooLargeError();
      }
      result += decoder.decode(value, { stream: true });
    }
    result += decoder.decode();
    return result;
  } finally {
    reader.releaseLock();
  }
}

export class ProjectAnalysisAuthError extends Error {
  constructor(message = 'You must be signed in to run Gemini project analysis.') {
    super(message);
    this.name = 'ProjectAnalysisAuthError';
  }
}

export interface ProjectAnalysisClientDeps {
  getAccessToken?: () => Promise<string | null>;
  fetchFn?: typeof fetch;
  functionUrl?: string;
  anonKey?: string;
  isConfigured?: boolean;
  timeoutMs?: number;
}

function makeFallback(
  reason: GeminiFallbackReason,
  message: string,
): ProjectAnalysisResponse {
  return {
    analysis_mode: 'deterministic_fallback',
    model_id: null,
    analysis: null,
    fallback_reason: reason,
    message,
    analyzed_at: new Date().toISOString(),
  };
}

function resolveEnvConfig(): {
  supabaseUrl: string;
  anonKey: string;
} {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  const supabaseUrl = env?.VITE_SUPABASE_URL?.replace(/\/+$/, '') ?? '';
  const anonKey = env?.VITE_SUPABASE_ANON_KEY ?? '';
  return { supabaseUrl, anonKey };
}

/**
 * Convert the Phase 2 deterministic analyzer output into the unified
 * AiProjectAnalysis contract so callers always receive one consistent shape.
 */
export function buildDeterministicFallbackAnalysis(rawInput: IntelligenceInput): AiProjectAnalysis {
  const parsed = intelligenceInputSchema.parse(rawInput);
  const reqs = analyzeProjectRequirements(parsed);
  const caps = extractCapabilities(reqs, parsed.preferred_agents);

  const capabilities: AnalyzedCapability[] = caps.map((c) => ({
    id: c.id,
    label: c.label,
    bucket: c.bucket,
    priority: c.priority,
    origin: c.origin === 'explicit' ? 'user_provided' : 'ai_inferred',
    match_terms: c.match_terms,
    required_evidence_terms: c.required_evidence_terms,
    reason: c.reason,
  }));

  const discoveryQueries: DiscoverySearchQuery[] = caps
    .filter((c) => Boolean(c.suggested_query && c.suggested_query.trim().length >= 3))
    .map((c) => ({
      bucket: c.bucket,
      query: c.suggested_query!.trim(),
      reason: c.reason,
      target_discovery_kinds: c.target_discovery_kinds,
      target_discovery_sources: c.target_discovery_sources,
    }));

  return {
    project_summary: [
      reqs.domain ? `Domain: ${reqs.domain}.` : null,
      reqs.project_type ? `Type: ${reqs.project_type}.` : null,
      reqs.technical_requirements.length > 0
        ? `Detected stack: ${reqs.technical_requirements.slice(0, 6).join(', ')}.`
        : 'Deterministic analysis derived strictly from the submitted description.',
    ]
      .filter(Boolean)
      .join(' '),
    project_domain: reqs.domain,
    project_type: reqs.project_type,
    functional_requirements: reqs.required_capabilities.map((cap) => ({
      text: cap,
      origin: 'user_provided',
      category: 'capability',
    })),
    non_functional_requirements: reqs.deployment_constraints.map((c) => ({
      text: c,
      origin: 'user_provided',
      category: 'constraint',
    })),
    technical_constraints: [
      ...reqs.technical_requirements.map((t) => ({
        text: t,
        origin: 'user_provided' as const,
        category: 'technical',
      })),
      ...reqs.exclusions.map((e) => ({
        text: `Exclude: ${e}`,
        origin: 'user_provided' as const,
        category: 'exclusion',
      })),
    ],
    required_capabilities: capabilities,
    architecture_considerations: reqs.infrastructure_requirements.map((inf) => ({
      text: inf,
      origin: 'user_provided',
      category: 'infrastructure',
    })),
    important_assumptions: [],
    ambiguities: reqs.ambiguities,
    discovery_queries: discoveryQueries,
  };
}

/**
 * Invoke the authenticated `project-intelligence-analyze` Supabase Edge Function.
 *
 * Security & reliability guarantees:
 * - Zero Gemini keys or secrets are read or sent from the browser.
 * - Requires a valid user JWT when Supabase is configured (throws ProjectAnalysisAuthError).
 * - Validates every Edge Function payload strictly with Zod before returning.
 * - Falls back cleanly to `analysis_mode: 'deterministic_fallback'` on missing config,
 *   timeout, rate limit, provider error, malformed JSON, or invalid schema.
 */
export async function invokeProjectAnalysis(
  rawInput: IntelligenceInput,
  deps: ProjectAnalysisClientDeps = {},
): Promise<ProjectAnalysisResponse> {
  const input = intelligenceInputSchema.parse(rawInput);
  const envCfg = resolveEnvConfig();
  let isConfigured = deps.isConfigured;
  let functionUrl = deps.functionUrl ?? (envCfg.supabaseUrl ? `${envCfg.supabaseUrl}/functions/v1/project-intelligence-analyze` : '');
  let anonKey = deps.anonKey ?? envCfg.anonKey;

  if (isConfigured === undefined) {
    if (!envCfg.supabaseUrl || !envCfg.anonKey) {
      isConfigured = false;
    } else {
      const sbMod = await import('@/lib/supabase');
      isConfigured = sbMod.isSupabaseConfigured;
    }
  }

  const fetchImpl = deps.fetchFn ?? globalThis.fetch;
  const timeoutMs = deps.timeoutMs ?? DEFAULT_EDGE_TIMEOUT_MS;

  if (!isConfigured || !functionUrl || !anonKey) {
    return makeFallback(
      'missing_config',
      'Supabase Edge Function endpoint is not configured; using deterministic fallback.',
    );
  }

  const getToken =
    deps.getAccessToken ??
    (async () => {
      const { supabase } = await import('@/lib/supabase');
      const { data, error } = await supabase.auth.getSession();
      if (error) return null;
      return data.session?.access_token ?? null;
    });

  const accessToken = await getToken();
  if (!accessToken || !accessToken.trim()) {
    throw new ProjectAnalysisAuthError();
  }

  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchImpl(functionUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: anonKey,
        Authorization: `Bearer ${accessToken.trim()}`,
      },
      body: JSON.stringify({
        idea_prompt: input.idea_prompt,
        preferred_agents: input.preferred_agents,
        ...(input.constraints ? { constraints: input.constraints } : {}),
        ...(input.project_context
          ? {
              project_context: {
                ...(input.project_context.title ? { title: input.project_context.title } : {}),
                ...(input.project_context.description !== undefined
                  ? { description: input.project_context.description }
                  : {}),
              },
            }
          : {}),
      }),
      signal: controller.signal,
    });

    if (res.status === 401) {
      throw new ProjectAnalysisAuthError('Session expired or invalid. Please sign in again.');
    }
    if (res.status === 429) {
      return makeFallback('rate_limited', 'Analysis rate limit reached; using deterministic fallback.');
    }
    if (!res.ok) {
      return makeFallback('provider_error', `Edge Function returned HTTP ${res.status}; using deterministic fallback.`);
    }

    const rawText = await readResponseWithByteLimit(res, MAX_EDGE_RESPONSE_BYTES);
    if (!rawText.trim()) {
      return makeFallback('empty_response', 'Edge Function returned an empty response; using deterministic fallback.');
    }

    let rawJson: unknown;
    try {
      rawJson = JSON.parse(rawText);
    } catch {
      return makeFallback('malformed_json', 'Edge Function returned malformed JSON; using deterministic fallback.');
    }

    // Strict response contract validation — treats Edge Function output as untrusted
    const parsedResponse = projectAnalysisResponseSchema.safeParse(rawJson);
    if (!parsedResponse.success) {
      return makeFallback('schema_invalid', 'AI analysis response failed client schema validation; using deterministic fallback.');
    }

    const validated = parsedResponse.data;
    if (validated.analysis_mode === 'deterministic_fallback') {
      return {
        ...validated,
        model_id: null,
        analysis: null,
        fallback_reason: validated.fallback_reason ?? 'provider_error',
      };
    }

    // Double-normalize capabilities & discovery queries so duplicates cannot slip through
    const normalized = normalizeAiProjectAnalysis(validated.analysis!);
    return {
      analysis_mode: 'gemini',
      model_id: validated.model_id,
      analysis: normalized,
      fallback_reason: null,
      message: null,
      analyzed_at: validated.analyzed_at,
    };
  } catch (err) {
    if (err instanceof ProjectAnalysisAuthError) {
      throw err;
    }
    if (err instanceof ResponseTooLargeError) {
      return makeFallback('schema_invalid', 'AI analysis response exceeded maximum allowed size; using deterministic fallback.');
    }
    if (err instanceof Error && err.name === 'AbortError') {
      return makeFallback('timeout', 'Gemini analysis request timed out; using deterministic fallback.');
    }
    return makeFallback('network_error', 'Unable to reach Gemini analysis endpoint; using deterministic fallback.');
  } finally {
    globalThis.clearTimeout(timer);
  }
}

/**
 * Convenience helper that also parses raw Gemini JSON text directly
 * (useful in server-side validation, tooling, and unit tests).
 */
export function parseRawGeminiPayload(
  rawJsonText: string | null | undefined,
  modelId: string,
): ProjectAnalysisResponse {
  const result = parseAndNormalizeGeminiAnalysis(rawJsonText);
  if (!result.ok) {
    return makeFallback(result.reason, result.message);
  }
  return {
    analysis_mode: 'gemini',
    model_id: modelId,
    analysis: result.analysis,
    fallback_reason: null,
    message: null,
    analyzed_at: new Date().toISOString(),
  };
}
