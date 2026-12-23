import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  analyzeProjectRequirements,
  computeRecommendationQuality,
  computeRecommendationRelevance,
  deduplicateCandidates,
  ecosystemToolRecordSchema,
  extractCapabilities,
  isConcreteSetupCommand,
  isOpenSourceRecommendation,
  isValidPublicHttpUrl,
  matchEcosystemRegistry,
  matchLibraryResources,
  rankAndFilterRecommendations,
  resolveAvailabilityState,
  runDeterministicIntelligence,
  type EcosystemToolRecord,
  type LibraryCandidateRecord,
  type RecommendationCandidate,
  type RecommendationItem,
  type UserToolStateRecord,
} from '@/lib/intelligence';
import type { DiscoveryConnector, DiscoveryResponse } from '@/lib/discovery/types';

const RECENT_ISO = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString();

function makeRegistryTool(overrides: Partial<EcosystemToolRecord> = {}): EcosystemToolRecord {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    slug: 'supabase-mcp',
    registry_version: 1,
    bucket: 'mcp',
    title: 'Supabase MCP Server',
    description: 'Official hosted remote HTTP MCP server for inspecting Supabase Postgres schemas, tables, logs, and migrations.',
    purpose_template: 'Project-scoped Postgres schema inspection and log debugging.',
    canonical_url: 'https://mcp.supabase.com/mcp',
    evidence_url: 'https://supabase.com/docs/guides/getting-started/mcp',
    source_platform: 'web',
    external_id: 'supabase-mcp',
    integration_mode: 'manual_install',
    antigravity_mode: 'native_marketplace',
    antigravity_setup: 'Install Supabase partner plugin in Antigravity Marketplace.',
    antigravity_command: 'agy plugin install supabase@antigravity-plugins-partners',
    claude_code_mode: 'generic_mcp',
    claude_code_setup: 'Register remote HTTP endpoint scoped to project_ref with read_only=true.',
    claude_code_command: null,
    supported_agents: ['antigravity', 'claude_code'],
    compatibility_tags: ['supabase', 'postgresql', 'sql', 'remote-http', 'mcp'],
    setup_method: 'Use Antigravity partner plugin or remote HTTP endpoint with OAuth 2.1 PKCE.',
    setup_command: null,
    limitations: 'Requires Supabase OAuth sign-in; pin project_ref and read_only=true.',
    maintenance_status: 'active',
    verification_source: 'Official Supabase MCP docs',
    verified_at: RECENT_ISO,
    is_active: true,
    ...overrides,
  };
}

function makeAntigravityHost(): EcosystemToolRecord {
  return makeRegistryTool({
    id: '00000000-0000-4000-8000-000000000010',
    slug: 'google-antigravity',
    bucket: 'agent',
    title: 'Google Antigravity',
    description: 'AI-first development platform spanning desktop app, IDE, editor extensions, and agy CLI.',
    purpose_template: 'Primary agentic coding host for planning, editing, MCP, and plugins.',
    canonical_url: 'https://antigravity.google/docs',
    evidence_url: 'https://antigravity.google/docs/get-started',
    integration_mode: 'native',
    antigravity_mode: 'native_host',
    antigravity_setup: 'Download installer or IDE extension from antigravity.google/download.',
    antigravity_command: null,
    claude_code_mode: 'not_supported',
    claude_code_setup: null,
    claude_code_command: null,
    supported_agents: ['antigravity'],
    compatibility_tags: ['desktop-app', 'ide', 'cli', 'mcp', 'skills', 'plugins'],
    setup_method: 'Install Antigravity app, IDE extension, or agy CLI.',
    setup_command: null,
    limitations: 'Model tiers and quotas depend on Google account/plan.',
  });
}

function makeClaudeCodeHost(): EcosystemToolRecord {
  return makeRegistryTool({
    id: '00000000-0000-4000-8000-000000000011',
    slug: 'claude-code',
    bucket: 'agent',
    title: 'Claude Code',
    description: 'Anthropic agentic coding tool running in terminal, IDE, and desktop with MCP and plugins.',
    purpose_template: 'Terminal-first coding agent for repository refactoring and MCP workflows.',
    canonical_url: 'https://code.claude.com/docs/en/overview',
    evidence_url: 'https://code.claude.com/docs/en/overview',
    integration_mode: 'native',
    antigravity_mode: 'not_supported',
    antigravity_setup: null,
    antigravity_command: null,
    claude_code_mode: 'native_host',
    claude_code_setup: 'Install via OS-specific official installer from code.claude.com.',
    claude_code_command: null,
    supported_agents: ['claude_code'],
    compatibility_tags: ['cli', 'ide', 'mcp', 'skills', 'plugins'],
    setup_method: 'Install with official OS installer and run claude.',
    setup_command: null,
    limitations: 'Free plans do not include Claude Code.',
  });
}

