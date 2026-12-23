import { extractSearchIntent } from '@/lib/intent';
import type { IntelligenceInput, ProjectRequirements } from './types';

function collectMatches(text: string, dictionary: { match: RegExp; value: string }[]): string[] {
  const out = new Set<string>();
  for (const entry of dictionary) {
    if (entry.match.test(text)) out.add(entry.value);
  }
  return Array.from(out);
}

const DOMAIN_RULES: { match: RegExp; value: string }[] = [
  { match: /\b(deepfake|computer\s+vision|image\s+segmentation|satellite|remote\s+sensing|object\s+detection|medical\s+imag)/i, value: 'computer-vision-research' },
  { match: /\b(mcp|coding\s+agent|agent\s+skill|developer\s+playground|devtools|dev\s+tool|ide\s+plugin|linter|debugger|cli\s+tool)/i, value: 'developer-tooling' },
  { match: /\b(rag|llm|chatbot|ai\s+agent|autonomous\s+agent|text[- ]?to[- ]?sql|fine[- ]?tun|embedding)/i, value: 'ai-applications' },
  { match: /\b(analytics|dashboard|bi\b|dataset|data\s+pipeline|etl|sql\s+query|csv|parquet)/i, value: 'data-analytics' },
  { match: /\b(note[- ]?taking|knowledge\s+base|pkm|second\s+brain|todo|task\s+manager|calendar|productivity)/i, value: 'productivity' },
  { match: /\b(e[- ]?commerce|marketplace|checkout|billing|stripe|saas|subscription)/i, value: 'web-saas' },
  { match: /\b(paper|research|literature|academic|benchmark|citation|arxiv|study)/i, value: 'academic-research' },
  { match: /\b(design\s+system|ui\s+library|node[- ]?based\s+editor|flowchart|canvas|webgl|webgpu)/i, value: 'ui-graphics' },
  { match: /\b(web\s+app|website|portal|blog|cms|frontend|full[- ]?stack)/i, value: 'web-application' },
];

const PROJECT_TYPE_RULES: { match: RegExp; value: string }[] = [
  { match: /\bmcp\s+server|model\s+context\s+protocol\s+server\b/i, value: 'mcp-server' },
  { match: /\bagent\s+skill|skill\.md|workflow\s+pack\b/i, value: 'agent-skill' },
  { match: /\bcli\b|command[- ]?line\s+(?:tool|app|utility)\b/i, value: 'cli-tool' },
  { match: /\b(library|package|sdk|component\s+library|ui\s+kit)\b/i, value: 'library-sdk' },
  { match: /\b(browser\s+extension|chrome\s+extension|vscode\s+extension|ide\s+plugin)\b/i, value: 'extension-plugin' },
  { match: /\b(research\s+prototype|deepfake\s+detect|segmentation|ml\s+model|benchmark)\b/i, value: 'ml-research-prototype' },
  { match: /\b(api|backend|microservice|rest\s+api|graphql\s+api|edge\s+function)\b/i, value: 'api-backend' },
  { match: /\b(mobile\s+app|android|ios|react\s+native|flutter)\b/i, value: 'mobile-app' },
  { match: /\b(desktop\s+app|electron|tauri)\b/i, value: 'desktop-app' },
  { match: /\b(web\s+app|website|saas|dashboard|portal|full[- ]?stack)\b/i, value: 'web-application' },
  { match: /\b(paper|literature\s+review|research\s+study)\b/i, value: 'research-study' },
  { match: /\b(automation|workflow|pipeline|scraper|browser\s+agent)\b/i, value: 'automation-workflow' },
];

const FRAMEWORK_RULES: { match: RegExp; value: string }[] = [
  { match: /\breact\b/i, value: 'react' },
  { match: /\bnext\.?js\b/i, value: 'nextjs' },
  { match: /\bvue\b/i, value: 'vue' },
  { match: /\bsvelte\b/i, value: 'svelte' },
  { match: /\bangular\b/i, value: 'angular' },
  { match: /\bexpress\b/i, value: 'express' },
  { match: /\bfastapi\b/i, value: 'fastapi' },
  { match: /\bdjango\b/i, value: 'django' },
  { match: /\bflask\b/i, value: 'flask' },
  { match: /\btailwind(?:\s*css)?\b/i, value: 'tailwind' },
  { match: /\bshadcn\b/i, value: 'shadcn' },
  { match: /\bplaywright\b/i, value: 'playwright' },
  { match: /\blanggraph\b/i, value: 'langgraph' },
  { match: /\blangchain\b/i, value: 'langchain' },
  { match: /\bpytorch\b/i, value: 'pytorch' },
  { match: /\btensorflow\b/i, value: 'tensorflow' },
  { match: /\bvite\b/i, value: 'vite' },
  { match: /\btauri\b/i, value: 'tauri' },
  { match: /\belectron\b/i, value: 'electron' },
];

