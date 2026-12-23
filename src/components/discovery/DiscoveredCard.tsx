import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  GitFork,
  Heart,
  Loader2,
  MessageSquare,
  Quote,
  Star,
  ThumbsUp,
} from 'lucide-react';
import { CONTENT_KIND_LABELS, formatRelativeDate, getSourcePlatformLabel } from '@/lib/constants';
import { useSpotlightCard } from '@/components/common/PlaygroundMotion';
import { SpecimenCardHeader, getCardSurfaceTreatment } from '@/components/resources/SpecimenChrome';
import type { DiscoveredResource, DiscoveryResourceKind, RelevanceTier } from '@/lib/discovery/types';

const TIER_STYLES: Record<RelevanceTier, { label: string; className: string }> = {
  strong: {
    label: 'Strong match',
    className: 'bg-primary text-on-primary',
  },
  partial: {
    label: 'Partial match',
    className: 'bg-mustard-container text-on-mustard-container',
  },
  weak: {
    label: 'Weak match',
    className: 'bg-surface-muted text-on-surface-muted',
  },
};

export const KIND_LABELS: Record<DiscoveryResourceKind, string> = {
  repo: 'Repository',
  model: 'AI Model',
  dataset: 'Dataset',
  space: 'AI Space',
  paper: 'Paper',
  tool: 'Tool',
  discussion: 'Discussion',
  docs: 'Docs',
};

const SOURCE_BADGE_CLASSES: Record<string, string> = {
  github: 'bg-ink-black text-surface',
  huggingface: 'bg-mustard-container text-on-mustard-container',
  openalex: 'bg-secondary-container text-on-secondary-container',
  crossref: 'bg-secondary-container text-on-secondary-container',
  stackexchange: 'bg-tomato-container text-on-tomato-container',
  producthunt: 'bg-tomato text-on-tomato',
};

interface DiscoveredCardProps {
  item: DiscoveredResource;
  index: number;
  savedId?: string;
  saving: boolean;
  originState: unknown;
  onSave: (item: DiscoveredResource) => void;
}