function makeAnthropicSkills(): EcosystemToolRecord {
  return makeRegistryTool({
    id: '00000000-0000-4000-8000-000000000012',
    slug: 'anthropic-agent-skills',
    bucket: 'skill',
    title: 'Anthropic Agent Skills Repository',
    description: 'Official Anthropic repository hosting Agent Skills packages and SKILL.md spec.',
    purpose_template: 'Reusable Claude Code skill plugins and open workflow specification.',
    canonical_url: 'https://github.com/anthropics/skills',
    evidence_url: 'https://github.com/anthropics/skills',
    source_platform: 'github',
    external_id: 'anthropics/skills',
    integration_mode: 'adaptation_required',
    antigravity_mode: 'adaptation_required',
    antigravity_setup: 'Inspect SKILL.md folders before adapting for Antigravity.',
    antigravity_command: null,
    claude_code_mode: 'native_plugin',
    claude_code_setup: 'Add marketplace then install plugin packs.',
    claude_code_command: '/plugin marketplace add anthropics/skills',
    supported_agents: ['antigravity', 'claude_code'],
    compatibility_tags: ['skills', 'plugins', 'workflows', 'adaptation'],
    setup_method: 'Add marketplace in Claude Code or adapt manually for Antigravity.',
    setup_command: null,
    limitations: 'Marketplace packaging targets Claude Code natively.',
  });
}

function makeLibraryItem(overrides: Partial<LibraryCandidateRecord> = {}): LibraryCandidateRecord {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    url: 'https://github.com/example/postgres-mcp-server',
    normalized_url: 'github.com/example/postgres-mcp-server',
    title: 'example/postgres-mcp-server',
    description: 'Open-source MCP server for PostgreSQL schema inspection and read-only SQL queries.',
    resource_type: 'mcp',
    status: 'active',
    source_platform: 'github',
    external_id: '123456',
    source_verified_at: RECENT_ISO,
    source_metadata: {
      stars: 420,
      forks: 45,
      language: 'TypeScript',
      license: 'MIT',
      archived: false,
      pushed_at: RECENT_ISO,
    },
    tags: ['mcp', 'postgresql'],
    category_slugs: ['mcp'],
    readme_content: 'An MCP server exposing PostgreSQL database schema inspection and read-only SQL tools for Claude Code and Antigravity clients.',
    readme_fetched_at: RECENT_ISO,
    updated_at: RECENT_ISO,
    created_at: RECENT_ISO,
    ...overrides,
  };
}

describe('URL validation & placeholder command guards', () => {
  it('accepts valid public HTTP(S) URLs including root query/fragment and path @scope', () => {
    assert.equal(isValidPublicHttpUrl('https://modelcontextprotocol.io'), true);
    assert.equal(isValidPublicHttpUrl('https://example.com?tab=mcp'), true);
    assert.equal(isValidPublicHttpUrl('https://example.com#section'), true);
    assert.equal(isValidPublicHttpUrl('https://example.com:8443?q=1#top'), true);
    assert.equal(isValidPublicHttpUrl('https://www.npmjs.com/package/@upstash/context7-mcp'), true);
    assert.equal(isValidPublicHttpUrl('https://github.com/@user/repo'), true);
  });

  it('rejects unsafe schemes, credentials, invalid ports, localhost, IPs, whitespace, uppercase scheme, and >2048 chars', () => {
    const invalid = [
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'file:///etc/passwd',
      'ftp://example.com/file',
      'HTTPS://example.com',
      'https://user:pass@github.com/org/repo',
      'https://github.com@evil.com/org/repo',
      'https://example.com:0/test',
      'https://example.com:080/test',
      'https://example.com:65536/test',
      'https://example.com:/test',
      'https://example.com:abc/test',
      'https://localhost:3000/',
      'http://127.0.0.1/admin',
      'http://169.254.169.254/latest/meta-data',
      'http://[::1]:8080/',
      'https://bad host.com/',
      'https://example.com\n',
      'https://example.com/bad\\path',
      'https://example.com./docs',
      `https://example.com/${'a'.repeat(2050)}`,
      '',
    ];
    for (const url of invalid) {
      assert.equal(isValidPublicHttpUrl(url), false, `Expected invalid URL to be rejected: ${url}`);
    }
  });

  it('rejects placeholder executable commands', () => {
    assert.equal(isConcreteSetupCommand('agy plugin install <plugin-name>'), false);
    assert.equal(isConcreteSetupCommand('claude mcp add <name> -- <command>'), false);
    assert.equal(isConcreteSetupCommand('https://mcp.supabase.com/mcp?project_ref=YOUR_PROJECT_REF'), false);
    assert.equal(isConcreteSetupCommand('npx -y @modelcontextprotocol/server-filesystem /path/to/allowed/dir'), false);
    assert.equal(isConcreteSetupCommand('agy plugin install supabase@antigravity-plugins-partners'), true);
    assert.equal(isConcreteSetupCommand(null), true);
  });
});

