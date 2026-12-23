import { normalizeDoi } from '@/lib/text';
import { isSafeHttpUrl, normalizeUrl } from '@/lib/url';
import type {
  DiscoveryResourceKind,
  DiscoverySourceId,
  NativeMetrics,
  RawDiscoveredItem,
} from './types';

/**
 * Reconstruct plain-text abstract from OpenAlex abstract_inverted_index.
 * Returns null if the index is absent or empty (never fabricates text).
 */
export function reconstructOpenAlexAbstract(
  invertedIndex: Record<string, number[]> | null | undefined,
): string | null {
  if (!invertedIndex || typeof invertedIndex !== 'object') return null;
  const positions: { pos: number; word: string }[] = [];
  for (const [word, idxs] of Object.entries(invertedIndex)) {
    if (!Array.isArray(idxs)) continue;
    for (const pos of idxs) {
      if (typeof pos === 'number' && Number.isFinite(pos) && pos >= 0) {
        positions.push({ pos, word });
      }
    }
  }
  if (positions.length === 0) return null;
  positions.sort((a, b) => a.pos - b.pos);
  const text = positions.map((p) => p.word).join(' ').replace(/\s+/g, ' ').trim();
  return text || null;
}

const EXPECTED_METRICS_BY_KIND: Record<DiscoveryResourceKind, (keyof NativeMetrics)[]> = {
  repo: ['stars', 'forks', 'openIssues', 'archived', 'language'],
  model: ['downloads', 'likes', 'pipelineTag', 'libraryName'],
  dataset: ['downloads', 'likes', 'pipelineTag', 'libraryName'],
  space: ['downloads', 'likes', 'pipelineTag'],
  paper: ['citations', 'doi', 'venue', 'isOpenAccess', 'authors'],
  discussion: ['score', 'answerCount', 'isAnswered', 'acceptedAnswerId', 'viewCount', 'site'],
  tool: ['votesCount', 'commentsCount', 'tagline'],
  docs: ['votesCount', 'commentsCount'],
};

/**
 * Explicitly track which native metric fields are genuinely present (non-null/non-undefined).
 * Marks expected native metrics for the resourceKind as false when absent.
 */
export function buildMetricAvailability(
  metrics: NativeMetrics,
  resourceKind?: DiscoveryResourceKind,
): Record<string, boolean> {
  const availability: Record<string, boolean> = {};
  if (resourceKind) {
    for (const key of EXPECTED_METRICS_BY_KIND[resourceKind]) {
      availability[key] = false;
    }
  }
  for (const [key, val] of Object.entries(metrics)) {
    if (val === null || val === undefined) {
      availability[key] = false;
    } else if (Array.isArray(val)) {
      availability[key] = val.length > 0;
    } else if (typeof val === 'string') {
      availability[key] = val.trim().length > 0;
    } else {
      availability[key] = true;
    }
  }
  return availability;
}

