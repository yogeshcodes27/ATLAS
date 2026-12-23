import type { DiscoveredRepo } from './github';
import { fetchCachedReadmePreview, type CachedReadmeSnippet } from './discovery';
import type { SearchIntent } from './intent';

export type RelevanceTier = 'strong' | 'partial' | 'weak';

export interface EvaluatedCandidate {
  repo: DiscoveredRepo;
  score: number;
  tier: RelevanceTier;
  whyMatches: string;
  evidenceSnippet: string | null;
  readmeEvaluated: boolean;
  cachedReadme: CachedReadmeSnippet | null;
  dimensions: {
    functional: number;
    features: number;
    techCompatibility: number;
    docsEvidence: number;
    maintenance: number;
    availability: number;
  };
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsTerm(text: string, term: string): boolean {
  if (!text || !term) return false;
  const clean = term.trim().toLowerCase();
  if (!clean) return false;
  if (clean.includes(' ') || clean.includes('-') || clean.includes('.')) {
    return text.toLowerCase().includes(clean);
  }
  return new RegExp(`\\b${escapeRegExp(clean)}\\b`, 'i').test(text);
}

/**
 * Extract one real, verbatim sentence/line from README prose matching any key term.
 * Never fabricates text or returns raw code/image markup.
 */
function extractEvidenceSnippet(readme: string | null | undefined, terms: string[]): string | null {
  if (!readme || terms.length === 0) return null;
  const clean = readme
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(new RegExp('\\|[-' + ':\\s|]+\\|', 'g'), ' ');

  const lines = clean
    .split(/\r?\n/)
    .map((l) => l.replace(/^#+\s*/, '').replace(/^[-*>]\s*/, '').trim())
    .filter((l) => l.length >= 28 && l.length <= 260 && !l.startsWith('http'));

  for (const line of lines) {
    const hits = terms.filter((t) => containsTerm(line, t)).length;
    if (hits >= 2) return line;
  }
  for (const line of lines) {
    if (terms.some((t) => containsTerm(line, t))) return line;
  }
  return null;
}

function preScore(repo: DiscoveredRepo, intent: SearchIntent): number {
  const haystack = `${repo.full_name} ${repo.description ?? ''} ${(repo.topics ?? []).join(' ')}`.toLowerCase();
  let score = 0;

  // Exclusions heavily penalize
  for (const ex of intent.exclusions) {
    if (containsTerm(haystack, ex)) score -= 8;
  }

  const allTerms = Array.from(
    new Set([
      ...intent.capabilities,
      ...intent.expandedConcepts,
      ...intent.integrations,
      ...intent.technologies,
      ...intent.coreTerms,
    ]),
  );

  for (const t of allTerms) {
    if (containsTerm(haystack, t)) score += 3;
  }

  if (intent.language && repo.language?.toLowerCase() === intent.language.toLowerCase()) {
    score += 4;
  }

  if (repo.archived) score -= 5;
  return score;
}

function evaluateOne(
  repo: DiscoveredRepo,
  intent: SearchIntent,
  readmeSnippet: CachedReadmeSnippet | null,
): EvaluatedCandidate {
  const nameDesc = `${repo.full_name} ${repo.description ?? ''}`.toLowerCase();
  const topicsText = (repo.topics ?? []).join(' ').toLowerCase();
  const readmeText = (readmeSnippet?.content ?? '').slice(0, 12000).toLowerCase();
  const combined = `${nameDesc} ${topicsText} ${readmeText}`;

  const keyTerms = Array.from(
    new Set([...intent.capabilities, ...intent.expandedConcepts, ...intent.coreTerms]),
  ).filter((t) => t.length >= 2);
  const requiredTerms = Array.from(new Set([...intent.integrations, ...intent.technologies]));

  // 1. Functional relevance (0-35)
  const capHits = keyTerms.filter((t) => containsTerm(combined, t));
  const functional =
    keyTerms.length > 0 ? Math.min(35, Math.round((capHits.length / Math.min(keyTerms.length, 3)) * 35)) : 20;

  // 2. Required feature / integration support (0-25)
  const reqHits = requiredTerms.filter((t) => containsTerm(combined, t));
  const features =
    requiredTerms.length > 0
      ? Math.min(25, Math.round((reqHits.length / requiredTerms.length) * 25))
      : capHits.length >= 2
        ? 20
        : capHits.length === 1
          ? 12
          : 5;

  // 3. Technology & language compatibility (0-15)
  let techCompatibility = 10;
  if (intent.language) {
    if (repo.language?.toLowerCase() === intent.language.toLowerCase()) {
      techCompatibility = 15;
    } else if (containsTerm(combined, intent.language)) {
      techCompatibility = 10;
    } else {
      techCompatibility = 2;
    }
  } else if (intent.technologies.length > 0) {
    const tHits = intent.technologies.filter((t) => containsTerm(combined, t));
    techCompatibility = Math.round((tHits.length / intent.technologies.length) * 15);
  }

  // 4. Documentation evidence (0-10)
  let docsEvidence = 0;
  if (readmeSnippet?.status === 'available' && readmeSnippet.content) {
    docsEvidence = readmeSnippet.content.length >= 400 ? 10 : 6;
  } else if (repo.description && repo.description.length > 25) {
    docsEvidence = 4;
  }

  // 5. Maintenance signals (0-10)
  let maintenance = 0;
  if (!repo.archived) {
    const daysSincePush = repo.pushed_at
      ? (Date.now() - new Date(repo.pushed_at).getTime()) / (1000 * 60 * 60 * 24)
      : 9999;
    if (daysSincePush <= 90) maintenance = 10;
    else if (daysSincePush <= 365) maintenance = 7;
    else if (daysSincePush <= 730) maintenance = 4;
    else maintenance = 2;
  }

  // 6. Availability (0-5)
  const availability = repo.disabled || repo.archived ? 1 : 5;

  // Exclusion penalty
  const exclusionHit = intent.exclusions.find((ex) => containsTerm(combined, ex));
  const penalty = exclusionHit ? 40 : 0;

  const totalScore = Math.max(
    0,
    Math.min(100, functional + features + techCompatibility + docsEvidence + maintenance + availability - penalty),
  );

  // Strict tiering so unrelated repos never masquerade as Strong matches
  let tier: RelevanceTier = 'weak';
  if (
    !exclusionHit &&
    totalScore >= 68 &&
    (requiredTerms.length === 0 || reqHits.length >= 1) &&
    capHits.length >= 1
  ) {
    tier = 'strong';
  } else if (!exclusionHit && totalScore >= 44 && (capHits.length >= 1 || reqHits.length >= 1)) {
    tier = 'partial';
  }

  const evidenceTerms = Array.from(new Set([...reqHits, ...capHits, ...intent.coreTerms]));
  const evidenceSnippet = extractEvidenceSnippet(readmeSnippet?.content, evidenceTerms);

  // Honest plain-English explanation citing ONLY real matched signals
  const reasons: string[] = [];
  if (reqHits.length > 0) {
    reasons.push(`documents ${reqHits.slice(0, 3).join(', ')}`);
  }
  if (capHits.length > 0) {
    reasons.push(`matches ${capHits.slice(0, 3).join(', ')}`);
  }
  if (intent.language && repo.language?.toLowerCase() === intent.language.toLowerCase()) {
    reasons.push(`written in ${repo.language}`);
  }
  if (readmeSnippet?.status === 'available' && evidenceSnippet) {
    reasons.push('verified in README');
  } else if (readmeSnippet?.status === 'missing') {
    reasons.push('no README available (evaluated from metadata only)');
  }
  if (repo.archived) {
    reasons.push('repository is archived');
  }
  if (exclusionHit) {
    reasons.push(`mentions excluded term "${exclusionHit}"`);
  }

  const whyMatches =
    reasons.length > 0
      ? `Matches because it ${reasons.join(' · ')}.`
      : 'Limited keyword overlap with your request.';

  return {
    repo,
    score: totalScore,
    tier,
    whyMatches,
    evidenceSnippet,
    readmeEvaluated: Boolean(readmeSnippet),
    cachedReadme: readmeSnippet,
    dimensions: {
      functional,
      features,
      techCompatibility,
      docsEvidence,
      maintenance,
      availability,
    },
  };
}

/**
 * Evaluate candidate repositories by pre-ranking metadata, fetching cached/live READMEs
 * for only the top promising candidates (max 8 to respect GitHub public rate limits),
 * and ranking strictly by actual use-case relevance.
 */
export async function evaluateCandidates(
  candidates: DiscoveredRepo[],
  intent: SearchIntent,
  options?: { maxReadmeFetches?: number; signal?: AbortSignal },
): Promise<{
  results: EvaluatedCandidate[];
  readmesChecked: number;
}> {
  const maxReadmeFetches = options?.maxReadmeFetches ?? 8;

  const preRanked = [...candidates].sort((a, b) => preScore(b, intent) - preScore(a, intent));
  const topForReadme = preRanked.slice(0, maxReadmeFetches);

  const readmeMap = new Map<number, CachedReadmeSnippet>();
  let readmesChecked = 0;

  // Fetch README previews in small batches of 3 to avoid bursting the API
  for (let i = 0; i < topForReadme.length; i += 3) {
    if (options?.signal?.aborted) break;
    const batch = topForReadme.slice(i, i + 3);
    const results = await Promise.all(
      batch.map(async (repo) => {
        const [owner, name] = repo.full_name.split('/');
        if (!owner || !name) return null;
        const snippet = await fetchCachedReadmePreview(
          owner,
          name,
          repo.default_branch ?? null,
          options?.signal,
        );
        return { id: repo.id, snippet };
      }),
    );
    for (const r of results) {
      if (r) {
        readmeMap.set(r.id, r.snippet);
        readmesChecked += 1;
      }
    }
  }

  const evaluated = preRanked.map((repo) => evaluateOne(repo, intent, readmeMap.get(repo.id) ?? null));

  // Sort by tier priority first, then relevance score, then recency as tie-breaker
  const tierWeight: Record<RelevanceTier, number> = { strong: 3, partial: 2, weak: 1 };
  evaluated.sort((a, b) => {
    if (tierWeight[b.tier] !== tierWeight[a.tier]) return tierWeight[b.tier] - tierWeight[a.tier];
    if (b.score !== a.score) return b.score - a.score;
    return b.repo.stargazers_count - a.repo.stargazers_count;
  });

  return { results: evaluated, readmesChecked };
}