describe('Requirement extraction & capability extraction', () => {
  it('extracts structured requirements accurately without inventing Firebase when seeking an alternative', () => {
    const req = analyzeProjectRequirements({
      idea_prompt: 'Build an open-source React web app alternative to Firebase using Supabase and PostgreSQL with Playwright e2e testing, Docker, without GraphQL',
      preferred_agents: ['antigravity', 'claude_code'],
    });

    assert.equal(req.domain, 'web-application');
    assert.equal(req.project_type, 'web-application');
    assert.equal(req.open_source_only, true);
    assert.ok(req.framework_preferences.includes('react'));
    assert.ok(req.framework_preferences.includes('playwright'));
    assert.ok(req.database_requirements.includes('supabase'));
    assert.ok(req.database_requirements.includes('postgresql'));
    assert.equal(req.database_requirements.includes('firebase'), false);
    assert.ok(req.infrastructure_requirements.includes('docker'));
    assert.ok(req.workflow_requirements.includes('testing-e2e'));
    assert.ok(req.exclusions.includes('graphql'));
    assert.equal(req.is_ambiguous, false);
  });

  it('handles ambiguous / incomplete descriptions without inventing stack requirements', () => {
    const req = analyzeProjectRequirements({
      idea_prompt: 'cool app idea',
      preferred_agents: ['antigravity'],
    });

    assert.equal(req.is_ambiguous, true);
    assert.equal(req.domain, null);
    assert.equal(req.project_type, null);
    assert.equal(req.framework_preferences.length, 0);
    assert.equal(req.database_requirements.length, 0);
    assert.equal(req.ai_ml_requirements.length, 0);
    assert.ok(req.ambiguities.length >= 3);
  });

  it('extracts bucket-mapped capabilities for ML research queries (datasets, papers, tools)', () => {
    const req = analyzeProjectRequirements({
      idea_prompt: 'Find research papers, datasets, and Python implementations for deepfake video detection',
      preferred_agents: ['claude_code'],
    });
    const caps = extractCapabilities(req, ['claude_code']);
    const buckets = new Set(caps.map((c) => c.bucket));

    assert.ok(buckets.has('paper'));
    assert.ok(buckets.has('dataset'));
    assert.ok(buckets.has('library'));
    assert.ok(req.ai_ml_requirements.includes('deepfake-detection'));
    assert.equal(req.preferred_language, 'Python');
  });
});

