import type { DiscoveryResourceKind, DiscoverySourceId } from '@/lib/discovery/types';
import type {
  ExtractedCapability,
  IntelligenceBucket,
  PreferredAgent,
  ProjectRequirements,
} from './types';

function addUnique(
  map: Map<string, ExtractedCapability>,
  cap: ExtractedCapability,
): void {
  if (!map.has(cap.id)) {
    map.set(cap.id, cap);
  }
}

/**
 * Convert extracted ProjectRequirements into structured, bucket-mapped
 * capabilities and targeted discovery queries.
 * Only emits capabilities supported by the prompt, explicit constraints,
 * or preferred coding agents — never invents unrelated stack needs.
 */
export function extractCapabilities(
  requirements: ProjectRequirements,
  preferredAgents: PreferredAgent[] = ['antigravity', 'claude_code'],
): ExtractedCapability[] {
  const caps = new Map<string, ExtractedCapability>();
  const lower = requirements.raw_prompt.toLowerCase();

  // 1. Coding Agent Host capability (prioritizing Antigravity / Claude Code when requested or building software)
  const explicitlyMentionsAgent =
    /\b(antigravity|claude\s*code|coding\s+agent|ai\s+agent|agentic|mcp|skill)\b/i.test(lower);
  if (
    preferredAgents.length > 0 &&
    (explicitlyMentionsAgent || !requirements.is_ambiguous)
  ) {
    const agentTerms = [...preferredAgents.map((a) => (a === 'claude_code' ? 'claude code' : 'antigravity')), 'coding agent'];
    addUnique(caps, {
      id: 'coding-agent-host',
      label: 'Primary AI Coding Agent',
      bucket: 'agent',
      priority: explicitlyMentionsAgent ? 'required' : 'recommended',
      match_terms: agentTerms,
      required_evidence_terms: preferredAgents.map((a) => (a === 'claude_code' ? 'claude' : 'antigravity')),
      reason: `Supports your preferred agent workflow (${preferredAgents.join(', ')}).`,
      origin: explicitlyMentionsAgent ? 'explicit' : 'inferred_from_intent',
      suggested_query: null,
      target_discovery_kinds: [],
      target_discovery_sources: [],
    });
  }

  // 2. Database & Backend MCP / Docs / Skills
  const usesSupabase = requirements.database_requirements.includes('supabase');
  const usesPostgres = requirements.database_requirements.includes('postgresql') || usesSupabase;
  if (usesSupabase || usesPostgres) {
    addUnique(caps, {
      id: 'db-mcp-postgres',
      label: usesSupabase ? 'Supabase & Postgres MCP Integration' : 'PostgreSQL MCP Integration',
      bucket: 'mcp',
      priority: requirements.workflow_requirements.includes('db-schema-migrations') ? 'required' : 'recommended',
      match_terms: usesSupabase
        ? ['supabase', 'postgresql', 'postgres', 'sql', 'mcp', 'schema', 'rls', 'migrations']
        : ['postgresql', 'postgres', 'sql', 'mcp', 'database', 'schema'],
      required_evidence_terms: usesSupabase ? ['supabase', 'postgres', 'postgresql'] : ['postgres', 'postgresql', 'sql'],
      reason: usesSupabase
        ? 'Your requirements reference Supabase/PostgreSQL schema, RLS, or backend operations.'
        : 'Your requirements reference PostgreSQL database operations or schema inspection.',
      origin: 'explicit',
      suggested_query: usesSupabase ? 'supabase mcp server postgresql' : 'mcp server postgresql',
      target_discovery_kinds: ['repo'],
      target_discovery_sources: ['github'],
    });
  }

  if (usesSupabase || requirements.workflow_requirements.includes('db-schema-migrations')) {
    addUnique(caps, {
      id: 'db-best-practices-skill',
      label: 'Database Schema & RLS Agent Skills',
      bucket: 'skill',
      priority: 'recommended',
      match_terms: ['supabase', 'postgresql', 'rls', 'migrations', 'skills', 'schema'],
      required_evidence_terms: ['supabase', 'postgres', 'postgresql', 'rls'],
      reason: 'Guides coding agents on safe Postgres migrations, indexes, and RLS policies.',
      origin: 'inferred_from_intent',
      suggested_query: 'supabase postgres agent skills rls',
      target_discovery_kinds: ['repo'],
      target_discovery_sources: ['github'],
    });
  }

  // 3. Explicit MCP Server requests
  if (requirements.ai_ml_requirements.includes('mcp') || requirements.project_type === 'mcp-server') {
    addUnique(caps, {
      id: 'mcp-protocol-integration',
      label: 'MCP Server Integration & Specification',
      bucket: 'mcp',
      priority: 'required',
      match_terms: ['mcp', 'model context protocol', 'mcp server', 'stdio', 'remote-http', ...requirements.technical_requirements],
      required_evidence_terms: ['mcp', 'model context protocol'],
      reason: 'Your project explicitly requires Model Context Protocol servers or tooling.',
      origin: 'explicit',
      suggested_query: `mcp server ${requirements.technical_requirements.filter((t) => t !== 'mcp').slice(0, 2).join(' ')}`.trim(),
      target_discovery_kinds: ['repo'],
      target_discovery_sources: ['github'],
    });

    addUnique(caps, {
      id: 'mcp-docs-reference',
      label: 'MCP Protocol & Configuration Docs',
      bucket: 'docs',
      priority: 'recommended',
      match_terms: ['mcp', 'specification', 'protocol', 'configuration', 'antigravity'],
      required_evidence_terms: ['mcp', 'model context protocol'],
      reason: 'Authoritative protocol and client setup reference for building or registering MCP servers.',
      origin: 'inferred_from_intent',
      suggested_query: null,
      target_discovery_kinds: [],
      target_discovery_sources: [],
    });
  }

  // 4. Workflow-specific MCPs & Skills
  if (requirements.workflow_requirements.includes('testing-e2e')) {
    addUnique(caps, {
      id: 'browser-e2e-mcp',
      label: 'Browser Automation & E2E Testing MCP',
      bucket: 'mcp',
      priority: 'recommended',
      match_terms: ['playwright', 'e2e', 'browser-automation', 'testing', 'mcp'],
      required_evidence_terms: ['playwright', 'browser', 'e2e'],
      reason: 'Supports automated UI interaction and end-to-end regression verification.',
      origin: 'explicit',
      suggested_query: 'playwright mcp browser testing',
      target_discovery_kinds: ['repo'],
      target_discovery_sources: ['github'],
    });
  }

  if (requirements.workflow_requirements.includes('browser-debugging') || requirements.framework_preferences.includes('react') || requirements.project_type === 'web-application') {
    const isExplicit = requirements.workflow_requirements.includes('browser-debugging');
    addUnique(caps, {
      id: 'frontend-devtools-mcp',
      label: 'Chrome DevTools Debugging MCP',
      bucket: 'mcp',
      priority: isExplicit ? 'required' : 'optional',
      match_terms: ['chrome', 'devtools', 'debugging', 'performance', 'frontend', 'mcp'],
      required_evidence_terms: ['chrome', 'devtools'],
      reason: isExplicit
        ? 'Your request asks for frontend debugging, performance auditing, or Chrome inspection.'
        : 'Useful for inspecting web UI layout, network requests, and Core Web Vitals.',
      origin: isExplicit ? 'explicit' : 'inferred_from_intent',
      suggested_query: null,
      target_discovery_kinds: [],
      target_discovery_sources: [],
    });
  }

  if (requirements.workflow_requirements.includes('github-pr-workflow')) {
    addUnique(caps, {
      id: 'github-mcp',
      label: 'GitHub Repository & PR MCP',
      bucket: 'mcp',
      priority: 'recommended',
      match_terms: ['github', 'git', 'pull-requests', 'issues', 'mcp'],
      required_evidence_terms: ['github'],
      reason: 'Enables repository exploration, issue context, and PR review inside coding agents.',
      origin: 'explicit',
      suggested_query: null,
      target_discovery_kinds: [],
      target_discovery_sources: [],
    });
  }

  if (requirements.workflow_requirements.includes('local-filesystem-mcp')) {
    addUnique(caps, {
      id: 'filesystem-mcp',
      label: 'Scoped Local Filesystem MCP',
      bucket: 'mcp',
      priority: 'recommended',
      match_terms: ['filesystem', 'local-files', 'mcp'],
      required_evidence_terms: ['filesystem'],
      reason: 'Matches your requirement for controlled local file operations via MCP.',
      origin: 'explicit',
      suggested_query: null,
      target_discovery_kinds: [],
      target_discovery_sources: [],
    });
  }

  if (requirements.workflow_requirements.includes('docs-lookup') || requirements.framework_preferences.length > 0) {
    const isExplicit = requirements.workflow_requirements.includes('docs-lookup');
    addUnique(caps, {
      id: 'live-docs-mcp',
      label: 'Up-to-Date Library Documentation MCP',
      bucket: 'mcp',
      priority: isExplicit ? 'required' : 'optional',
      match_terms: ['documentation', 'context7', 'react', 'typescript', 'nodejs', 'postgresql', 'mcp'],
      required_evidence_terms: ['documentation', 'context7'],
      reason: 'Keeps code generation grounded in current official library and framework docs.',
      origin: isExplicit ? 'explicit' : 'inferred_from_intent',
      suggested_query: null,
      target_discovery_kinds: [],
      target_discovery_sources: [],
    });
  }

  if (requirements.workflow_requirements.includes('reusable-agent-skills') || requirements.ai_ml_requirements.includes('agent-skills')) {
    addUnique(caps, {
      id: 'agent-skills-pack',
      label: 'Reusable Agent Skills & Workflows',
      bucket: 'skill',
      priority: 'required',
      match_terms: ['skills', 'skill.md', 'workflows', 'plugins', 'agent-skills'],
      required_evidence_terms: ['skill', 'skills'],
      reason: 'Your request explicitly calls for reusable agent skills or workflow packs.',
      origin: 'explicit',
      suggested_query: 'agent skills SKILL.md',
      target_discovery_kinds: ['repo'],
      target_discovery_sources: ['github'],
    });
  }

  // 5. Framework & Library capabilities (explicit only)
  if (requirements.framework_preferences.length > 0 || requirements.base_intent.resourceType === 'ui_design' || requirements.base_intent.resourceType === 'framework') {
    const fwTerms = Array.from(
      new Set([
        ...requirements.framework_preferences,
        ...requirements.base_intent.expandedConcepts,
        ...requirements.base_intent.coreTerms,
      ]),
    ).slice(0, 8);
    if (fwTerms.length > 0) {
      addUnique(caps, {
        id: 'core-frameworks',
        label: 'Core Frameworks',
        bucket: 'framework',
        priority: 'required',
        match_terms: fwTerms,
        required_evidence_terms: requirements.framework_preferences.slice(0, 2),
        reason: `Supports the requested stack (${requirements.framework_preferences.join(', ') || requirements.base_intent.purpose}).`,
        origin: 'explicit',
        suggested_query: requirements.raw_prompt,
        target_discovery_kinds: ['repo'],
        target_discovery_sources: ['github'],
      });
    }
  }

  if (requirements.project_type === 'library-sdk' || requirements.ai_ml_requirements.includes('ai-agent') || /\b(sdk|library|package|python)\b/i.test(lower)) {
    const libTerms = Array.from(
      new Set([
        ...requirements.ai_ml_requirements,
        ...requirements.technical_requirements,
        ...requirements.base_intent.coreTerms,
      ]),
    ).slice(0, 8);
    if (libTerms.length > 0) {
      addUnique(caps, {
        id: 'supporting-libraries',
        label: 'Supporting Libraries & SDKs',
        bucket: 'library',
        priority: requirements.project_type === 'library-sdk' ? 'required' : 'recommended',
        match_terms: libTerms,
        required_evidence_terms: requirements.preferred_language ? [requirements.preferred_language.toLowerCase()] : [],
        reason: 'Provides focused SDKs, utilities, or runtime libraries matching your requirements.',
        origin: 'explicit',
        suggested_query: requirements.raw_prompt,
        target_discovery_kinds: ['repo'],
        target_discovery_sources: ['github'],
      });
    }
  }

  // 6. Developer tools & Open-source alternatives
  if (
    requirements.open_source_only ||
    requirements.project_type === 'cli-tool' ||
    /\b(tool|tools|alternative|self[- ]?hosted|local[- ]?first|browser\s+automation|docker|cli)\b/i.test(lower)
  ) {
    const toolTerms = Array.from(
      new Set([
        ...requirements.required_capabilities,
        ...requirements.infrastructure_requirements,
        ...requirements.base_intent.expandedConcepts,
        ...requirements.base_intent.coreTerms,
      ]),
    ).slice(0, 10);
    if (toolTerms.length > 0) {
      addUnique(caps, {
        id: 'developer-tools',
        label: 'Developer Tools & Open-Source Projects',
        bucket: 'tool',
        priority: requirements.open_source_only ? 'required' : 'recommended',
        match_terms: toolTerms,
        required_evidence_terms: requirements.base_intent.coreTerms.slice(0, 2),
        reason: requirements.open_source_only
          ? 'Targets open-source or self-hosted alternatives matching your requirements.'
          : 'Supports the developer tooling and workflow capabilities mentioned in your prompt.',
        origin: 'explicit',
        suggested_query: requirements.raw_prompt,
        target_discovery_kinds: ['repo', 'tool'],
        target_discovery_sources: ['github', 'producthunt'],
      });
    }
  }

  // 7. Datasets (explicit or ML/research domains)
  const wantsDatasets =
    /\b(dataset|datasets|corpus|benchmark|training\s+data|deepfake|segmentation|satellite)\b/i.test(lower) ||
    requirements.domain === 'computer-vision-research';
  if (wantsDatasets) {
    const dsTerms = Array.from(
      new Set([...requirements.ai_ml_requirements, ...requirements.base_intent.coreTerms]),
    ).slice(0, 8);
    addUnique(caps, {
      id: 'datasets-ml',
      label: 'Relevant Datasets & Benchmarks',
      bucket: 'dataset',
      priority: /\bdataset|benchmark|corpus\b/i.test(lower) ? 'required' : 'recommended',
      match_terms: dsTerms.length > 0 ? dsTerms : ['dataset'],
      required_evidence_terms: requirements.base_intent.coreTerms.slice(0, 2),
      reason: 'Needed for training, evaluation, or benchmarking ML/research requirements.',
      origin: /\bdataset|benchmark|corpus\b/i.test(lower) ? 'explicit' : 'inferred_from_intent',
      suggested_query: requirements.raw_prompt,
      target_discovery_kinds: ['dataset', 'model'],
      target_discovery_sources: ['huggingface'],
    });
  }

  // 8. Research papers (explicit or academic/ML research)
  const wantsPapers =
    /\b(paper|papers|research|study|studies|literature|arxiv|doi|deepfake|segmentation|satellite)\b/i.test(lower) ||
    requirements.domain === 'academic-research' ||
    requirements.domain === 'computer-vision-research';
  if (wantsPapers) {
    const paperTerms = Array.from(
      new Set([...requirements.ai_ml_requirements, ...requirements.base_intent.coreTerms]),
    ).slice(0, 8);
    addUnique(caps, {
      id: 'research-papers',
      label: 'Research Papers & Prior Art',
      bucket: 'paper',
      priority: /\bpaper|research|literature|arxiv\b/i.test(lower) ? 'required' : 'recommended',
      match_terms: paperTerms.length > 0 ? paperTerms : ['research'],
      required_evidence_terms: requirements.base_intent.coreTerms.slice(0, 2),
      reason: 'Provides academic grounding and proven approaches for your technical goal.',
      origin: /\bpaper|research|literature|arxiv\b/i.test(lower) ? 'explicit' : 'inferred_from_intent',
      suggested_query: requirements.raw_prompt,
      target_discovery_kinds: ['paper'],
      target_discovery_sources: ['openalex', 'crossref'],
    });
  }

  // 9. Official docs reference when Supabase / Postgres / MCP explicitly mentioned
  if (usesSupabase || usesPostgres) {
    addUnique(caps, {
      id: 'supabase-docs-reference',
      label: 'Supabase & Postgres Documentation',
      bucket: 'docs',
      priority: 'optional',
      match_terms: ['supabase', 'postgresql', 'rls', 'edge-functions', 'auth', 'docs'],
      required_evidence_terms: ['supabase', 'postgres', 'postgresql'],
      reason: 'Reference documentation for migrations, RLS policies, Auth, and Edge Functions.',
      origin: 'inferred_from_intent',
      suggested_query: null,
      target_discovery_kinds: [],
      target_discovery_sources: [],
    });
  }

  // 10. Conservative fallback if nothing specific was matched (ambiguous input)
  if (caps.size === 0 && requirements.base_intent.coreTerms.length > 0) {
    const fallbackTerms = requirements.base_intent.coreTerms.slice(0, 6);
    addUnique(caps, {
      id: 'general-open-source-discovery',
      label: 'Matching Tools & Projects',
      bucket: 'tool',
      priority: 'optional',
      match_terms: fallbackTerms,
      required_evidence_terms: fallbackTerms.slice(0, 1),
      reason: 'Conservative search based only on terms stated in your brief.',
      origin: 'explicit',
      suggested_query: requirements.raw_prompt,
      target_discovery_kinds: ['repo'],
      target_discovery_sources: ['github'],
    });
  }

  return Array.from(caps.values());
}

export function deriveRequestedBuckets(capabilities: ExtractedCapability[]): IntelligenceBucket[] {
  const buckets = new Set<IntelligenceBucket>();
  for (const cap of capabilities) {
    buckets.add(cap.bucket);
  }
  return Array.from(buckets);
}

export function deriveDiscoveryTargets(capabilities: ExtractedCapability[]): {
  kinds: DiscoveryResourceKind[];
  sources: DiscoverySourceId[];
} {
  const kinds = new Set<DiscoveryResourceKind>();
  const sources = new Set<DiscoverySourceId>();
  for (const cap of capabilities) {
    for (const k of cap.target_discovery_kinds) kinds.add(k);
    for (const s of cap.target_discovery_sources) sources.add(s);
  }
  return {
    kinds: Array.from(kinds),
    sources: Array.from(sources),
  };
}
