import type { SearchIntent } from '@/lib/intent';
import {
  buildMetricAvailability,
  containsDiscoveryTerm,
  extractEvidenceSnippet,
  type DeduplicatedEntry,
} from './normalizer';
import type {
  DiscoveredResource,
  DiscoveryResourceKind,
  DiscoverySortMode,
  RawDiscoveredItem,
  RelevanceTier,
} from './types';

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function logScale(value: number, ceiling: number): number {
  if (value <= 0) return 0;
  return clamp((Math.log10(value + 1) / Math.log10(ceiling + 1)) * 100, 0, 100);
}

function daysSince(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return Math.max(0, (Date.now() - ms) / (1000 * 60 * 60 * 24));
}

function recencyScore(days: number): number {
  if (days <= 30) return 100;
  if (days <= 90) return 88;
  if (days <= 180) return 75;
  if (days <= 365) return 60;
  if (days <= 730) return 38;
  return 18;
}

function getSearchProse(item: RawDiscoveredItem): string {
  return (item.cachedReadme?.content || item.sourceContent?.content || '').slice(0, 12000);
}

/**
 * Compute query-specific relevance score (0..100), completely separate from source quality.
 */
export function computeRelevanceScore(
  item: RawDiscoveredItem,
  intent: SearchIntent,
): {
  score: number;
  tier: RelevanceTier;
  explanation: string;
  evidenceSnippet: string | null;
} {
  const titleDesc = `${item.title} ${item.description ?? ''} ${item.nativeMetrics.tagline ?? ''}`.toLowerCase();
  const topicsText = item.topics.join(' ').toLowerCase();
  const prose = getSearchProse(item);
  const proseLower = prose.toLowerCase();
  const combined = `${titleDesc} ${topicsText} ${proseLower}`;

  const keyTerms = Array.from(
    new Set([...intent.capabilities, ...intent.expandedConcepts, ...intent.coreTerms]),
  ).filter((t) => t.length >= 2);
  const requiredTerms = Array.from(new Set([...intent.integrations, ...intent.technologies]));

  // 1. Functional / semantic use-case match (0..45)
  const capHits = keyTerms.filter((t) => containsDiscoveryTerm(combined, t));
  const titleCapHits = keyTerms.filter((t) => containsDiscoveryTerm(titleDesc, t));
  const functional =
    keyTerms.length > 0
      ? Math.min(
          45,
          Math.round(
            (capHits.length / Math.min(keyTerms.length, 3)) * 35 +
              (titleCapHits.length > 0 ? 10 : 0),
          ),
        )
      : 22;

  // 2. Required features / integrations (0..25)
  const reqHits = requiredTerms.filter((t) => containsDiscoveryTerm(combined, t));
  const features =
    requiredTerms.length > 0
      ? Math.min(25, Math.round((reqHits.length / requiredTerms.length) * 25))
      : capHits.length >= 2
        ? 20
        : capHits.length === 1
          ? 12
          : 5;

  // 3. Technology / language compatibility (0..15)
  let techCompatibility = 8;
  if (intent.language) {
    const nativeLang = item.nativeMetrics.language?.toLowerCase();
    if (nativeLang === intent.language.toLowerCase()) {
      techCompatibility = 15;
    } else if (containsDiscoveryTerm(combined, intent.language)) {
      techCompatibility = 11;
    } else if (item.resourceKind === 'paper' || item.resourceKind === 'dataset') {
      // Research papers/datasets don't always declare a runtime language
      techCompatibility = 8;
    } else {
      techCompatibility = 2;
    }
  } else if (intent.technologies.length > 0) {
    const tHits = intent.technologies.filter((t) => containsDiscoveryTerm(combined, t));
    techCompatibility = Math.round((tHits.length / intent.technologies.length) * 15);
  }

  // 4. Documentation / abstract / card evidence (0..15)
  let docsEvidence = 0;
  if (prose.length >= 300) {
    docsEvidence = 15;
  } else if (prose.length >= 80) {
    docsEvidence = 10;
  } else if (item.description && item.description.length >= 40) {
    docsEvidence = 6;
  } else if (item.hasDocumentation === true) {
    docsEvidence = 8;
  }

  // Exclusion penalty
  const exclusionHit = intent.exclusions.find((ex) => containsDiscoveryTerm(combined, ex));
  const penalty = exclusionHit ? 40 : 0;

  const score = clamp(functional + features + techCompatibility + docsEvidence - penalty, 0, 100);

  let tier: RelevanceTier = 'weak';
  if (
    !exclusionHit &&
    score >= 66 &&
    (requiredTerms.length === 0 || reqHits.length >= 1) &&
    capHits.length >= 1
  ) {
    tier = 'strong';
  } else if (!exclusionHit && score >= 42 && (capHits.length >= 1 || reqHits.length >= 1)) {
    tier = 'partial';
  }

  const evidenceTerms = Array.from(new Set([...reqHits, ...capHits, ...intent.coreTerms]));
  const evidenceSnippet = extractEvidenceSnippet(prose || item.description, evidenceTerms);

  const reasons: string[] = [];
  if (reqHits.length > 0) reasons.push(`mentions ${reqHits.slice(0, 3).join(', ')}`);
  if (capHits.length > 0) reasons.push(`matches ${capHits.slice(0, 3).join(', ')}`);
  if (intent.language && item.nativeMetrics.language?.toLowerCase() === intent.language.toLowerCase()) {
    reasons.push(`uses ${item.nativeMetrics.language}`);
  }
  if (item.cachedReadme?.content) reasons.push('evidenced in README');
  else if (item.sourceContent?.content) {
    const label =
      item.sourceContent.contentKind === 'abstract'
        ? 'abstract'
        : item.sourceContent.contentKind === 'model_card'
          ? 'model card'
          : item.sourceContent.contentKind === 'dataset_card'
            ? 'dataset card'
            : item.sourceContent.contentKind === 'question_body'
              ? 'question body'
              : 'source notes';
    reasons.push(`evidenced in ${label}`);
  }
  if (exclusionHit) reasons.push(`contains excluded term "${exclusionHit}"`);

  const explanation =
    reasons.length > 0
      ? `Relevance ${score}/100 (${tier}): ${reasons.join(' · ')}.`
      : `Relevance ${score}/100 (${tier}): limited term overlap with your request.`;

  return { score, tier, explanation, evidenceSnippet };
}