describe('Library-first matching & Registry matching', () => {
  it('matches active Library items, filters invalid URLs and exclusions, and keeps quality unknown when metadata is missing', () => {
    const req = analyzeProjectRequirements({
      idea_prompt: 'Build a TypeScript MCP server for PostgreSQL database inspection excluding Prisma',
      preferred_agents: ['antigravity', 'claude_code'],
    });
    const caps = extractCapabilities(req, ['antigravity', 'claude_code']);

    const bareLibraryItem: LibraryCandidateRecord = {
      id: '22222222-2222-4222-8222-222222222222',
      url: 'https://example.org/postgres-mcp-notes',
      normalized_url: 'example.org/postgres-mcp-notes',
      title: 'Minimal Postgres MCP link',
      description: 'PostgreSQL MCP server notes',
      resource_type: 'mcp',
      status: 'inbox',
      source_platform: 'web',
      external_id: null,
      source_verified_at: null,
      source_metadata: {},
      readme_content: null,
      source_content_text: null,
      updated_at: null,
      created_at: null,
    };

    const excludedItem = makeLibraryItem({
      id: '33333333-3333-4333-8333-333333333333',
      url: 'https://github.com/example/prisma-postgres-mcp',
      title: 'example/prisma-postgres-mcp',
      description: 'PostgreSQL MCP server built with Prisma ORM.',
    });

    const badUrlItem = makeLibraryItem({
      id: '44444444-4444-4444-8444-444444444444',
      url: 'javascript:alert(1)',
    });

    const match = matchLibraryResources(
      [makeLibraryItem(), bareLibraryItem, excludedItem, badUrlItem],
      req,
      caps,
    );

    assert.equal(match.skippedInvalidUrls, 1);
    assert.equal(match.candidates.length, 2);
    const bare = match.candidates.find((c) => c.resource_id === bareLibraryItem.id);
    assert.ok(bare);
    assert.equal(bare.antigravity_command, null);
    assert.equal(bare.claude_code_command, null);
    const bareQuality = computeRecommendationQuality(bare);
    assert.equal(bareQuality.score, null);
    assert.match(bareQuality.explanation, /unknown/i);
  });

  it('excludes inactive/deprecated and invalid registry entries and respects preferred_agents', () => {
    const req = analyzeProjectRequirements({
      idea_prompt: 'Build a Supabase app with Antigravity coding agent and MCP server',
      preferred_agents: ['antigravity'],
    });
    const caps = extractCapabilities(req, ['antigravity']);

    const deprecatedTool = makeRegistryTool({
      id: '00000000-0000-4000-8000-000000000099',
      slug: 'old-postgres-mcp',
      maintenance_status: 'deprecated',
      is_active: false,
    });
    const malformedTool = makeRegistryTool({
      id: '00000000-0000-4000-8000-000000000098',
      slug: 'bad-placeholder',
      antigravity_command: 'agy plugin install <plugin-name>',
    });

    assert.equal(ecosystemToolRecordSchema.safeParse(malformedTool).success, false);

    const res = matchEcosystemRegistry(
      [makeAntigravityHost(), makeClaudeCodeHost(), makeRegistryTool(), deprecatedTool, malformedTool],
      req,
      caps,
      ['antigravity'],
    );

    assert.equal(res.skippedInactiveRecords, 1);
    assert.equal(res.skippedInvalidRecords, 1);
    const slugs = res.candidates.map((c) => c.metadata.ecosystem_slug);
    assert.ok(slugs.includes('google-antigravity'));
    assert.ok(slugs.includes('supabase-mcp'));
    assert.equal(slugs.includes('claude-code'), false);
  });
});