const INFRASTRUCTURE_RULES: { match: RegExp; value: string }[] = [
  { match: /\bdocker\b|container/i, value: 'docker' },
  { match: /\bkubernetes\b|\bk8s\b/i, value: 'kubernetes' },
  { match: /\bterraform\b|\biac\b/i, value: 'terraform' },
  { match: /\baws\b|\bs3\b/i, value: 'aws' },
  { match: /\bcloudflare\b|workers/i, value: 'cloudflare' },
  { match: /\bvercel\b/i, value: 'vercel' },
  { match: /\bedge\s+function/i, value: 'edge-functions' },
  { match: /\bself[- ]?host(?:ed|ing)?\b/i, value: 'self-hosted' },
  { match: /\blocal[- ]?first\b|\boffline[- ]?first\b/i, value: 'local-first' },
  { match: /\bserverless\b/i, value: 'serverless' },
  { match: /\bci\/cd\b|github\s+actions/i, value: 'ci-cd' },
  { match: /\bwebsocket|realtime|real[- ]?time\b/i, value: 'realtime' },
  { match: /\boauth|auth(?:entication)?|rbac|rls\b/i, value: 'auth' },
];

const DATABASE_RULES: { match: RegExp; value: string }[] = [
  { match: /\bsupabase\b/i, value: 'supabase' },
  { match: /\bpostgres(?:ql)?\b/i, value: 'postgresql' },
  { match: /\bsqlite\b/i, value: 'sqlite' },
  { match: /\bduckdb\b/i, value: 'duckdb' },
  { match: /\bmysql\b/i, value: 'mysql' },
  { match: /\bmongodb\b/i, value: 'mongodb' },
  { match: /\bredis\b/i, value: 'redis' },
  { match: /\bfirebase\b/i, value: 'firebase' },
  { match: /\bpgvector\b/i, value: 'pgvector' },
  { match: /\bqdrant\b/i, value: 'qdrant' },
  { match: /\bvector\s+(?:db|database|store|search)\b/i, value: 'vector-database' },
  { match: /\bcrdt\b|sync\s+engine/i, value: 'sync-engine' },
];

const AI_ML_RULES: { match: RegExp; value: string }[] = [
  { match: /\bmcp\b|model\s+context\s+protocol/i, value: 'mcp' },
  { match: /\bai\s+agent|autonomous\s+agent|coding\s+agent/i, value: 'ai-agent' },
  { match: /\bagent\s+skill|skill\.md|context\s+engineering/i, value: 'agent-skills' },
  { match: /\brag\b|retrieval[- ]?augmented/i, value: 'rag' },
  { match: /\bembedding/i, value: 'embeddings' },
  { match: /\bllm\b|large\s+language\s+model|gemini|claude|openai/i, value: 'llm' },
  { match: /\bdeepfake\b/i, value: 'deepfake-detection' },
  { match: /\bimage\s+segmentation|satellite.*segmentation|remote\s+sensing/i, value: 'image-segmentation' },
  { match: /\bcomputer\s+vision|opencv|video\s+detect/i, value: 'computer-vision' },
  { match: /\bnlp\b|natural\s+language|text[- ]?to[- ]?sql/i, value: 'nlp' },
  { match: /\bpytorch\b/i, value: 'pytorch' },
  { match: /\btensorflow\b/i, value: 'tensorflow' },
  { match: /\bhugging\s*face\b/i, value: 'huggingface' },
  { match: /\bollama\b|local\s+llm/i, value: 'local-inference' },
  { match: /\bfine[- ]?tun/i, value: 'fine-tuning' },
];