interface QualityComponent {
  label: string;
  weight: number;
  score: number | null;
}

/**
 * Source-specific quality score (0..100) using ONLY genuinely available signals.
 * Missing signals are excluded from the denominator (never treated as 0).
 * Returns qualityScore: null if zero quality signals are available.
 */
export function computeQualityScore(item: RawDiscoveredItem): {
  qualityScore: number | null;
  qualityExplanation: string;
  qualitySignalsUsed: string[];
  qualitySignalsMissing: string[];
} {
  const m = item.nativeMetrics;
  const components: QualityComponent[] = [];

  if (item.source === 'github' || item.resourceKind === 'repo') {
    const updatedDays = daysSince(item.updatedAt);
    components.push(
      { label: 'stars', weight: 20, score: typeof m.stars === 'number' ? logScale(m.stars, 100000) : null },
      { label: 'forks', weight: 10, score: typeof m.forks === 'number' ? logScale(m.forks, 20000) : null },
      { label: 'maintenance recency', weight: 25, score: updatedDays !== null ? recencyScore(updatedDays) : null },
      { label: 'license', weight: 15, score: item.license !== null ? (item.license ? 100 : 30) : null },
      {
        label: 'archive status',
        weight: 15,
        score: typeof m.archived === 'boolean' ? (m.archived ? 10 : 100) : null,
      },
      {
        label: 'README docs',
        weight: 15,
        score:
          item.hasDocumentation === null
            ? null
            : item.hasDocumentation
              ? item.cachedReadme && item.cachedReadme.content.length >= 400
                ? 100
                : 75
              : 25,
      },
    );
  } else if (item.resourceKind === 'model' || item.resourceKind === 'space') {
    const updatedDays = daysSince(item.updatedAt);
    components.push(
      { label: 'downloads', weight: 25, score: typeof m.downloads === 'number' ? logScale(m.downloads, 1000000) : null },
      { label: 'likes', weight: 20, score: typeof m.likes === 'number' ? logScale(m.likes, 5000) : null },
      { label: 'freshness', weight: 20, score: updatedDays !== null ? recencyScore(updatedDays) : null },
      { label: 'task/framework metadata', weight: 15, score: m.pipelineTag || m.libraryName ? 100 : null },
      {
        label: 'card documentation',
        weight: 20,
        score: item.hasDocumentation === null ? null : item.hasDocumentation ? 90 : 35,
      },
    );
  } else if (item.resourceKind === 'dataset') {
    const updatedDays = daysSince(item.updatedAt);
    components.push(
      { label: 'downloads', weight: 25, score: typeof m.downloads === 'number' ? logScale(m.downloads, 500000) : null },
      { label: 'likes', weight: 15, score: typeof m.likes === 'number' ? logScale(m.likes, 3000) : null },
      { label: 'license', weight: 20, score: item.license ? 100 : null },
      { label: 'freshness', weight: 20, score: updatedDays !== null ? recencyScore(updatedDays) : null },
      {
        label: 'dataset description',
        weight: 20,
        score: item.sourceContent?.content ? 95 : item.description ? 70 : null,
      },
    );
  } else if (item.resourceKind === 'paper') {
    const pubDays = daysSince(item.publishedAt);
    const yearsOld = pubDays !== null ? Math.max(1, pubDays / 365.25) : null;
    const citationsPerYear =
      typeof m.citations === 'number' && yearsOld !== null ? m.citations / yearsOld : null;
    components.push(
      {
        label: 'age-aware citations',
        weight: 35,
        score: citationsPerYear !== null ? logScale(citationsPerYear, 200) : null,
      },
      {
        label: 'open access',
        weight: 20,
        score: typeof m.isOpenAccess === 'boolean' ? (m.isOpenAccess ? 100 : 40) : null,
      },
      { label: 'venue metadata', weight: 20, score: m.venue ? 100 : null },
      {
        label: 'abstract availability',
        weight: 25,
        score: item.sourceContent?.contentKind === 'abstract' && item.sourceContent.content.length > 60 ? 100 : null,
      },
    );
  } else if (item.resourceKind === 'discussion') {
    const updatedDays = daysSince(item.updatedAt ?? item.publishedAt);
    components.push(
      {
        label: 'accepted answer',
        weight: 30,
        score: typeof m.acceptedAnswerId === 'number' ? 100 : typeof m.isAnswered === 'boolean' ? (m.isAnswered ? 70 : 25) : null,
      },
      {
        label: 'vote score',
        weight: 25,
        score: typeof m.score === 'number' ? (m.score <= 0 ? 15 : logScale(m.score, 1000)) : null,
      },
      {
        label: 'answer count',
        weight: 20,
        score: typeof m.answerCount === 'number' ? logScale(m.answerCount, 20) : null,
      },
      { label: 'recency', weight: 15, score: updatedDays !== null ? recencyScore(updatedDays) : null },
      { label: 'tags/details', weight: 10, score: item.topics.length > 0 ? 90 : null },
    );
  } else {
    // Developer tools & docs
    const updatedDays = daysSince(item.updatedAt ?? item.publishedAt);
    components.push(
      { label: 'votes', weight: 30, score: typeof m.votesCount === 'number' ? logScale(m.votesCount, 2000) : null },
      { label: 'comments', weight: 15, score: typeof m.commentsCount === 'number' ? logScale(m.commentsCount, 300) : null },
      {
        label: 'documentation',
        weight: 25,
        score: item.hasDocumentation === null ? null : item.hasDocumentation ? 95 : 35,
      },
      { label: 'freshness', weight: 15, score: updatedDays !== null ? recencyScore(updatedDays) : null },
      { label: 'feature clarity', weight: 15, score: item.description || m.tagline ? 85 : null },
    );
  }

  const available = components.filter((c): c is { label: string; weight: number; score: number } => c.score !== null);
  const missing = components.filter((c) => c.score === null).map((c) => c.label);

  if (available.length === 0) {
    return {
      qualityScore: null,
      qualityExplanation: 'Quality unavailable: no verifiable source signals were returned.',
      qualitySignalsUsed: [],
      qualitySignalsMissing: missing,
    };
  }

  const totalWeight = available.reduce((sum, c) => sum + c.weight, 0);
  const weighted = available.reduce((sum, c) => sum + c.score * c.weight, 0);
  const qualityScore = Math.round(weighted / totalWeight);
  const used = available.map((c) => c.label);

  const missingNote = missing.length > 0 ? ` Unavailable (excluded, not zeroed): ${missing.join(', ')}.` : '';
  return {
    qualityScore,
    qualityExplanation: `Quality ${qualityScore}/100 (${item.resourceKind} rubric) using ${used.join(', ')}.${missingNote}`,
    qualitySignalsUsed: used,
    qualitySignalsMissing: missing,
  };
}