describe('Deduplication, availability state precedence, and ranking independence', () => {
  it('enforces Library > Registry > Discovery, merges paper DOIs, and avoids colliding distinct case-sensitive IDs', () => {
    const libTool = makeLibraryItem({
      id: 'lib-supa',
      url: 'https://mcp.supabase.com/mcp',
      normalized_url: 'mcp.supabase.com/mcp',
      title: 'Supabase MCP (saved)',
      source_platform: 'web',
      external_id: 'supabase-mcp',
    });
    const req = analyzeProjectRequirements({ idea_prompt: 'Supabase MCP backend' });
    const caps = extractCapabilities(req, ['antigravity', 'claude_code']);
    const libCand = matchLibraryResources([libTool], req, caps).candidates[0];
    const regCand = matchEcosystemRegistry([makeRegistryTool()], req, caps).candidates[0];

    const paperA: RecommendationCandidate = {
      ...libCand,
      bucket: 'paper',
      title: 'Deepfake Study (OpenAlex)',
      source_url: 'https://openalex.org/W12345',
      canonical_key: 'openalex.org/w12345',
      source_platform: 'openalex',
      external_id: 'W12345',
      resource_id: null,
      ecosystem_tool_id: null,
      verification_level: 'live_api_verified',
      doi: 'https://doi.org/10.1000/XYZ123',
      integration_mode: 'reference_only',
      antigravity_mode: 'not_applicable',
      antigravity_setup: null,
      antigravity_command: null,
      claude_code_mode: 'not_applicable',
      claude_code_setup: null,
      claude_code_command: null,
      supported_agents: [],
    };
    const paperB: RecommendationCandidate = {
      ...paperA,
      title: 'Deepfake Study (Crossref)',
      source_url: 'https://doi.org/10.1000/xyz123',
      canonical_key: 'doi.org/10.1000/xyz123',
      source_platform: 'crossref',
      external_id: '10.1000/xyz123',
      doi: '10.1000/xyz123',
    };

    const caseA: RecommendationCandidate = {
      ...paperA,
      bucket: 'tool',
      doi: null,
      source_url: 'https://huggingface.co/datasets/shared',
      canonical_key: 'hf:AbC',
      source_platform: 'huggingface',
      external_id: 'dataset:AbC',
      integration_mode: 'manual_install',
    };
    const caseB: RecommendationCandidate = {
      ...caseA,
      canonical_key: 'hf:abc',
      external_id: 'dataset:abc',
    };

    const deduped = deduplicateCandidates([regCand, libCand, paperA, paperB, caseA, caseB]);
    assert.equal(deduped.length, 4); // supabase merged + paper merged + caseA & caseB kept separate!

    const supa = deduped.find((d) => d.candidate.source_url === 'https://mcp.supabase.com/mcp');
    assert.ok(supa);
    assert.equal(supa.candidate.verification_level, 'user_library');
    assert.equal(supa.candidate.resource_id, 'lib-supa');
    assert.equal(supa.candidate.ecosystem_tool_id, '00000000-0000-4000-8000-000000000001');
    assert.equal(supa.candidate.antigravity_mode, 'native_marketplace');
    assert.equal(supa.candidate.antigravity_command, 'agy plugin install supabase@antigravity-plugins-partners');
    assert.ok(supa.alsoSeenIn.includes('registry_verified'));

    const states: UserToolStateRecord[] = [
      {
        id: 'st-global',
        canonical_key: 'ecosystem:supabase-mcp',
        resource_id: 'lib-supa',
        ecosystem_tool_id: '00000000-0000-4000-8000-000000000001',
        project_id: null,
        install_state: 'not_installed',
        install_scope: 'global',
      },
      {
        id: 'st-proj',
        canonical_key: 'ecosystem:supabase-mcp',
        resource_id: 'lib-supa',
        ecosystem_tool_id: '00000000-0000-4000-8000-000000000001',
        project_id: 'proj-1',
        install_state: 'installed',
        install_scope: 'project',
      },
    ];
    assert.equal(resolveAvailabilityState(supa.candidate, states, 'proj-1').availability_state, 'installed');
    assert.equal(resolveAvailabilityState(supa.candidate, states, 'other-proj').availability_state, 'saved');
  });

  it('keeps relevance and quality scores independent and preserves per-agent compatibility accurately', () => {
    const req = analyzeProjectRequirements({
      idea_prompt: 'Build reusable agent skills and workflows for Claude Code and Antigravity',
      preferred_agents: ['antigravity', 'claude_code'],
    });
    const caps = extractCapabilities(req, ['antigravity', 'claude_code']);
    const skillCand = matchEcosystemRegistry([makeAnthropicSkills()], req, caps).candidates[0];
    assert.ok(skillCand);

    const rel = computeRecommendationRelevance(skillCand, req, caps, ['antigravity', 'claude_code']);
    const qual = computeRecommendationQuality(skillCand);

    assert.equal(skillCand.antigravity_mode, 'adaptation_required');
    assert.equal(skillCand.antigravity_command, null);
    assert.equal(skillCand.claude_code_mode, 'native_plugin');
    assert.equal(skillCand.claude_code_command, '/plugin marketplace add anthropics/skills');
    assert.ok(rel.score > 0 && rel.score <= 100);
    assert.notEqual(rel.score, qual.score);
    assert.equal(isOpenSourceRecommendation({ compatibility_tags: skillCand.compatibility_tags, metadata: skillCand.metadata }), true);
  });
});

