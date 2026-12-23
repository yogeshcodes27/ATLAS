import type { GitHubMetadata } from '@/types/database';

export interface ClassificationResult {
  primary_category_slug: string;
  secondary_category_slugs: string[];
  suggested_tags: string[];
  /** Deterministic heuristic score (0.00 - 1.00) */
  confidence: number;
  explanation: string;
  source_signals: Record<string, string[]>;
}

interface CategoryRule {
  slug: string;
  label: string;
  terms: string[];
  languages?: string[];
  /** Exclude from primary if only generic language matches */
  minScoreForPrimary?: number;
}

const CATEGORY_RULES: CategoryRule[] = [
  {
    slug: 'mcp',
    label: 'MCP Servers',
    terms: [
      'mcp',
      'model context protocol',
      'mcp server',
      'mcp-server',
      'mcp tool',
      'stdio transport',
      'fastmcp',
      'mcp client',
    ],
  },
  {
    slug: 'skill',
    label: 'Agent Skills',
    terms: [
      'agent skill',
      'agent-skills',
      'skill.md',
      'claude code skill',
      'coding agent skill',
      'prompt workflow',
      'slash command',
      'spec-driven',
      'meta-prompting',
      'context engineering',
    ],
  },
  {
    slug: 'ai_tool',
    label: 'AI & Assistants',
    terms: [
      'llm',
      'ai agent',
      'coding agent',
      'rag',
      'embedding',
      'vector search',
      'openai',
      'anthropic',
      'gemini',
      'langchain',
      'langgraph',
      'ollama',
      'transformer',
      'inference',
      'fine-tuning',
      'evaluation harness',
      'copilot',
      'chatgpt',
      'claude code',
      'autonomous agent',
    ],
  },
  {
    slug: 'ui_design',
    label: 'UI & Design',
    terms: [
      'component library',
      'ui library',
      'design system',
      'tailwind',
      'shadcn',
      'radix',
      'aria',
      'accessible components',
      'css framework',
      'typography',
      'icons',
      'animation library',
      'node editor',
      'flow editor',
      'react flow',
      'canvas ui',
      'figma',
      'theme',
    ],
  },
  {
    slug: 'framework',
    label: 'Frameworks & Libs',
    terms: [
      'framework',
      'sdk',
      'react library',
      'runtime',
      'orm',
      'state management',
      'router',
      'bundler',
      'compiler',
      'validator',
      'schema validation',
      'middleware',
      'plugin architecture',
      'api client',
    ],
  },
  {
    slug: 'tool',
    label: 'Developer Tools',
    terms: [
      'cli',
      'command-line',
      'linter',
      'formatter',
      'debugger',
      'terminal',
      'package manager',
      'build tool',
      'devtool',
      'developer tool',
      'browser automation',
      'playwright',
      'puppeteer',
      'testing',
      'benchmark',
      'monitoring',
      'docker',
      'kubernetes',
      'version control',
      'profiler',
    ],
  },
  {
    slug: 'dataset',
    label: 'Datasets',
    terms: [
      'dataset',
      'benchmark suite',
      'corpus',
      'training data',
      'evaluation dataset',
      'parquet',
      'huggingface dataset',
      'labeled data',
      'csv data',
      'annotations',
    ],
  },
  {
    slug: 'paper',
    label: 'Research Papers',
    terms: [
      'arxiv',
      'paper',
      'abstract',
      'bibtex',
      'citation',
      'neurips',
      'icml',
      'iclr',
      'cvpr',
      'acl',
      'official implementation of',
      'proceedings',
    ],
  },
  {
    slug: 'docs',
    label: 'Documentation',
    terms: [
      'documentation',
      'specification',
      'rfc',
      'api reference',
      'handbook',
      'cheatsheet',
      'cheat sheet',
      'style guide',
      'best practices',
      'roadmap',
    ],
  },
  {
    slug: 'tutorial',
    label: 'Tutorials',
    terms: [
      'tutorial',
      'course',
      'workshop',
      'step-by-step',
      'learn ',
      'guide to',
      'walkthrough',
      'bootcamp',
      'examples and tutorials',
      'crash course',
    ],
  },
  {
    slug: 'opensource',
    label: 'Open Source',
    terms: [
      'open-source alternative',
      'self-hosted',
      'firebase alternative',
      'self hosted',
      'apache-2.0',
      'mit license',
      'backend as a service',
      'baas',
    ],
  },
];

const GENERIC_TAG_STOP_LIST = new Set([
  'awesome',
  'project',
  'app',
  'code',
  'main',
  'github',
  'repo',
  'repository',
  'software',
  'demo',
  'example',
  'examples',
  'test',
  'dev',
  'web',
  'src',
  'docs',
  'readme',
  'open-source',
  'opensource',
  'library',
  'lib',
  'tool',
  'tools',
  'javascript',
  'typescript',
  'python',
  'rust',
  'go',
]);

