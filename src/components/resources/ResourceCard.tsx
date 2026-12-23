import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Bookmark,
  Check,
  ExternalLink,
  Layers,
  MoreHorizontal,
  Pencil,
  Pin,
  Star,
  Trash2,
} from 'lucide-react';
import {
  formatRelativeDate,
  ACCENT_BADGE_CLASS,
  RESOURCE_STATUSES,
  getResourceStatusMeta,
  getResourceTypeMeta,
} from '@/lib/constants';
import { parseGitHubRepoUrl } from '@/lib/url';
import type { NavOrigin } from '@/lib/navigation';
import { useSpotlightCard } from '@/components/common/PlaygroundMotion';
import { LanguagePill, SpecimenCardHeader, getCardSurfaceTreatment } from './SpecimenChrome';
import type { Collection, Resource, ResourceStatus } from '@/types/database';

function getDisplayTitle(resource: Resource): string {
  const raw = resource.title.trim();
  if (/^https?:\/\//i.test(raw)) {
    const gh = parseGitHubRepoUrl(raw);
    if (gh) return `${gh.owner}/${gh.repo}`;
  }
  return raw;
}

function CardMoreMenu({
  resource,
  origin,
  collections,
  onToggleCollection,
  onDelete,
}: {
  resource: Resource;
  origin?: NavOrigin;
  collections?: Collection[];
  onToggleCollection?: (collectionId: string, resource: Resource, present: boolean) => void;
  onDelete?: (resource: Resource) => void;
}) {
  const [open, setOpen] = useState(false);
  const [showCols, setShowCols] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
        setShowCols(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [open]);

  const memberIds = resource.collection_ids ?? [];
  const userCols = (collections ?? []).filter((c) => c.kind === 'collection');

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={`More actions for ${resource.title}`}
        aria-expanded={open}
        className="btn-tactile p-1.5 rounded-full hover:bg-surface-muted text-on-surface-muted hover:text-on-surface"
      >
        <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 4, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.96 }}
            transition={{ duration: 0.14 }}
            className="absolute right-0 bottom-10 z-30 w-52 bg-surface border border-outline rounded-sm ink-shadow py-1.5 flex flex-col"
          >
            {onToggleCollection && userCols.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => setShowCols((v) => !v)}
                  className="px-3 py-1.5 text-left font-mono text-mono-xs text-on-surface hover:bg-surface-muted flex items-center gap-2"
                >
                  <Layers className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Collections</span>
                </button>
                {showCols && (
                  <div className="px-2 pb-1.5 border-b border-outline flex flex-col gap-0.5 max-h-36 overflow-y-auto">
                    {userCols.map((col) => {
                      const present = memberIds.includes(col.id);
                      return (
                        <button
                          key={col.id}
                          type="button"
                          onClick={() => onToggleCollection(col.id, resource, present)}
                          className="px-2 py-1 rounded-xs text-left font-mono text-[11px] hover:bg-mustard-container flex items-center justify-between gap-2"
                        >
                          <span className="truncate">{col.title}</span>
                          {present && <Check className="w-3 h-3 text-primary shrink-0" aria-hidden="true" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            )}

            <Link
              to={`/library/${resource.id}?edit=1`}
              state={origin}
              onClick={() => setOpen(false)}
              className="px-3 py-1.5 font-mono text-mono-xs text-on-surface hover:bg-surface-muted flex items-center gap-2"
            >
              <Pencil className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Edit details</span>
            </Link>

            {onDelete && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onDelete(resource);
                }}
                className="px-3 py-1.5 text-left font-mono text-mono-xs text-tomato hover:bg-tomato-container flex items-center gap-2 border-t border-outline mt-1 pt-1.5"
              >
                <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Delete</span>
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function MetricPill({ resource }: { resource: Resource }) {
  const stars = resource.source_metadata?.stars;
  const downloads = resource.source_metadata?.downloads;
  const citations = resource.source_metadata?.citations;
  const seScore = resource.source_metadata?.score;

  if (typeof stars === 'number') {
    return (
      <span className="inline-flex items-center gap-0.5 font-mono text-[11px] text-on-surface-muted tabular-nums shrink-0">
        <Star className="w-3 h-3 text-mustard fill-mustard" aria-hidden="true" />
        {stars.toLocaleString()}
      </span>
    );
  }
  if (typeof downloads === 'number') {
    return (
      <span className="font-mono text-[11px] text-on-surface-muted tabular-nums shrink-0">
        {downloads.toLocaleString()} dl
      </span>
    );
  }
  if (typeof citations === 'number') {
    return (
      <span className="font-mono text-[11px] text-on-surface-muted tabular-nums shrink-0">
        {citations.toLocaleString()} cites
      </span>
    );
  }
  if (typeof seScore === 'number') {
    return (
      <span className="font-mono text-[11px] text-on-surface-muted tabular-nums shrink-0">
        {seScore.toLocaleString()} votes
      </span>
    );
  }
  return null;
}

export function ResourceCard({
  resource,
  mode = 'grid',
  origin,
  collections,
  onTogglePin,
  onToggleBookmark,
  onChangeStatus,
  onToggleCollection,
  onDelete,
  index = 0,
}: {
  resource: Resource;
  mode?: 'grid' | 'list';
  origin?: NavOrigin;
  collections?: Collection[];
  onTogglePin?: (resource: Resource) => void;
  onToggleBookmark?: (resource: Resource) => void;
  onChangeStatus?: (resource: Resource, status: ResourceStatus) => void;
  onToggleCollection?: (collectionId: string, resource: Resource, present: boolean) => void;
  onDelete?: (resource: Resource) => void;
  index?: number;
}) {
  const typeMeta = getResourceTypeMeta(resource.resource_type);
  const statusMeta = getResourceStatusMeta(resource.status);
  const badgeClass = ACCENT_BADGE_CLASS[typeMeta.accent];
  const displayTitle = getDisplayTitle(resource);
  const hasMoreMenu = Boolean(onDelete || (onToggleCollection && (collections?.length ?? 0) > 0));
  const surfaceFx = getCardSurfaceTreatment(resource.resource_type, {
    domain: resource.domain,
    subtitle: resource.source_metadata?.full_name ?? displayTitle,
  });
  const { onMouseMove, spotlightStyle } = useSpotlightCard(surfaceFx.spotRgbVar);

  const actionButtons = (
    <div className="flex items-center gap-0.5 shrink-0">
      {onTogglePin && (
        <motion.button
          type="button"
          whileTap={{ scale: 0.78 }}
          onClick={() => onTogglePin(resource)}
          aria-label={resource.is_pinned ? 'Unpin resource' : 'Pin resource'}
          className={`relative btn-tactile p-1.5 rounded-full hover:bg-surface-muted ${
            resource.is_pinned ? 'text-tomato bg-tomato-container/60' : 'text-on-surface-muted hover:text-tomato'
          }`}
        >
          {resource.is_pinned && (
            <motion.span
              key={`pin-ring-${resource.id}`}
              initial={{ scale: 0.6, opacity: 0.85 }}
              animate={{ scale: 1.65, opacity: 0 }}
              transition={{ duration: 0.45, ease: 'easeOut' }}
              aria-hidden="true"
              className="absolute inset-0 rounded-full border border-tomato pointer-events-none"
            />
          )}
          <motion.span
            key={resource.is_pinned ? 'pinned' : 'unpinned'}
            initial={resource.is_pinned ? { rotate: -38, scale: 1.35 } : { rotate: 0, scale: 1 }}
            animate={{ rotate: 0, scale: 1 }}
            transition={{ type: 'spring', stiffness: 460, damping: 16 }}
            className="inline-flex relative z-10"
          >
            <Pin
              className={`w-4 h-4 ${resource.is_pinned ? 'fill-tomato' : ''}`}
              aria-hidden="true"
            />
          </motion.span>
        </motion.button>
      )}
      {onToggleBookmark && (
        <motion.button
          type="button"
          whileTap={{ scale: 0.78 }}
          onClick={() => onToggleBookmark(resource)}
          aria-label={resource.is_bookmarked ? 'Remove bookmark' : 'Bookmark resource'}
          className={`relative btn-tactile p-1.5 rounded-full hover:bg-surface-muted ${
            resource.is_bookmarked ? 'text-primary bg-primary-container/65' : 'text-on-surface-muted hover:text-primary'
          }`}
        >
          {resource.is_bookmarked && (
            <motion.span
              key={`bm-ring-${resource.id}`}
              initial={{ scale: 0.6, opacity: 0.85 }}
              animate={{ scale: 1.65, opacity: 0 }}
              transition={{ duration: 0.45, ease: 'easeOut' }}
              aria-hidden="true"
              className="absolute inset-0 rounded-full border border-primary pointer-events-none"
            />
          )}
          <motion.span
            key={resource.is_bookmarked ? 'saved' : 'unsaved'}
            initial={resource.is_bookmarked ? { scaleY: 1.4, scaleX: 0.82 } : { scale: 1 }}
            animate={{ scaleY: 1, scaleX: 1 }}
            transition={{ type: 'spring', stiffness: 460, damping: 16 }}
            className="inline-flex relative z-10"
          >
            <Bookmark
              className={`w-4 h-4 ${resource.is_bookmarked ? 'fill-primary' : ''}`}
              aria-hidden="true"
            />
          </motion.span>
        </motion.button>
      )}
      <a
        href={resource.url}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`Open ${resource.title} in new tab`}
        className="btn-tactile p-1.5 rounded-full hover:bg-surface-muted text-on-surface-muted hover:text-primary"
      >
        <ExternalLink className="w-4 h-4" aria-hidden="true" />
      </a>
      {hasMoreMenu && (
        <CardMoreMenu
          resource={resource}
          origin={origin}
          collections={collections}
          onToggleCollection={onToggleCollection}
          onDelete={onDelete}
        />
      )}
    </div>
  );

  if (mode === 'list') {
    return (
      <motion.article
        layout
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.98 }}
        transition={{ duration: 0.18, delay: Math.min(index * 0.025, 0.2) }}
        className="bg-surface border border-outline rounded-sm px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ink-shadow-sm ink-shadow-hover"
      >
        <div className="min-w-0 flex-1 flex flex-col gap-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to={`/library/${resource.id}`}
              state={origin}
              className="font-headline text-headline-sm text-on-surface hover:text-primary truncate"
            >
              {displayTitle}
            </Link>
            {resource.is_pinned && (
              <span className="px-2 py-0.5 rounded-full bg-tomato text-on-tomato font-mono text-[10px] font-semibold">
                Pinned ★
              </span>
            )}
            <span className={`px-2 py-0.5 rounded-full font-mono text-[10.5px] ${badgeClass}`}>
              {typeMeta.shortLabel}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 font-mono text-mono-xs text-on-surface-muted">
            <span>{resource.domain}</span>
            <MetricPill resource={resource} />
            {resource.source_metadata?.language && (
              <span>· {resource.source_metadata.language}</span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
          {onChangeStatus ? (
            <select
              aria-label={`Change status for ${resource.title}`}
              value={resource.status}
              onChange={(e) => onChangeStatus(resource, e.target.value as ResourceStatus)}
              className={`pl-2.5 pr-6 py-0.5 rounded-full border font-mono text-mono-xs cursor-pointer focus:border-primary focus:ring-primary ${statusMeta.chipClass}`}
            >
              {RESOURCE_STATUSES.map((s) => (
                <option key={s.value} value={s.value} className="bg-surface text-on-surface">
                  {s.label}
                </option>
              ))}
            </select>
          ) : (
            <span className={`px-2.5 py-0.5 rounded-full border font-mono text-mono-xs ${statusMeta.chipClass}`}>
              {statusMeta.label}
            </span>
          )}
          {actionButtons}
        </div>
      </motion.article>
    );
  }

  return (
    <motion.article
      layout
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.96 }}
      transition={{ duration: 0.2, delay: Math.min(index * 0.03, 0.24) }}
      onMouseMove={onMouseMove}
      style={spotlightStyle}
      className={`group spotlight-card relative h-full bg-surface ${surfaceFx.surfaceTintClass} border ${
        resource.is_pinned ? 'border-tomato/45 ink-shadow' : 'border-outline ink-shadow-sm'
      } rounded-md overflow-hidden ink-shadow-hover flex flex-col justify-between min-w-0`}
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

          <SpecimenCardHeader
            resourceType={resource.resource_type}
            domain={resource.domain}
            isPinned={resource.is_pinned}
            rightSlot={<MetricPill resource={resource} />}
          />

          <Link
            to={`/library/${resource.id}`}
            state={origin}
            className="font-display text-headline-serif text-on-surface hover:text-primary leading-tight break-words transition-colors"
          >
            {displayTitle}
          </Link>

          {resource.description ? (
            <p className="font-body text-body-sm text-on-surface-muted line-clamp-3">
              {resource.description}
            </p>
          ) : resource.next_experiment ? (
            <p className="font-mono text-mono-xs text-primary line-clamp-2">
              Next step: {resource.next_experiment}
            </p>
          ) : (
            <p className="font-mono text-mono-xs text-on-surface-muted italic">
              Open details to add notes.
            </p>
          )}

          <div className="flex flex-wrap items-center gap-1.5 pt-1 mt-auto">
            {resource.source_metadata?.language && (
              <LanguagePill language={resource.source_metadata.language} />
            )}
            {resource.tags && resource.tags.length > 0 ? (
              resource.tags.slice(0, 3).map((tag) => (
                <span
                  key={tag.id}
                  className="px-2.5 py-0.5 rounded-full bg-surface-muted/85 border border-outline/60 font-mono text-[10.5px] text-on-surface-muted"
                >
                  #{tag.name}
                </span>
              ))
            ) : (
              <span className="font-mono text-[10.5px] text-on-surface-muted/80">
                Saved {formatRelativeDate(resource.created_at)}
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="px-5 py-3 border-t border-outline/70 bg-surface-muted/30 flex items-center justify-between gap-2">
        {onChangeStatus ? (
          <select
            aria-label={`Change status for ${resource.title}`}
            value={resource.status}
            onChange={(e) => onChangeStatus(resource, e.target.value as ResourceStatus)}
            className={`pl-2.5 pr-6 py-0.5 rounded-full border font-mono text-mono-xs cursor-pointer focus:border-primary focus:ring-primary ${statusMeta.chipClass}`}
          >
            {RESOURCE_STATUSES.map((s) => (
              <option key={s.value} value={s.value} className="bg-surface text-on-surface">
                {s.label}
              </option>
            ))}
          </select>
        ) : (
          <span className={`px-2.5 py-0.5 rounded-full border font-mono text-mono-xs ${statusMeta.chipClass}`}>
            {statusMeta.label}
          </span>
        )}
        {actionButtons}
      </div>
    </motion.article>
  );
}
