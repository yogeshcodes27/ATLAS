import type { DiscoveryResourceKind, DiscoverySourceId } from './discovery/types';

export interface SearchIntent {
  rawQuery: string;
  purpose: string;
  resourceType: string | null;
  capabilities: string[];
  /** Search terms expanded from capabilities/synonyms */
  expandedConcepts: string[];
  technologies: string[];
  language: string | null;
  integrations: string[];
  openSourceOnly: boolean;
  exclusions: string[];
  /** Clean core terms (stopwords removed) */
  coreTerms: string[];
  /** Multi-source discovery targets inferred from plain-English request */
  targetResourceKinds?: DiscoveryResourceKind[];
  targetPlatforms?: DiscoverySourceId[];
}

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'for', 'to', 'of', 'in', 'on', 'with', 'and', 'or', 'that',
  'can', 'using', 'use', 'used', 'by', 'from', 'are', 'is', 'be', 'as', 'at',
  'find', 'search', 'show', 'me', 'give', 'want', 'need', 'looking', 'best',
  'good', 'top', 'tools', 'tool', 'libraries', 'library', 'projects', 'project',
  'apps', 'app', 'applications', 'application', 'repositories', 'repos', 'repo',
  'packages', 'package', 'alternatives', 'alternative', 'open', 'source', 'open-source',
  'free', 'which', 'what', 'how', 'my', 'very', 'some', 'any', 'into', 'like',
  'research', 'paper', 'papers', 'dataset', 'datasets', 'implementation', 'implementations',
  'model', 'models', 'space', 'spaces', 'discussion', 'discussions', 'support', 'supports',
  'supporting', 'detecting', 'finding', 'building',
]);

const LANGUAGE_MAP: Record<string, string> = {
  python: 'Python',
  typescript: 'TypeScript',
  javascript: 'JavaScript',
  rust: 'Rust',
  go: 'Go',
  golang: 'Go',
  cpp: 'C++',
  'c++': 'C++',
  csharp: 'C#',
  'c#': 'C#',
  java: 'Java',
  kotlin: 'Kotlin',
  swift: 'Swift',
  ruby: 'Ruby',
  php: 'PHP',
  zig: 'Zig',
};

const KNOWN_TECHNOLOGIES = [
  'react', 'vue', 'svelte', 'angular', 'nextjs', 'next.js', 'node', 'nodejs', 'node.js',
  'deno', 'bun', 'express', 'fastapi', 'django', 'flask', 'postgresql', 'postgres',
  'mysql', 'sqlite', 'duckdb', 'mongodb', 'redis', 'supabase', 'firebase', 'graphql',
  'grpc', 'docker', 'kubernetes', 'terraform', 'tailwind', 'webgl', 'webgpu', 'wasm',
  'playwright', 'puppeteer', 'selenium', 'langchain', 'langgraph', 'ollama', 'pytorch',
  'tensorflow', 'pandas', 'geopandas', 'rasterio', 'opencv', 'mcp',
];

const KNOWN_INTEGRATIONS = [
  'postgresql', 'postgres', 'mysql', 'sqlite', 'mongodb', 'redis', 'firebase',
  'supabase', 'slack', 'github', 'gitlab', 'notion', 'linear', 'jira', 'stripe',
  'figma', 'playwright', 'puppeteer', 'chrome', 'browser', 'aws', 's3', 'bigquery',
  'snowflake', 'kafka', 'elasticsearch', 'qdrant', 'pgvector',
];

interface ConceptPattern {
  match: RegExp;
  label: string;
  resourceType?: string;
  capabilities: string[];
  expanded: string[];
  integrations?: string[];
  openSourceOnly?: boolean;
}