const DEPLOYMENT_RULES: { match: RegExp; value: string }[] = [
  { match: /\blocal[- ]?first\b/i, value: 'local-first' },
  { match: /\boffline[- ]?first\b|\boffline\b/i, value: 'offline-capable' },
  { match: /\bself[- ]?host(?:ed|ing)?\b/i, value: 'self-hosted' },
  { match: /\bopen[- ]?source\b|\bfoss\b/i, value: 'open-source-only' },
  { match: /\bfree\s+tier\b|\bno\s+paid\b/i, value: 'free-tier' },
  { match: /\bmobile[- ]?first\b|\bresponsive\b/i, value: 'mobile-first' },
  { match: /\bcross[- ]?platform\b/i, value: 'cross-platform' },
  { match: /\bprivacy\b|\bno\s+cloud\b|\bon[- ]?device\b/i, value: 'on-device-privacy' },
  { match: /\bcloud\b|\bhosted\b/i, value: 'cloud-hosted' },
];

const WORKFLOW_RULES: { match: RegExp; value: string }[] = [
  { match: /\bantigravity\b/i, value: 'agent:antigravity' },
  { match: /\bclaude\s*code\b/i, value: 'agent:claude_code' },
  { match: /\be2e\b|end[- ]?to[- ]?end|playwright|ui\s+test|regression/i, value: 'testing-e2e' },
  { match: /\bdevtools|browser\s+debug|performance\s+audit|core\s+web\s+vitals|lighthouse|a11y|accessibility/i, value: 'browser-debugging' },
  { match: /\bgithub\b|pull\s+request|\bpr\s+review\b|code\s+review|issue\s+track/i, value: 'github-pr-workflow' },
  { match: /\bdocs?\s+lookup|up[- ]?to[- ]?date\s+docs|documentation\s+reference|context7/i, value: 'docs-lookup' },
  { match: /\bmigration|schema\s+inspect|\brls\b|row[- ]?level\s+security/i, value: 'db-schema-migrations' },
  { match: /\bfilesystem|local\s+file/i, value: 'local-filesystem-mcp' },
  { match: /\bagent\s+skill|reusable\s+workflow|skill\.md/i, value: 'reusable-agent-skills' },
];