describe('End-to-end deterministic orchestrator & fault tolerance', () => {
  it('handles partial discovery failures, returns healthy results, and explains empty categories without padding', async () => {
    const failingConnector: DiscoveryConnector = {
      id: 'openalex',
      label: 'OpenAlex',
      supportedKinds: ['paper'],
      async search() {
        throw new Error('Upstream 503');
      },
    };

    const okConnector: DiscoveryConnector = {
      id: 'github',
      label: 'GitHub',
      supportedKinds: ['repo'],
      async search() {
        return {
          status: 'ok',
          cached: false,
          items: [
            {
              externalId: '987654',
              source: 'github',
              resourceKind: 'repo',
              saveResourceType: 'mcp',
              title: 'acme/pg-mcp',
              description: 'PostgreSQL MCP server with read-only schema tools.',
              canonicalUrl: 'https://github.com/acme/pg-mcp',
              author: 'acme',
              topics: ['mcp', 'postgresql'],
              publishedAt: RECENT_ISO,
              updatedAt: RECENT_ISO,
              license: 'MIT',
              hasDocumentation: true,
              nativeMetrics: { stars: 1500, forks: 120, archived: false, language: 'TypeScript' },
              lastVerifiedAt: RECENT_ISO,
            },
          ],
        };
      },
    };

    const result = await runDeterministicIntelligence(
      {
        idea_prompt: 'Build a Supabase and PostgreSQL app with MCP server and read research papers using Antigravity',
        preferred_agents: ['antigravity'],
      },
      {
        getLibraryResources: async () => [makeLibraryItem()],
        getEcosystemTools: async () => [makeAntigravityHost(), makeClaudeCodeHost(), makeRegistryTool()],
        discoveryConnectors: [failingConnector, okConnector],
      },
    );

    assert.equal(result.analysis_mode, 'deterministic');
    assert.equal(result.model_id, null);
    assert.ok(result.recommendations.length >= 2);
    assert.ok(result.source_statuses.some((s) => s.source === 'openalex' && s.status === 'error'));
    assert.ok(result.warnings.some((w) => w.includes('OpenAlex')));
    assert.ok(result.empty_categories.some((e) => e.bucket === 'paper'));
    // Must not contain Claude Code when preferred_agents = ['antigravity']
    assert.equal(
      result.recommendations.some((r) => r.metadata.ecosystem_slug === 'claude-code'),
      false,
    );
    // Every live item keeps qualityScore separate & commands strictly null
    const liveRepo = result.recommendations.find((r) => r.source_url === 'https://github.com/acme/pg-mcp');
    assert.ok(liveRepo);
    assert.equal(liveRepo.verification_level, 'live_api_verified');
    assert.equal(liveRepo.antigravity_command, null);
    assert.equal(liveRepo.claude_code_command, null);
  });

  it('survives complete library/registry promise rejection and handles custom runDiscovery null quality cleanly', async () => {
    const customDiscovery = async (): Promise<DiscoveryResponse> => ({
      intent: analyzeProjectRequirements({ idea_prompt: 'deepfake detection dataset' }).base_intent,
      totalBeforeFilter: 1,
      cacheHitAny: false,
      executedAt: RECENT_ISO,
      statuses: [
        {
          source: 'huggingface',
          label: 'Hugging Face',
          status: 'ok',
          count: 1,
          cached: false,
          latencyMs: 12,
          filterOrigins: {
            query: 'api',
            resourceKind: 'api',
            language: 'local',
            updatedWithin: 'local',
            tech: 'local',
            minRelevance: 'local',
            savedState: 'local',
          },
        },
      ],
      results: [
        {
          id: 'hf:dataset:deepfake-bench',
          externalId: 'dataset:DeepfakeBench',
          source: 'huggingface',
          resourceKind: 'dataset',
          saveResourceType: 'dataset',
          title: 'DeepfakeBench Dataset',
          description: 'Benchmark dataset for deepfake video detection research.',
          canonicalUrl: 'https://huggingface.co/datasets/DeepfakeBench',
          author: 'bench',
          topics: ['deepfake', 'video', 'dataset'],
          publishedAt: null,
          updatedAt: null,
          license: null,
          hasDocumentation: null,
          nativeMetrics: {},
          lastVerifiedAt: RECENT_ISO,
          metricAvailability: {},
          relevanceScore: 80,
          relevanceTier: 'strong',
          relevanceExplanation: 'Matches deepfake dataset',
          evidenceSnippet: null,
          qualityScore: null,
          qualityExplanation: 'Quality unavailable: no verifiable source signals were returned.',
          qualitySignalsUsed: [],
          qualitySignalsMissing: ['downloads', 'likes'],
          normalizedPopularity: null,
          maintenanceScore: null,
        },
      ],
    });

    const res = await runDeterministicIntelligence(
      { idea_prompt: 'Build a deepfake video detection dataset benchmark prototype' },
      {
        getLibraryResources: async () => {
          throw new Error('DB offline');
        },
        getEcosystemTools: async () => {
          throw new Error('Registry timeout');
        },
        runDiscovery: customDiscovery,
      },
    );

    assert.ok(res.warnings.some((w) => w.includes('DB offline')));
    assert.ok(res.warnings.some((w) => w.includes('Registry timeout')));
    const ds = res.recommendations.find((r) => r.bucket === 'dataset');
    assert.ok(ds);
    assert.equal(ds.quality_score, null);
    assert.equal(ds.quality_breakdown.score, null);
    assert.equal(ds.antigravity_mode, 'not_applicable');
    assert.equal(ds.claude_code_mode, 'not_applicable');
  });

  it('uses word-boundary matching so short terms like "ai" and "go" never match unrelated substrings', async () => {
    const response: DiscoveryResponse = {
      intent: analyzeProjectRequirements({ idea_prompt: 'Build a Go CLI tool for AI workflows' }).base_intent,
      totalBeforeFilter: 1,
      cacheHitAny: false,
      executedAt: RECENT_ISO,
      statuses: [
        {
          source: 'github',
          label: 'GitHub',
          status: 'ok',
          count: 1,
          cached: false,
          latencyMs: 10,
          filterOrigins: {
            query: 'api',
            resourceKind: 'api',
            language: 'local',
            updatedWithin: 'local',
            tech: 'local',
            minRelevance: 'local',
            savedState: 'local',
          },
        },
      ],
      results: [
        {
          id: 'github:unrelated-substr',
          externalId: '555000',
          source: 'github',
          resourceKind: 'repo',
          saveResourceType: 'tool',
          title: 'example/email-goal-cargo',
          description: 'Maintains daily email drafts and cargo goal templates for teams.',
          canonicalUrl: 'https://github.com/example/email-goal-cargo',
          author: 'example',
          topics: ['email', 'cargo', 'goal'],
          publishedAt: RECENT_ISO,
          updatedAt: RECENT_ISO,
          license: 'MIT',
          hasDocumentation: true,
          nativeMetrics: { stars: 500, forks: 40, archived: false, language: 'Ruby' },
          lastVerifiedAt: RECENT_ISO,
          metricAvailability: { stars: true },
          relevanceScore: 10,
          relevanceTier: 'weak',
          relevanceExplanation: 'Low overlap',
          evidenceSnippet: null,
          qualityScore: 80,
          qualityExplanation: 'Quality 80/100',
          qualitySignalsUsed: ['stars'],
          qualitySignalsMissing: [],
          normalizedPopularity: 1,
          maintenanceScore: 100,
        },
      ],
    };

    const res = await runDeterministicIntelligence(
      { idea_prompt: 'Build a Go CLI tool for AI workflows' },
      { runDiscovery: async () => response },
      { minRelevanceScore: 0 },
    );

    const unrelated = res.recommendations.find((r) => r.source_url === 'https://github.com/example/email-goal-cargo');
    assert.equal(unrelated, undefined);
    const toolEmpty = res.empty_categories.find((e) => e.bucket === 'tool');
    assert.ok(toolEmpty);
    assert.match(toolEmpty.reason, /below the relevance threshold|No verified/i);
  });

  it('gives Library priority over Registry and Live Discovery while enriching ownership with Registry metadata', async () => {
    const libSupa = makeLibraryItem({
      id: 'lib-supa-priority',
      url: 'https://mcp.supabase.com/mcp',
      normalized_url: 'mcp.supabase.com/mcp',
      title: 'Supabase MCP (Saved)',
      source_platform: 'web',
      external_id: 'supabase-mcp',
      description: 'My saved Supabase MCP server for PostgreSQL schemas.',
      readme_content: null,
      source_metadata: {},
    });

    const liveSupa: DiscoveryResponse = {
      intent: analyzeProjectRequirements({ idea_prompt: 'Supabase PostgreSQL MCP server' }).base_intent,
      totalBeforeFilter: 1,
      cacheHitAny: false,
      executedAt: RECENT_ISO,
      statuses: [
        {
          source: 'github',
          label: 'GitHub',
          status: 'ok',
          count: 1,
          cached: false,
          latencyMs: 5,
          filterOrigins: {
            query: 'api',
            resourceKind: 'api',
            language: 'local',
            updatedWithin: 'local',
            tech: 'local',
            minRelevance: 'local',
            savedState: 'local',
          },
        },
      ],
      results: [
        {
          id: 'github:supabase-mcp-dup',
          externalId: 'supabase-mcp',
          source: 'github',
          resourceKind: 'repo',
          saveResourceType: 'mcp',
          title: 'Supabase MCP (Live)',
          description: 'Live API Supabase MCP entry.',
          canonicalUrl: 'https://mcp.supabase.com/mcp',
          author: 'supabase',
          topics: ['supabase', 'mcp'],
          publishedAt: RECENT_ISO,
          updatedAt: RECENT_ISO,
          license: 'MIT',
          hasDocumentation: true,
          nativeMetrics: { stars: 999 },
          lastVerifiedAt: RECENT_ISO,
          metricAvailability: {},
          relevanceScore: 80,
          relevanceTier: 'strong',
          relevanceExplanation: 'Matches supabase mcp',
          evidenceSnippet: null,
          qualityScore: 90,
          qualityExplanation: 'Quality 90/100',
          qualitySignalsUsed: ['stars'],
          qualitySignalsMissing: [],
          normalizedPopularity: 1,
          maintenanceScore: 95,
        },
      ],
    };

    const res = await runDeterministicIntelligence(
      {
        idea_prompt: 'Build a Supabase PostgreSQL app with MCP server using Antigravity and Claude Code',
        preferred_agents: ['antigravity', 'claude_code'],
      },
      {
        getLibraryResources: async () => [libSupa],
        getEcosystemTools: async () => [makeRegistryTool()],
        getUserToolStates: async () => [
          {
            id: 'state-installed-1',
            canonical_key: 'ecosystem:supabase-mcp',
            resource_id: libSupa.id,
            ecosystem_tool_id: '00000000-0000-4000-8000-000000000001',
            project_id: null,
            install_state: 'installed',
            install_scope: 'global',
          },
        ],
        runDiscovery: async () => liveSupa,
      },
    );

    const matches = res.recommendations.filter((r) => r.source_url === 'https://mcp.supabase.com/mcp');
    assert.equal(matches.length, 1);
    const merged = matches[0];
    assert.equal(merged.verification_level, 'user_library');
    assert.equal(merged.resource_id, libSupa.id);
    assert.equal(merged.ecosystem_tool_id, '00000000-0000-4000-8000-000000000001');
    assert.equal(merged.antigravity_mode, 'native_marketplace');
    assert.equal(merged.antigravity_command, 'agy plugin install supabase@antigravity-plugins-partners');
    assert.equal(merged.claude_code_mode, 'generic_mcp');
    assert.equal(merged.availability_state, 'installed');
    assert.ok(merged.also_seen_in.includes('registry_verified'));
    assert.ok(merged.also_seen_in.includes('live_api_verified'));
  });

  it('ranks higher relevance above higher quality (including null quality) and explains empty buckets', () => {
    const base: RecommendationItem = {
      bucket: 'library',
      title: 'High-relevance / unknown-quality library',
      source_url: 'https://example.org/high-rel',
      source_platform: 'web',
      external_id: null,
      resource_id: 'res-a',
      ecosystem_tool_id: null,
      integration_mode: 'manual_install',
      antigravity_mode: 'not_applicable',
      antigravity_setup: null,
      antigravity_command: null,
      claude_code_mode: 'not_applicable',
      claude_code_setup: null,
      claude_code_command: null,
      supported_agents: [],
      verification_level: 'user_library',
      relevance_score: 88,
      quality_score: null,
      purpose: 'Directly matches required capability.',
      relevance_reason: 'Relevance 88/100 (strong).',
      compatibility_tags: [],
      setup_method: 'Review upstream docs.',
      setup_command: null,
      limitations: 'No quality metadata.',
      metadata: {},
      user_decision: 'none',
      availability_state: 'saved',
      install_state: null,
      relevance_tier: 'strong',
      relevance_breakdown: {
        score: 88,
        tier: 'strong',
        explanation: 'Relevance 88/100 (strong).',
        requirement_match: 30,
        capability_coverage: 30,
        context_suitability: 15,
        technical_compatibility: 13,
        exclusion_penalty: 0,
        matched_capability_ids: ['supporting-libraries'],
        matched_terms: ['python'],
      },
      quality_breakdown: {
        score: null,
        explanation: 'Quality unknown.',
        signals_used: [],
        signals_missing: ['source reliability'],
        source_reliability: null,
        documentation_quality: null,
        maintenance_evidence: null,
        verification_confidence: null,
      },
      evidence: [],
      also_seen_in: [],
    };

    const lowerRelHighQuality: RecommendationItem = {
      ...base,
      title: 'Lower-relevance / high-quality library',
      source_url: 'https://example.org/high-qual',
      resource_id: 'res-b',
      relevance_score: 58,
      quality_score: 98,
      relevance_tier: 'partial',
      relevance_breakdown: { ...base.relevance_breakdown, score: 58, tier: 'partial' },
      quality_breakdown: { ...base.quality_breakdown, score: 98, explanation: 'Quality 98/100.' },
    };

    const weakUnrelated: RecommendationItem = {
      ...base,
      bucket: 'paper',
      title: 'Unrelated weak paper',
      source_url: 'https://example.org/weak-paper',
      resource_id: 'res-c',
      relevance_score: 20,
      quality_score: 95,
      relevance_tier: 'weak',
      relevance_breakdown: { ...base.relevance_breakdown, score: 20, tier: 'weak' },
      quality_breakdown: { ...base.quality_breakdown, score: 95, explanation: 'Quality 95/100.' },
    };

    const ranked = rankAndFilterRecommendations(
      [lowerRelHighQuality, base, weakUnrelated],
      ['library', 'paper'],
      [],
    );

    assert.equal(ranked.byBucket.library.length, 2);
    assert.equal(ranked.byBucket.library[0].title, 'High-relevance / unknown-quality library');
    assert.equal(ranked.byBucket.library[0].quality_score, null);
    assert.equal(ranked.byBucket.library[1].quality_score, 98);
    assert.equal(ranked.byBucket.paper.length, 0);
    assert.equal(ranked.emptyCategories.length, 1);
    assert.equal(ranked.emptyCategories[0].bucket, 'paper');
    assert.match(ranked.emptyCategories[0].reason, /below the relevance threshold/i);
  });
});