const CONCEPT_PATTERNS: ConceptPattern[] = [
  {
    match: /\bmcp\b|model context protocol/i,
    label: 'MCP server',
    resourceType: 'mcp',
    capabilities: ['mcp server', 'model context protocol'],
    expanded: ['mcp', 'model-context-protocol'],
  },
  {
    match: /alternative[s]?\s+to\s+firebase|firebase\s+alternative/i,
    label: 'Open-source Firebase alternative',
    resourceType: 'opensource',
    capabilities: ['baas', 'self-hosted backend', 'realtime database', 'auth'],
    expanded: ['backend-as-a-service', 'baas', 'firebase-alternative', 'self-hosted'],
    openSourceOnly: true,
  },
  {
    match: /node[- ]?based\s+editor|node\s+graph|visual\s+workflow|flowchart\s+editor/i,
    label: 'Interactive node-based editor',
    resourceType: 'ui_design',
    capabilities: ['node editor', 'node graph', 'workflow editor', 'flowchart'],
    expanded: ['node-editor', 'react-flow', 'xyflow', 'flowchart', 'diagram', 'canvas'],
  },
  {
    match: /browse\s+website|browser\s+automation|web\s+browsing|control\s+browser|navigate\s+web/i,
    label: 'Browser automation & web agent',
    resourceType: 'ai_tool',
    capabilities: ['browser automation', 'web agent', 'headless browser'],
    expanded: ['browser-use', 'browser-automation', 'playwright', 'web-agent', 'cdp'],
  },
  {
    match: /\bai\s+agent|autonomous\s+agent|coding\s+agent/i,
    label: 'AI agent',
    resourceType: 'ai_tool',
    capabilities: ['ai agent', 'autonomous'],
    expanded: ['ai-agent', 'agent', 'llm-agent'],
  },
  {
    match: /local[- ]?first|offline[- ]?first/i,
    label: 'Local-first software',
    capabilities: ['local-first', 'offline-first', 'sync engine'],
    expanded: ['local-first', 'offline-first', 'crdt', 'sync'],
  },
  {
    match: /note[- ]?taking|knowledge\s+base|pkm|second\s+brain/i,
    label: 'Note-taking & knowledge base',
    capabilities: ['note-taking', 'markdown', 'knowledge base'],
    expanded: ['notes', 'note-taking', 'knowledge-base', 'markdown', 'pkm'],
  },
  {
    match: /satellite.*segmentation|image\s+segmentation|remote\s+sensing/i,
    label: 'Satellite / image segmentation',
    resourceType: 'framework',
    capabilities: ['image segmentation', 'satellite imagery', 'remote sensing'],
    expanded: ['segmentation', 'satellite', 'remote-sensing', 'geospatial', 'earth-observation'],
  },
  {
    match: /natural\s+language.*(query|dataset|sql|database)|text[- ]?to[- ]?sql|chat\s+with\s+(data|csv|db)/i,
    label: 'Natural-language data querying',
    resourceType: 'ai_tool',
    capabilities: ['text-to-sql', 'natural language query', 'dataset analytics'],
    expanded: ['text-to-sql', 'nl2sql', 'natural-language', 'pandasai', 'sql-agent'],
  },
  {
    match: /rag|retrieval[- ]augmented/i,
    label: 'RAG / retrieval',
    resourceType: 'ai_tool',
    capabilities: ['rag', 'retrieval', 'embeddings'],
    expanded: ['rag', 'retrieval-augmented-generation', 'vector-search'],
  },
];