export function DiscoveredCard({
  item,
  index,
  savedId,
  saving,
  originState,
  onSave,
}: DiscoveredCardProps) {
  const [showExplain, setShowExplain] = useState(false);
  const tierStyle = TIER_STYLES[item.relevanceTier];
  const m = item.nativeMetrics;
  const surfaceFx = getCardSurfaceTreatment(item.saveResourceType, {
    domain: getSourcePlatformLabel(item.source),
    subtitle: m.fullName ?? item.title,
  });
  const { onMouseMove, spotlightStyle } = useSpotlightCard(surfaceFx.spotRgbVar);

  return (
    <motion.article
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, delay: Math.min(index * 0.025, 0.2) }}
      onMouseMove={onMouseMove}
      style={spotlightStyle}
      className={`group spotlight-card relative border border-outline rounded-md overflow-hidden flex flex-col justify-between h-full ink-shadow-hover ${surfaceFx.surfaceTintClass} ${
        savedId ? 'bg-surface-muted/70 ink-shadow-sm' : 'bg-surface ink-shadow'
      }`}
    >
      {surfaceFx.leftSpine}
      <div className="flex flex-col flex-1 min-w-0">
        {surfaceFx.topBanner}

        <div className="relative p-5 flex flex-col gap-3 flex-1 min-w-0 overflow-hidden">
          {surfaceFx.watermark && (
            <div className="absolute -right-3 -bottom-3 pointer-events-none">
              {surfaceFx.watermark}
            </div>
          )}
          {/* Category Pill + Source + Relevance/Quality */}
          <SpecimenCardHeader
            resourceType={item.saveResourceType}
            rightSlot={
              <span
                className={`px-2 py-0.5 rounded-full font-mono text-[10px] font-semibold ${
                  SOURCE_BADGE_CLASSES[item.source] ?? 'bg-surface-muted text-on-surface'
                }`}
              >
                {getSourcePlatformLabel(item.source)}
              </span>
            }
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {item.alsoOn && item.alsoOn.length > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-background border border-outline font-mono text-[10px] text-on-surface-muted">
                  + {item.alsoOn.map((s) => getSourcePlatformLabel(s)).join(', ')}
                </span>
              )}
              {m.language && (
                <span className="px-2 py-0.5 rounded-full bg-background border border-outline font-mono text-[10.5px]">
                  {m.language}
                </span>
              )}
              {m.archived === true && (
                <span className="px-2 py-0.5 rounded-full bg-tomato-container text-on-tomato-container font-mono text-[10.5px]">
                  Archived
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className={`px-2.5 py-0.5 rounded-full font-mono text-[10.5px] font-semibold ${tierStyle.className}`}>
                {tierStyle.label} · {item.relevanceScore}
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-full border font-mono text-[10.5px] tabular-nums ${
                  item.qualityScore === null
                    ? 'bg-surface-muted text-on-surface-muted border-outline'
                    : 'bg-background text-on-surface border-outline'
                }`}
                title={item.qualityExplanation}
              >
                {item.qualityScore === null ? 'Quality N/A' : `Quality ${item.qualityScore}`}
              </span>
            </div>
          </div>

          {/* Title & Author */}
          <div className="flex flex-col gap-0.5 min-w-0">
            <a
              href={item.canonicalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="font-display text-headline-serif text-on-surface hover:text-primary leading-tight break-words"
            >
              {item.title}
            </a>
            {(item.author || m.venue) && (
              <p className="font-mono text-[11px] text-on-surface-muted truncate">
                {[item.author, m.venue].filter(Boolean).join(' · ')}
              </p>
            )}
          </div>

          {/* Description */}
          {item.description && (
            <p className="font-body text-body-sm text-on-surface-muted line-clamp-3">
              {item.description}
            </p>
          )}

          {/* Native Source Metrics */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-on-surface-muted tabular-nums">
            {typeof m.stars === 'number' && (
              <span className="inline-flex items-center gap-1" title="GitHub Stars">
                <Star className="w-3 h-3 text-mustard fill-mustard" aria-hidden="true" />
                {m.stars.toLocaleString()}
              </span>
            )}
            {typeof m.forks === 'number' && (
              <span className="inline-flex items-center gap-1" title="GitHub Forks">
                <GitFork className="w-3 h-3" aria-hidden="true" />
                {m.forks.toLocaleString()}
              </span>
            )}
            {typeof m.downloads === 'number' && (
              <span className="inline-flex items-center gap-1" title="Hugging Face Downloads">
                <Download className="w-3 h-3" aria-hidden="true" />
                {m.downloads.toLocaleString()} dl
              </span>
            )}
            {typeof m.likes === 'number' && (
              <span className="inline-flex items-center gap-1" title="Hugging Face Likes">
                <Heart className="w-3 h-3 text-tomato" aria-hidden="true" />
                {m.likes.toLocaleString()}
              </span>
            )}
            {typeof m.citations === 'number' && (
              <span title="Paper Citations">{m.citations.toLocaleString()} citations</span>
            )}
            {m.isOpenAccess === true && (
              <span className="px-2 py-0.5 bg-primary-container text-on-primary-container rounded-full text-[10px]">
                Open Access
              </span>
            )}
            {typeof m.score === 'number' && (
              <span className="inline-flex items-center gap-1" title="Stack Exchange Votes">
                <ThumbsUp className="w-3 h-3" aria-hidden="true" />
                {m.score.toLocaleString()} votes
              </span>
            )}
            {typeof m.answerCount === 'number' && (
              <span className="inline-flex items-center gap-1" title="Answers">
                <MessageSquare className="w-3 h-3" aria-hidden="true" />
                {m.answerCount} ans
              </span>
            )}
            {typeof m.acceptedAnswerId === 'number' && (
              <span className="inline-flex items-center gap-0.5 text-primary font-semibold">
                <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                Accepted
              </span>
            )}
            {typeof m.votesCount === 'number' && (
              <span className="inline-flex items-center gap-1" title="Product Hunt Votes">
                <ThumbsUp className="w-3 h-3" aria-hidden="true" />
                {m.votesCount.toLocaleString()}
              </span>
            )}
            {m.pipelineTag && (
              <span className="px-2 py-0.5 bg-background border border-outline rounded-full text-[10px]">
                {m.pipelineTag}
              </span>
            )}
            {item.license && (
              <span className="px-2 py-0.5 bg-background border border-outline rounded-full text-[10px]">
                {item.license}
              </span>
            )}
          </div>

          {/* Evidence Snippet + Smooth Score Breakdown */}
          <div className="bg-surface-muted/45 border border-outline/80 rounded-sm p-3 flex flex-col gap-1.5 mt-auto">
            <p className="font-mono text-[11px] text-on-surface leading-snug">
              {item.relevanceExplanation}
            </p>
            {item.evidenceSnippet && (
              <blockquote className="pl-2.5 border-l-2 border-primary font-body text-[12px] text-on-surface-muted italic flex items-start gap-1.5">
                <Quote className="w-3 h-3 shrink-0 mt-0.5 text-primary" aria-hidden="true" />
                <span>{item.evidenceSnippet}</span>
              </blockquote>
            )}
            <button
              type="button"
              onClick={() => setShowExplain((v) => !v)}
              aria-expanded={showExplain}
              className="inline-flex items-center gap-1 self-start font-mono text-[10.5px] text-primary hover:underline"
            >
              {showExplain ? (
                <ChevronUp className="w-3 h-3" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-3 h-3" aria-hidden="true" />
              )}
              <span>{showExplain ? 'Hide score breakdown' : 'Why these scores?'}</span>
            </button>
            <AnimatePresence initial={false}>
              {showExplain && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.16 }}
                  className="overflow-hidden"
                >
                  <div className="pt-1.5 border-t border-outline flex flex-col gap-1 font-mono text-[10.5px] text-on-surface-muted">
                    <p>{item.qualityExplanation}</p>
                    {item.sourceContent && (
                      <p>
                        Includes {CONTENT_KIND_LABELS[item.sourceContent.contentKind]} metadata (stored separately from GitHub READMEs).
                      </p>
                    )}
                    <p>Verified: {formatRelativeDate(item.lastVerifiedAt)}</p>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {item.topics.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {item.topics.slice(0, 5).map((topic) => (
                <span
                  key={topic}
                  className="px-2 py-0.5 rounded-full bg-surface-muted/80 font-mono text-[10px] text-on-surface-muted"
                >
                  #{topic}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Footer Actions */}
      <div className="px-5 py-3 border-t border-outline/70 bg-surface-muted/25 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 flex-wrap">
          {savedId ? (
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 420, damping: 24 }}
            >
              <Link
                to={`/library/${savedId}`}
                state={originState}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-primary-container text-on-primary-container font-mono text-mono-xs font-semibold hover:underline"
              >
                <Check className="w-3 h-3" aria-hidden="true" />
                <span>Saved · Open &rarr;</span>
              </Link>
            </motion.div>
          ) : (
            <motion.button
              type="button"
              whileTap={{ scale: 0.95 }}
              disabled={saving}
              onClick={() => onSave(item)}
              className="btn-tactile btn-cta-glow inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-primary text-on-primary ink-shadow-sm font-mono text-mono-xs font-medium disabled:opacity-60"
            >
              {saving && <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />}
              <span>{saving ? 'Saving...' : '+ Save to Library'}</span>
            </motion.button>
          )}
          {(item.updatedAt || item.publishedAt) && (
            <span className="font-mono text-[11px] text-on-surface-muted">
              {item.resourceKind === 'paper'
                ? `Published ${item.publishedAt?.slice(0, 4) ?? formatRelativeDate(item.publishedAt)}`
                : `Updated ${formatRelativeDate(item.updatedAt ?? item.publishedAt)}`}
            </span>
          )}
        </div>
        <a
          href={item.canonicalUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 font-mono text-mono-xs text-on-surface hover:text-primary underline shrink-0"
        >
          <span>{getSourcePlatformLabel(item.source)}</span>
          <ExternalLink className="w-3 h-3" aria-hidden="true" />
        </a>
      </div>
    </motion.article>
  );
}