export function extractReadmeSections(readme: string | null | undefined): {
  headings: string;
  intro: string;
  body: string;
} {
  if (!readme) return { headings: '', intro: '', body: '' };
  const lines = readme.split(/\r?\n/);
  const headingLines = lines
    .filter((line) => /^#{1,3}\s+/.test(line.trim()))
    .map((line) => line.replace(/^#{1,3}\s+/, '').trim())
    .slice(0, 30);

  // Strip fenced code blocks from prose analysis so random examples don't distort classification
  const withoutCode = readme.replace(/```[\s\S]*?```/g, ' ');
  return {
    headings: headingLines.join(' \n '),
    intro: withoutCode.slice(0, 1600),
    body: withoutCode.slice(1600, 14000),
  };
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesTerm(text: string, term: string): boolean {
  if (!text) return false;
  const clean = term.trim().toLowerCase();
  if (!clean) return false;
  if (clean.includes(' ') || clean.includes('-') || clean.includes('.')) {
    return text.includes(clean);
  }
  const re = new RegExp(`\\b${escapeRegExp(clean)}\\b`, 'i');
  return re.test(text);
}

export function normalizeSuggestedTags(raw: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of raw) {
    const clean = t.trim().toLowerCase().replace(/^#/, '');
    if (!clean || clean.length < 2 || clean.length > 36) continue;
    if (GENERIC_TAG_STOP_LIST.has(clean)) continue;
    if (seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= 6) break;
  }
  return out;
}

/**
 * Deterministic multi-signal resource classifier.
 * Never relies on repository name alone, and cites exact matched evidence.
 */
export function classifyResource(input: {
  title: string;
  description?: string | null;
  metadata?: GitHubMetadata;
  readme?: string | null;
}): ClassificationResult {
  const nameLower = input.title.toLowerCase();
  const descLower = (input.description ?? '').toLowerCase();
  const topics = (input.metadata?.topics ?? []).map((t) => t.toLowerCase());
  const topicsText = topics.join(' ');
  const languageLower = (input.metadata?.language ?? '').toLowerCase();

  const sections = extractReadmeSections(input.readme);
  const headingsLower = sections.headings.toLowerCase();
  const introLower = sections.intro.toLowerCase();
  const bodyLower = sections.body.toLowerCase();

  interface ScoredCategory {
    slug: string;
    label: string;
    score: number;
    descTopicScore: number;
    readmeScore: number;
    signals: string[];
  }

  const scored: ScoredCategory[] = [];

  for (const rule of CATEGORY_RULES) {
    let score = 0;
    let descTopicScore = 0;
    let readmeScore = 0;
    const signals: string[] = [];
    let bodyHits = 0;

    for (const term of rule.terms) {
      if (matchesTerm(topicsText, term)) {
        score += 3.0;
        descTopicScore += 3.0;
        signals.push(`topic:${term}`);
      }
      if (matchesTerm(descLower, term)) {
        score += 2.5;
        descTopicScore += 2.5;
        signals.push(`description:${term}`);
      }
      if (matchesTerm(headingsLower, term)) {
        score += 2.0;
        readmeScore += 2.0;
        signals.push(`heading:${term}`);
      }
      if (matchesTerm(introLower, term)) {
        score += 1.8;
        readmeScore += 1.8;
        signals.push(`readme-intro:${term}`);
      } else if (bodyHits < 3 && matchesTerm(bodyLower, term)) {
        score += 1.0;
        readmeScore += 1.0;
        bodyHits += 1;
        signals.push(`readme:${term}`);
      }
      // Repo name contributes minimal tie-breaker weight — never classifies alone
      if (matchesTerm(nameLower, term)) {
        score += 0.5;
      }
    }

    if (rule.languages && languageLower && rule.languages.includes(languageLower) && score > 0) {
      score += 0.8;
      signals.push(`language:${languageLower}`);
    }

    // Require non-name evidence (signals.length > 0)
    if (score >= 1.8 && signals.length > 0) {
      scored.push({
        slug: rule.slug,
        label: rule.label,
        score,
        descTopicScore,
        readmeScore,
        signals: Array.from(new Set(signals)).slice(0, 6),
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);

  const suggestedTags = normalizeSuggestedTags([
    ...topics,
    ...scored.slice(0, 2).flatMap((s) =>
      s.signals
        .map((sig) => sig.split(':').slice(1).join(':'))
        .filter((term) => term.length <= 24 && !term.includes(' ')),
    ),
  ]);

  if (scored.length === 0 || scored[0].score < 2.2) {
    return {
      primary_category_slug: 'repo',
      secondary_category_slugs: [],
      suggested_tags: suggestedTags,
      confidence: 0.25,
      explanation:
        'Low heuristic confidence — limited category signals in metadata or README. Defaulted to GitHub Repos; feel free to assign categories manually.',
      source_signals: {},
    };
  }

  const top = scored[0];
  const secondaries = scored
    .slice(1)
    .filter((s) => s.score >= Math.max(2.5, top.score * 0.4))
    .slice(0, 3);

  // Heuristic confidence bounded between 0.35 and 0.95
  const rawConf = Math.min(0.95, 0.32 + top.score / 18);
  const confidence = Math.round(rawConf * 100) / 100;

  const sourceSignals: Record<string, string[]> = {};
  for (const s of [top, ...secondaries]) {
    sourceSignals[s.slug] = s.signals;
  }

  const topEvidence = top.signals
    .slice(0, 3)
    .map((sig) => {
      const [where, what] = sig.split(':');
      return `${where} ("${what}")`;
    })
    .join(', ');

  let explanation = `Suggested ${top.label}`;
  if (secondaries.length > 0) {
    explanation += ` (also ${secondaries.map((s) => s.label).join(', ')})`;
  }
  explanation += ` based on ${topEvidence}.`;

  // Explicitly call out when README evidence overrides a sparse/different short description
  if (top.readmeScore > top.descTopicScore * 1.5 && top.readmeScore >= 3.5) {
    explanation += ' Note: strong README evidence weighed more heavily than the short description.';
  }

  return {
    primary_category_slug: top.slug,
    secondary_category_slugs: secondaries.map((s) => s.slug),
    suggested_tags: suggestedTags,
    confidence,
    explanation,
    source_signals: sourceSignals,
  };
}