export function normalizeSafeUrl(raw: string | null | undefined): string | null {
  if (!raw || !isSafeHttpUrl(raw)) return null;
  return raw.trim();
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function containsDiscoveryTerm(text: string, term: string): boolean {
  if (!text || !term) return false;
  const clean = term.trim().toLowerCase();
  if (!clean) return false;
  if (clean.includes(' ') || clean.includes('-') || clean.includes('.')) {
    return text.toLowerCase().includes(clean);
  }
  return new RegExp(`\\b${escapeRegExp(clean)}\\b`, 'i').test(text);
}

/**
 * Extract one real, verbatim sentence/line from prose (README, abstract, card, or question)
 * matching any key term. Never fabricates text or leaks markup.
 */
export function extractEvidenceSnippet(
  prose: string | null | undefined,
  terms: string[],
): string | null {
  if (!prose || terms.length === 0) return null;
  const clean = prose
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(new RegExp('\\|[-' + ':\\s|]+\\|', 'g'), ' ');

  const candidates = clean
    .split(/(?:\r?\n|(?<=[.!?])\s+)/)
    .map((line) => line.replace(/^#+\s*/, '').replace(/^[-*>]\s*/, '').trim())
    .filter((line) => line.length >= 28 && line.length <= 260 && !line.startsWith('http'));

  for (const line of candidates) {
    if (terms.filter((t) => containsDiscoveryTerm(line, t)).length >= 2) {
      return line;
    }
  }
  for (const line of candidates) {
    if (terms.some((t) => containsDiscoveryTerm(line, t))) {
      return line;
    }
  }
  return null;
}

function metadataRichness(item: RawDiscoveredItem): number {
  let score = 0;
  if (item.sourceContent?.content) score += 4;
  if (item.description) score += 2;
  if (item.nativeMetrics.venue) score += 2;
  if (item.nativeMetrics.isOpenAccess !== null && item.nativeMetrics.isOpenAccess !== undefined) score += 1;
  if (typeof item.nativeMetrics.citations === 'number') score += 2;
  if (item.license) score += 1;
  if (item.nativeMetrics.authors && item.nativeMetrics.authors.length > 0) score += 1;
  if (item.publishedAt) score += 1;
  // Prefer OpenAlex slightly on ties because it commonly carries full abstracts + OA links
  if (item.source === 'openalex') score += 0.5;
  return score;
}

function mergeItems(primary: RawDiscoveredItem, secondary: RawDiscoveredItem, alsoOn: Set<DiscoverySourceId>): RawDiscoveredItem {
  alsoOn.add(secondary.source);
  if (secondary.source === primary.source) {
    alsoOn.delete(primary.source);
  }
  const mergedMetrics: NativeMetrics = { ...secondary.nativeMetrics };
  for (const [k, v] of Object.entries(primary.nativeMetrics) as [keyof NativeMetrics, NativeMetrics[keyof NativeMetrics]][]) {
    if (v !== null && v !== undefined && !(Array.isArray(v) && v.length === 0)) {
      (mergedMetrics as Record<string, unknown>)[k] = v;
    }
  }
  // Keep higher citation count when both sources report it
  if (typeof primary.nativeMetrics.citations === 'number' && typeof secondary.nativeMetrics.citations === 'number') {
    mergedMetrics.citations = Math.max(primary.nativeMetrics.citations, secondary.nativeMetrics.citations);
  }

  return {
    ...primary,
    description: primary.description || secondary.description,
    author: primary.author || secondary.author,
    topics: Array.from(new Set([...primary.topics, ...secondary.topics])).slice(0, 10),
    publishedAt: primary.publishedAt || secondary.publishedAt,
    updatedAt: primary.updatedAt || secondary.updatedAt,
    license: primary.license || secondary.license,
    hasDocumentation: primary.hasDocumentation ?? secondary.hasDocumentation,
    sourceContent: primary.sourceContent ?? secondary.sourceContent ?? null,
    cachedReadme: primary.cachedReadme ?? secondary.cachedReadme ?? null,
    nativeMetrics: mergedMetrics,
    lastVerifiedAt: primary.lastVerifiedAt >= secondary.lastVerifiedAt ? primary.lastVerifiedAt : secondary.lastVerifiedAt,
  };
}

export interface DeduplicatedEntry {
  item: RawDiscoveredItem;
  alsoOn: DiscoverySourceId[];
}

/**
 * Deduplicate research papers by normalized DOI (merging OpenAlex + Crossref),
 * and all other resources by canonical normalized URL or (source, externalId).
 * Never merges two distinct items with case-sensitive external IDs.
 */
export function deduplicateDiscovered(items: RawDiscoveredItem[]): DeduplicatedEntry[] {
  const results: { item: RawDiscoveredItem; alsoOn: Set<DiscoverySourceId> }[] = [];
  const doiIndex = new Map<string, number>();
  const urlIndex = new Map<string, number>();
  const identityIndex = new Map<string, number>();

  for (const item of items) {
    if (!isSafeHttpUrl(item.canonicalUrl)) continue;

    const normalizedDoi = item.resourceKind === 'paper' ? normalizeDoi(item.nativeMetrics.doi) : null;
    const normUrl = normalizeUrl(item.canonicalUrl);
    const identityKey = item.externalId ? `${item.source}\0${item.externalId}` : null;

    let matchIdx: number | undefined;
    if (normalizedDoi && doiIndex.has(normalizedDoi)) {
      matchIdx = doiIndex.get(normalizedDoi);
    } else if (identityKey && identityIndex.has(identityKey)) {
      matchIdx = identityIndex.get(identityKey);
    } else if (urlIndex.has(normUrl)) {
      // Do not falsely collapse distinct case-sensitive external IDs sharing a generic URL
      const candidateIdx = urlIndex.get(normUrl)!;
      const existing = results[candidateIdx].item;
      const sameSourceDifferentId =
        existing.source === item.source &&
        existing.externalId !== null &&
        item.externalId !== null &&
        existing.externalId !== item.externalId;
      if (!sameSourceDifferentId) {
        matchIdx = candidateIdx;
      }
    }

    if (matchIdx !== undefined) {
      const existing = results[matchIdx];
      const primaryFirst = metadataRichness(item) > metadataRichness(existing.item)
        ? mergeItems(item, existing.item, existing.alsoOn)
        : mergeItems(existing.item, item, existing.alsoOn);
      existing.alsoOn.delete(primaryFirst.source);
      existing.item = primaryFirst;
      if (normalizedDoi) doiIndex.set(normalizedDoi, matchIdx);
      continue;
    }

    const idx = results.length;
    results.push({ item, alsoOn: new Set<DiscoverySourceId>() });
    if (normalizedDoi) doiIndex.set(normalizedDoi, idx);
    if (identityKey) identityIndex.set(identityKey, idx);
    if (!urlIndex.has(normUrl)) urlIndex.set(normUrl, idx);
  }

  return results.map((r) => ({
    item: r.item,
    alsoOn: Array.from(r.alsoOn),
  }));
}