function uniqueStrings(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const val of values) {
    const clean = val.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

/**
 * Deterministic requirement analyzer reusing extractSearchIntent() from src/lib/intent.ts.
 * Never invents unmentioned technologies, databases, or constraints.
 * Explicitly surfaces incomplete or ambiguous prompts in `ambiguities`.
 */
export function analyzeProjectRequirements(input: IntelligenceInput): ProjectRequirements {
  const rawPrompt = input.idea_prompt.trim();
  const contextParts = [
    rawPrompt,
    input.project_context?.title?.trim() ?? '',
    input.project_context?.description?.trim() ?? '',
  ].filter(Boolean);
  const combinedText = contextParts.join(' ');
  const combinedLower = combinedText.toLowerCase();

  // Reuse existing DevAtlas intent extractor rather than duplicating parsing logic
  const baseIntent = extractSearchIntent(combinedText);

  const domain = DOMAIN_RULES.find((r) => r.match.test(combinedText))?.value ?? null;
  const projectType = PROJECT_TYPE_RULES.find((r) => r.match.test(combinedText))?.value ?? null;

  const frameworkPreferences = collectMatches(combinedText, FRAMEWORK_RULES);
  const infrastructureRequirements = collectMatches(combinedText, INFRASTRUCTURE_RULES);
  const databaseRequirements = collectMatches(combinedText, DATABASE_RULES);
  const aiMlRequirements = collectMatches(combinedText, AI_ML_RULES);
  const deploymentConstraints = collectMatches(combinedText, DEPLOYMENT_RULES);
  const workflowRequirements = collectMatches(combinedText, WORKFLOW_RULES);

  // Merge explicit constraints without inventing unrequested restrictions
  if (input.constraints?.local_first && !deploymentConstraints.includes('local-first')) {
    deploymentConstraints.push('local-first');
    if (!infrastructureRequirements.includes('local-first')) infrastructureRequirements.push('local-first');
  }
  if (input.constraints?.self_hosted && !deploymentConstraints.includes('self-hosted')) {
    deploymentConstraints.push('self-hosted');
    if (!infrastructureRequirements.includes('self-hosted')) infrastructureRequirements.push('self-hosted');
  }
  if (input.constraints?.free_tier_only && !deploymentConstraints.includes('free-tier')) {
    deploymentConstraints.push('free-tier');
  }
  const openSourceOnly = Boolean(
    input.constraints?.open_source_only || baseIntent.openSourceOnly,
  );
  if (openSourceOnly && !deploymentConstraints.includes('open-source-only')) {
    deploymentConstraints.push('open-source-only');
  }

  // Note preferred agents explicitly when provided (prioritizing Antigravity / Claude Code)
  const preferredAgents = input.preferred_agents ?? ['antigravity', 'claude_code'];
  for (const agent of preferredAgents) {
    const tag = `agent:${agent}`;
    if (!workflowRequirements.includes(tag) && /\b(agent|coding|mcp|skill|workflow|build|develop)\b/i.test(combinedLower)) {
      workflowRequirements.push(tag);
    }
  }

  const exclusions = uniqueStrings([
    ...baseIntent.exclusions,
    ...(input.constraints?.exclusions ?? []).map((e) => e.toLowerCase()),
  ]);

  const preferredLanguage =
    input.constraints?.preferred_languages?.[0]?.trim() ||
    baseIntent.language ||
    null;

  // Don't invent firebase as a desired DB requirement when user says "alternative to firebase"
  const isFirebaseAlternative = /alternative[s]?\s+to\s+firebase|firebase\s+alternative/i.test(combinedLower);
  const cleanedDbRequirements = isFirebaseAlternative
    ? databaseRequirements.filter((d) => d !== 'firebase')
    : databaseRequirements;

  const technicalRequirements = uniqueStrings([
    ...(preferredLanguage ? [preferredLanguage.toLowerCase()] : []),
    ...baseIntent.technologies.filter((t) => !(isFirebaseAlternative && t === 'firebase')),
    ...baseIntent.integrations.filter((i) => !(isFirebaseAlternative && i === 'firebase')),
    ...frameworkPreferences,
    ...cleanedDbRequirements,
    ...aiMlRequirements,
  ]);

  const requiredCapabilities = uniqueStrings([
    ...baseIntent.capabilities,
    ...(isFirebaseAlternative ? ['baas', 'realtime-database', 'auth', 'self-hosted-backend'] : []),
    ...workflowRequirements.filter((w) => !w.startsWith('agent:')),
  ]);

  const searchableKeywords = uniqueStrings([
    ...baseIntent.coreTerms,
    ...baseIntent.expandedConcepts,
    ...technicalRequirements,
    ...requiredCapabilities,
  ]).slice(0, 20);

  // Detect incomplete or ambiguous prompts honestly without fabricating details
  const ambiguities: string[] = [];
  const wordCount = rawPrompt.split(/\s+/).filter(Boolean).length;
  const hasAnyConcreteSignal =
    frameworkPreferences.length > 0 ||
    cleanedDbRequirements.length > 0 ||
    aiMlRequirements.length > 0 ||
    infrastructureRequirements.length > 0 ||
    baseIntent.capabilities.length > 0 ||
    workflowRequirements.some((w) => !w.startsWith('agent:'));

  if (wordCount < 4) {
    ambiguities.push('Short project description — specify target users, core features, or preferred stack for higher-confidence matches.');
  }
  if (!domain) {
    ambiguities.push('Project domain could not be determined confidently from the description.');
  }
  if (!projectType) {
    ambiguities.push('Project type (web app, CLI, API, MCP server, library, research prototype, etc.) is unspecified.');
  }
  if (!hasAnyConcreteSignal) {
    ambiguities.push('No specific frameworks, databases, capabilities, or workflow needs were detected; recommendations remain intentionally conservative.');
  }
  if (!preferredLanguage && frameworkPreferences.length === 0) {
    ambiguities.push('No programming language or framework preference was stated.');
  }

  const isAmbiguous = !hasAnyConcreteSignal || (!domain && !projectType);

  return {
    raw_prompt: rawPrompt,
    domain,
    project_type: projectType,
    required_capabilities: requiredCapabilities,
    technical_requirements: technicalRequirements,
    framework_preferences: frameworkPreferences,
    infrastructure_requirements: infrastructureRequirements,
    database_requirements: cleanedDbRequirements,
    ai_ml_requirements: aiMlRequirements,
    deployment_constraints: deploymentConstraints,
    workflow_requirements: workflowRequirements,
    preferred_language: preferredLanguage,
    open_source_only: openSourceOnly,
    exclusions,
    searchable_keywords: searchableKeywords,
    is_ambiguous: isAmbiguous,
    ambiguities,
    base_intent: baseIntent,
  };
}