export function computeMaintenanceScore(item: RawDiscoveredItem): number | null {
  if (item.source === 'github' && item.nativeMetrics.archived === true) return 5;
  const days = daysSince(item.updatedAt);
  if (days === null) return null;
  return recencyScore(days);
}

function getRawPopularityValue(item: DiscoveredResource): number | null {
  const m = item.nativeMetrics;
  switch (item.resourceKind) {
    case 'repo':
      return typeof m.stars === 'number' ? m.stars : null;
    case 'model':
    case 'dataset':
    case 'space':
      if (typeof m.downloads === 'number') return m.downloads;
      if (typeof m.likes === 'number') return m.likes;
      return null;
    case 'paper':
      return typeof m.citations === 'number' ? m.citations : null;
    case 'discussion':
      return typeof m.score === 'number' ? Math.max(0, m.score) : null;
    case 'tool':
    case 'docs':
      return typeof m.votesCount === 'number' ? m.votesCount : null;
    default:
      return null;
  }
}

/**
 * Normalize popularity STRICTLY within comparable resourceKind buckets.
 * Never compares GitHub stars against citations, downloads, or Stack Exchange votes.
 * Items lacking their native popularity metric keep normalizedPopularity = null.
 */
export function applyWithinTypePopularityNormalization(items: DiscoveredResource[]): DiscoveredResource[] {
  const buckets = new Map<DiscoveryResourceKind, number[]>();
  for (const item of items) {
    const raw = getRawPopularityValue(item);
    if (raw === null) continue;
    const arr = buckets.get(item.resourceKind) ?? [];
    arr.push(Math.log10(Math.max(0, raw) + 1));
    buckets.set(item.resourceKind, arr);
  }

  return items.map((item) => {
    const raw = getRawPopularityValue(item);
    if (raw === null) return { ...item, normalizedPopularity: null };
    const values = buckets.get(item.resourceKind) ?? [];
    if (values.length <= 1) return { ...item, normalizedPopularity: 1 };
    const maxLog = Math.max(...values);
    const minLog = Math.min(...values);
    if (maxLog === minLog) return { ...item, normalizedPopularity: 1 };
    const curLog = Math.log10(Math.max(0, raw) + 1);
    return {
      ...item,
      normalizedPopularity: clamp((curLog - minLog) / (maxLog - minLog), 0, 1),
    };
  });
}