export function extractSearchIntent(rawQuery: string): SearchIntent {
  const trimmed = rawQuery.trim();
  const lower = trimmed.toLowerCase();

  // Extract exclusions ("without X", "not X", "exclude X", "-term")
  const exclusions: string[] = [];
  const exclusionMatches = lower.matchAll(/(?:without|exclude|excluding|not)\s+([a-z0-9.#+-]+)/gi);
  for (const m of exclusionMatches) {
    if (m[1]) exclusions.push(m[1].toLowerCase());
  }
  const dashExclusions = lower.matchAll(/\s-([a-z0-9_-]{2,})/gi);
  for (const m of dashExclusions) {
    if (m[1]) exclusions.push(m[1].toLowerCase());
  }

  const openSourceOnly =
    /open[- ]?source|self[- ]?hosted|\bfoss\b|alternative[s]?\s+to/i.test(lower);

  let language: string | null = null;
  for (const [key, val] of Object.entries(LANGUAGE_MAP)) {
    const re = new RegExp(`(^|[^a-z0-9])${key.replace('+', '\\+')}([^a-z0-9]|$)`, 'i');
    if (re.test(lower)) {
      language = val;
      break;
    }
  }

  const technologies = Array.from(
    new Set(
      KNOWN_TECHNOLOGIES.filter((tech) => {
        const re = new RegExp(`(^|[^a-z0-9])${tech.replace('.', '\\.')}([^a-z0-9]|$)`, 'i');
        return re.test(lower);
      }).map((t) => (t === 'postgres' ? 'postgresql' : t === 'nodejs' || t === 'node.js' ? 'node' : t)),
    ),
  );

  const integrations = Array.from(
    new Set(
      KNOWN_INTEGRATIONS.filter((intg) => {
        const re = new RegExp(`(^|[^a-z0-9])${intg}([^a-z0-9]|$)`, 'i');
        return re.test(lower);
      }).map((i) => (i === 'postgres' ? 'postgresql' : i)),
    ),
  );

  const capabilities: string[] = [];
  const expandedConcepts: string[] = [];
  const matchedLabels: string[] = [];
  let resourceType: string | null = null;

  for (const pat of CONCEPT_PATTERNS) {
    if (pat.match.test(lower)) {
      matchedLabels.push(pat.label);
      capabilities.push(...pat.capabilities);
      expandedConcepts.push(...pat.expanded);
      if (pat.resourceType && !resourceType) resourceType = pat.resourceType;
      if (pat.integrations) integrations.push(...pat.integrations);
    }
  }

  // Fallback resourceType inference if no concept pattern matched
  if (!resourceType) {
    if (/\bpaper|arxiv|research\b/i.test(lower)) resourceType = 'paper';
    else if (/\bdataset|benchmark\b/i.test(lower)) resourceType = 'dataset';
    else if (/\bui|component|editor|chart|design\b/i.test(lower)) resourceType = 'ui_design';
    else if (/\bframework|sdk|library\b/i.test(lower)) resourceType = 'framework';
    else if (/\bcli|terminal|linter|debugger|tool\b/i.test(lower)) resourceType = 'tool';
  }

  // Core tokens (exclude stopwords, exclusions, and "alternative to X" target when open-source alternative)
  const isFirebaseAlt = /alternative[s]?\s+to\s+firebase|firebase\s+alternative/i.test(lower);
  const rawTokens = lower
    .replace(/[^\w\s+#.-]/g, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/^-+/, '').trim())
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t) && !exclusions.includes(t));

  const coreTerms = Array.from(
    new Set(
      rawTokens.filter((t) => {
        if (isFirebaseAlt && t === 'firebase') return false;
        return true;
      }),
    ),
  ).slice(0, 8);

  const purpose =
    matchedLabels.length > 0
      ? matchedLabels.join(' + ')
      : coreTerms.length > 0
        ? coreTerms.join(' ')
        : trimmed;

  // Multi-source routing: keep defaults broad without wasting quota on irrelevant APIs
  const wantsPapers = /\b(paper|papers|research|study|studies|literature|academic|journal|doi|citation|citations|arxiv)\b/i.test(lower);
  const wantsDatasets = /\b(dataset|datasets|corpus|benchmark|benchmarks|training\s+data)\b/i.test(lower);
  const wantsModels = /\b(model|models|checkpoint|weights|fine[- ]?tuned|embedding|classifier|detector|llm)\b/i.test(lower);
  const wantsSpaces = /\b(space|spaces|demo|live\s+demo|playground)\b/i.test(lower);
  const wantsRepos = /\b(repo|repos|repository|repositories|library|libraries|framework|implementation|implementations|code|github|open[- ]?source|self[- ]?hosted|mcp|sdk|cli|editor|package|alternative|alternatives)\b/i.test(lower);
  const wantsTools = /\b(tool|tools|product|products|app|apps|platform|saas|alternative|alternatives)\b/i.test(lower);
  const wantsDiscussions = /\b(how\s+to|error|fix|issue|debug|best\s+practice|question|discussion|stack\s*overflow|vs|compare|alternative|alternatives)\b/i.test(lower);

  const targetResourceKinds = new Set<DiscoveryResourceKind>();
  const targetPlatforms = new Set<DiscoverySourceId>();

  if (wantsPapers) {
    targetResourceKinds.add('paper');
    targetPlatforms.add('openalex');
    targetPlatforms.add('crossref');
  }
  if (wantsDatasets) {
    targetResourceKinds.add('dataset');
    targetPlatforms.add('huggingface');
  }
  if (wantsModels) {
    targetResourceKinds.add('model');
    targetPlatforms.add('huggingface');
  }
  if (wantsSpaces) {
    targetResourceKinds.add('space');
    targetPlatforms.add('huggingface');
  }
  if (wantsRepos || (!wantsPapers && !wantsDatasets && !wantsModels && !wantsSpaces)) {
    targetResourceKinds.add('repo');
    targetPlatforms.add('github');
  }
  if (wantsTools) {
    targetResourceKinds.add('tool');
    targetPlatforms.add('producthunt');
  }
  if (wantsDiscussions || (!wantsPapers && !wantsDatasets && !wantsModels)) {
    targetResourceKinds.add('discussion');
    targetPlatforms.add('stackexchange');
  }
  // Always include Hugging Face for AI / ML / deepfake / vision / NLP queries even without explicit "model" word
  if (/\b(ai|ml|deepfake|detection|segmentation|vision|nlp|transformer|diffusion|rag|video\s+detect)\b/i.test(lower)) {
    targetResourceKinds.add('model');
    targetResourceKinds.add('dataset');
    targetPlatforms.add('huggingface');
  }
  // Ensure research + implementation queries activate OpenAlex/Crossref alongside GitHub/HF
  if (/\b(deepfake|segmentation|satellite|benchmark|algorithm|detection)\b/i.test(lower) && !wantsPapers) {
    targetResourceKinds.add('paper');
    targetPlatforms.add('openalex');
    targetPlatforms.add('crossref');
  }

  return {
    rawQuery: trimmed,
    purpose,
    resourceType,
    capabilities: Array.from(new Set(capabilities)),
    expandedConcepts: Array.from(new Set(expandedConcepts)),
    technologies,
    language,
    integrations: Array.from(new Set(integrations)),
    openSourceOnly,
    exclusions: Array.from(new Set(exclusions)),
    coreTerms,
    targetResourceKinds: Array.from(targetResourceKinds),
    targetPlatforms: Array.from(targetPlatforms),
  };
}