export function scoreDiscoveredEntries(
  entries: DeduplicatedEntry[],
  intent: SearchIntent,
): DiscoveredResource[] {
  const scored: DiscoveredResource[] = entries.map(({ item, alsoOn }) => {
    const rel = computeRelevanceScore(item, intent);
    const qual = computeQualityScore(item);
    return {
      ...item,
      id: `${item.source}:${item.externalId ?? item.canonicalUrl}`,
      alsoOn: alsoOn.length > 0 ? alsoOn : undefined,
      metricAvailability: buildMetricAvailability(item.nativeMetrics, item.resourceKind),
      relevanceScore: rel.score,
      relevanceTier: rel.tier,
      relevanceExplanation: rel.explanation,
      evidenceSnippet: rel.evidenceSnippet,
      qualityScore: qual.qualityScore,
      qualityExplanation: qual.qualityExplanation,
      qualitySignalsUsed: qual.qualitySignalsUsed,
      qualitySignalsMissing: qual.qualitySignalsMissing,
      normalizedPopularity: null,
      maintenanceScore: computeMaintenanceScore(item),
    };
  });

  return applyWithinTypePopularityNormalization(scored);
}

const TIER_WEIGHT: Record<RelevanceTier, number> = {
  strong: 3,
  partial: 2,
  weak: 1,
};

export function sortDiscoveredResults(
  items: DiscoveredResource[],
  mode: DiscoverySortMode,
): DiscoveredResource[] {
  return [...items].sort((a, b) => {
    if (mode === 'most_popular') {
      const pa = a.normalizedPopularity ?? -1;
      const pb = b.normalizedPopularity ?? -1;
      if (pb !== pa) return pb - pa;
      return b.relevanceScore - a.relevanceScore;
    }
    if (mode === 'recently_updated') {
      const ta = a.updatedAt ? Date.parse(a.updatedAt) : -1;
      const tb = b.updatedAt ? Date.parse(b.updatedAt) : -1;
      if (tb !== ta) return tb - ta;
      return b.relevanceScore - a.relevanceScore;
    }
    if (mode === 'most_maintained') {
      const ma = a.maintenanceScore ?? -1;
      const mb = b.maintenanceScore ?? -1;
      if (mb !== ma) return mb - ma;
      return b.relevanceScore - a.relevanceScore;
    }
    if (mode === 'newest') {
      const na = Date.parse(a.publishedAt || a.updatedAt || '') || -1;
      const nb = Date.parse(b.publishedAt || b.updatedAt || '') || -1;
      if (nb !== na) return nb - na;
      return b.relevanceScore - a.relevanceScore;
    }
    // default: best_match (relevance-first, missing quality never treated as 0 penalty vs tie)
    if (TIER_WEIGHT[b.relevanceTier] !== TIER_WEIGHT[a.relevanceTier]) {
      return TIER_WEIGHT[b.relevanceTier] - TIER_WEIGHT[a.relevanceTier];
    }
    if (b.relevanceScore !== a.relevanceScore) return b.relevanceScore - a.relevanceScore;
    const qa = a.qualityScore ?? -1;
    const qb = b.qualityScore ?? -1;
    return qb - qa;
  });
}
