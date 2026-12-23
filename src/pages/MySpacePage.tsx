import { useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  Archive,
  ExternalLink,
  History,
  Inbox as InboxIcon,
  Layers,
  Loader2,
  Pin,
  Sparkles,
  Zap,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { useActivityLogs, useCollections, useResources } from '@/hooks/useDevAtlasData';
import { useCaptureResource } from '@/hooks/useCaptureResource';
import { formatRelativeDate, getResourceStatusMeta, getResourceTypeMeta } from '@/lib/constants';
import { navOrigin } from '@/lib/navigation';
import { detectResourceType, isSafeHttpUrl } from '@/lib/url';
import { CardSkeleton, InlinePlaygroundLoader } from '@/components/common/BrandedLoader';
import { EmptyState } from '@/components/common/EmptyState';
import { AnimatedCounter, HeroConstellation, useSpotlightCard } from '@/components/common/PlaygroundMotion';
import { SpecimenCardHeader, getCardSurfaceTreatment } from '@/components/resources/SpecimenChrome';

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function formatActionLabel(action: string): string {
  switch (action) {
    case 'saved':
      return 'Saved';
    case 'pinned':
      return 'Pinned';
    case 'unpinned':
      return 'Unpinned';
    case 'note_added':
      return 'Added note on';
    case 'status_changed':
      return 'Updated status on';
    case 'collection_created':
      return 'Created collection';
    case 'project_created':
      return 'Created project';
    case 'task_completed':
      return 'Completed task';
    case 'deleted':
      return 'Deleted';
    default:
      return 'Updated';
  }
}

export function MySpacePage({ onOpenDrop }: { onOpenDrop: (url?: string) => void }) {
  const { profile, user } = useAuth();
  const { showToast } = useToast();
  const { data: resources = [], isLoading: loadingResources } = useResources();
  const { data: allCollections = [] } = useCollections();
  const { data: activities = [] } = useActivityLogs(6);
  const { capture, isPending: dropping } = useCaptureResource();

  const [quickUrl, setQuickUrl] = useState('');
  const [quickNote, setQuickNote] = useState('');
  const [duplicate, setDuplicate] = useState<{ id: string; title: string } | null>(null);

  const firstName =
    profile?.display_name?.split(' ')[0] || user?.email?.split('@')[0] || 'Developer';

  const collectionsCount = useMemo(
    () => allCollections.filter((c) => c.kind === 'collection').length,
    [allCollections],
  );
  const pinned = useMemo(() => resources.filter((r) => r.is_pinned).slice(0, 4), [resources]);
  const inbox = useMemo(() => resources.filter((r) => r.status === 'inbox'), [resources]);
  const continueItems = useMemo(
    () =>
      resources
        .filter((r) => r.status === 'evaluating' || r.status === 'reading' || r.status === 'active')
        .slice(0, 4),
    [resources],
  );
  const recentlyOpened = useMemo(
    () =>
      [...resources]
        .filter((r) => r.last_opened_at)
        .sort(
          (a, b) =>
            new Date(b.last_opened_at!).getTime() - new Date(a.last_opened_at!).getTime(),
        )
        .slice(0, 4),
    [resources],
  );
  const revisitItem = useMemo(() => {
    if (resources.length < 3) return null;
    const sorted = [...resources].sort(
      (a, b) =>
        new Date(a.last_opened_at ?? a.created_at).getTime() -
        new Date(b.last_opened_at ?? b.created_at).getTime(),
    );
    return sorted[0] ?? null;
  }, [resources]);

  const homeOrigin = navOrigin('/', 'Home');
  const detectedQuickType = useMemo(() => {
    const trimmed = quickUrl.trim();
    if (!isSafeHttpUrl(trimmed)) return null;
    return getResourceTypeMeta(detectResourceType(trimmed));
  }, [quickUrl]);
  const statSpotlight = useSpotlightCard('var(--color-primary)');

  const handleQuickAdd = async (e: FormEvent) => {
    e.preventDefault();
    setDuplicate(null);
    const outcome = await capture({
      url: quickUrl,
      status: 'inbox',
      initial_note: quickNote.trim() || null,
    });

    if (!outcome.ok) {
      if (outcome.duplicate) setDuplicate(outcome.duplicate);
      showToast(outcome.error ?? 'Could not save resource.', outcome.duplicate ? 'info' : 'error');
      return;
    }

    setQuickUrl('');
    setQuickNote('');
    showToast(
      outcome.warning ?? `Saved "${outcome.resource?.title ?? 'resource'}" to Inbox.`,
      outcome.warning ? 'info' : 'success',
    );
  };

  if (loadingResources) {
    return (
      <div className="flex flex-col gap-6">
        <div className="h-24 skeleton-shimmer border border-outline rounded-md" />
        <CardSkeleton count={3} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-7">
      {/* Top Grid: Greeting + Stats + Quick Add (7 cols) | Pinned (5 cols) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 flex flex-col gap-5">
          <div className="bg-surface/75 backdrop-blur-sm border border-outline rounded-lg p-5 ink-shadow-sm flex items-center justify-between gap-4">
            <div className="flex flex-col gap-1.5 min-w-0">
              <span className="font-mono text-mono-xs uppercase text-primary tracking-wider">
                HOME // WORKSPACE OVERVIEW
              </span>
              <h1 className="font-display text-headline-serif sm:text-display-editorial text-on-background">
                {getGreeting()}, {firstName}.
              </h1>
              <p className="font-body text-body-md text-on-surface-muted max-w-xl">
                {resources.length === 0
                  ? 'Paste your first repository, tool, paper, or link below to start building your Library.'
                  : `${inbox.length} item${inbox.length === 1 ? '' : 's'} in Inbox · ${pinned.length} pinned · ${collectionsCount} collection${collectionsCount === 1 ? '' : 's'}.`}
              </p>
            </div>
            <div className="hidden md:block shrink-0">
              <HeroConstellation />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: 'Library', value: resources.length, Icon: Archive, chip: 'bg-primary-container text-primary', spot: 'var(--color-primary)', to: '/library' },
              { label: 'Pinned', value: resources.filter((r) => r.is_pinned).length, Icon: Pin, chip: 'bg-tomato-container text-tomato', spot: 'var(--color-tomato)', to: '/library?view=pinned' },
              { label: 'Inbox', value: inbox.length, Icon: InboxIcon, chip: 'bg-mustard-container text-on-mustard-container', spot: 'var(--color-mustard)', to: '/library?status=inbox' },
              { label: 'Collections', value: collectionsCount, Icon: Layers, chip: 'bg-secondary-container text-secondary', spot: 'var(--color-secondary)', to: '/collections' },
            ].map((stat, idx) => {
              const Icon = stat.Icon;
              return (
                <motion.div
                  key={stat.label}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2, delay: idx * 0.04 }}
                >
                  <Link
                    to={stat.to}
                    onMouseMove={statSpotlight.onMouseMove}
                    style={{ '--spot-rgb': stat.spot } as React.CSSProperties}
                    className="spotlight-card block bg-surface border border-outline rounded-md px-3.5 py-3 ink-shadow-sm ink-shadow-hover"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-headline text-headline-lg text-on-surface tabular-nums">
                        <AnimatedCounter value={stat.value} />
                      </span>
                      <span className={`w-7 h-7 rounded-full ${stat.chip} flex items-center justify-center shrink-0`}>
                        <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                      </span>
                    </div>
                    <span className="font-mono text-mono-xs text-on-surface-muted uppercase block mt-1">
                      {stat.label}
                    </span>
                  </Link>
                </motion.div>
              );
            })}
          </div>

          {/* Unified Quick Add */}
          <form
            onSubmit={handleQuickAdd}
            className="bg-surface border border-outline rounded-md p-4 sm:p-5 ink-shadow flex flex-col gap-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-headline text-headline-sm text-on-surface flex items-center gap-1.5">
                <Zap className="w-4 h-4 text-tomato" aria-hidden="true" />
                <span>Quick Add</span>
              </span>
              <AnimatePresence mode="wait">
                {detectedQuickType ? (
                  <motion.span
                    key={detectedQuickType.value}
                    initial={{ opacity: 0, scale: 0.9, y: -2 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.9 }}
                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-primary-container text-on-primary-container font-mono text-[10.5px] font-medium"
                  >
                    <Sparkles className="w-3 h-3" aria-hidden="true" />
                    <span>Detected: {detectedQuickType.label}</span>
                  </motion.span>
                ) : (
                  <span className="font-mono text-mono-xs text-on-surface-muted">
                    saves to Inbox · auto-fetches GitHub info
                  </span>
                )}
              </AnimatePresence>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <label htmlFor="quick-url" className="sr-only">
                Resource URL
              </label>
              <input
                id="quick-url"
                type="url"
                required
                value={quickUrl}
                onChange={(e) => {
                  setQuickUrl(e.target.value);
                  if (duplicate) setDuplicate(null);
                }}
                placeholder="https://github.com/..."
                className="flex-1 rounded-xs border border-outline bg-background/70 px-3 py-2 font-mono text-mono-sm text-on-surface placeholder:text-on-surface-muted focus:border-primary focus:ring-primary"
              />
              <motion.button
                type="submit"
                whileTap={{ scale: 0.96 }}
                disabled={dropping}
                className="btn-tactile btn-cta-glow inline-flex items-center justify-center gap-1.5 px-5 py-2 rounded-full bg-primary text-on-primary ink-shadow-sm font-label text-label-lg shrink-0 disabled:opacity-60"
              >
                {dropping && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                <span>{dropping ? 'Saving...' : 'Save'}</span>
              </motion.button>
            </div>
            {dropping && <InlinePlaygroundLoader label="Capturing & indexing resource..." />}
            {duplicate && (
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xs bg-tomato-container font-mono text-mono-xs text-on-tomato-container">
                <span className="inline-flex items-center gap-1.5 truncate">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">Already saved: {duplicate.title}</span>
                </span>
                <Link
                  to={`/library/${duplicate.id}`}
                  state={homeOrigin}
                  className="underline font-semibold shrink-0"
                >
                  Open
                </Link>
              </div>
            )}
            <label htmlFor="quick-note" className="sr-only">
              Optional note
            </label>
            <input
              id="quick-note"
              type="text"
              value={quickNote}
              onChange={(e) => setQuickNote(e.target.value)}
              placeholder="Optional note..."
              className="w-full rounded-xs border border-outline/80 bg-surface-muted/40 px-3 py-1.5 font-body text-body-sm text-on-surface placeholder:text-on-surface-muted focus:border-primary focus:ring-primary"
            />
          </form>
        </div>

        {/* Pinned */}
        <aside
          aria-label="Pinned resources"
          className="lg:col-span-5 bg-mustard-container/55 border border-mustard/35 rounded-md p-5 ink-shadow-sm flex flex-col gap-3"
        >
          <div className="flex items-center justify-between border-b border-outline/70 pb-2.5">
            <div className="flex items-center gap-1.5">
              <Pin className="w-4 h-4 text-tomato fill-tomato" aria-hidden="true" />
              <h2 className="font-headline text-headline-md text-on-surface">Pinned</h2>
            </div>
            <Link to="/library?view=pinned" className="font-mono text-mono-xs text-on-surface hover:text-primary underline">
              See all ({resources.filter((r) => r.is_pinned).length})
            </Link>
          </div>

          {pinned.length === 0 ? (
            <div className="bg-surface/80 border border-dashed border-outline rounded-sm p-4 text-center flex flex-col gap-2">
              <p className="font-body text-body-sm text-on-surface-muted">
                Pin important repos or references from your Library for quick access here.
              </p>
              <Link to="/library" className="font-mono text-mono-xs text-primary underline">
                Open Library &rarr;
              </Link>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {pinned.map((item) => (
                <div
                  key={item.id}
                  className="bg-surface border border-outline rounded-sm p-3 flex items-start justify-between gap-2 ink-shadow-hover"
                >
                  <div className="min-w-0">
                    <Link
                      to={`/library/${item.id}`}
                      state={homeOrigin}
                      className="font-headline text-headline-sm text-on-surface hover:text-primary block truncate"
                    >
                      {item.title}
                    </Link>
                    <p className="font-mono text-mono-xs text-on-surface-muted truncate">
                      {item.domain}
                      {item.source_metadata?.language ? ` · ${item.source_metadata.language}` : ''}
                    </p>
                  </div>
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Open ${item.title}`}
                    className="p-1.5 rounded-full hover:bg-surface-muted text-on-surface-muted hover:text-primary shrink-0"
                  >
                    <ExternalLink className="w-4 h-4" aria-hidden="true" />
                  </a>
                </div>
              ))}
            </div>
          )}
        </aside>
      </section>

      {/* Main Row: Continue Exploring (8 cols) | Inbox (4 cols) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 flex flex-col gap-3 min-w-0">
          <div className="flex items-center justify-between border-b border-outline pb-2">
            <h2 className="font-headline text-headline-lg text-on-background">
              Continue Exploring
            </h2>
            <Link to="/library" className="font-mono text-mono-xs text-primary hover:underline">
              Open Library &rarr;
            </Link>
          </div>

          {continueItems.length === 0 ? (
            <EmptyState
              icon={<Sparkles className="w-6 h-6" aria-hidden="true" />}
              title="Nothing active right now"
              description="Move saved items to To Explore, Reading, or Active to surface them here."
              action={
                <button
                  type="button"
                  onClick={() => onOpenDrop()}
                  className="btn-tactile px-4 py-2 rounded-full bg-tomato text-on-tomato ink-shadow-sm font-label text-label-md"
                >
                  + Add Resource
                </button>
              }
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch">
              {continueItems.map((item) => {
                const statusMeta = getResourceStatusMeta(item.status);
                const surfaceFx = getCardSurfaceTreatment(item.resource_type, {
                  domain: item.domain,
                  subtitle: item.source_metadata?.full_name ?? item.title,
                });
                return (
                  <article
                    key={item.id}
                    onMouseMove={statSpotlight.onMouseMove}
                    style={{ '--spot-rgb': surfaceFx.spotRgbVar } as React.CSSProperties}
                    className={`group spotlight-card relative h-full bg-surface ${surfaceFx.surfaceTintClass} border border-outline rounded-md overflow-hidden ink-shadow-sm ink-shadow-hover flex flex-col justify-between`}
                  >
                    {surfaceFx.leftSpine}
                    <div className="flex flex-col flex-1 min-w-0">
                      {surfaceFx.topBanner}
                      <div className="relative p-4 flex flex-col gap-2 min-w-0 overflow-hidden">
                        {surfaceFx.watermark && (
                          <div className="absolute -right-3 -bottom-3 pointer-events-none">
                            {surfaceFx.watermark}
                          </div>
                        )}
                        <SpecimenCardHeader
                          resourceType={item.resource_type}
                          domain={item.domain}
                          isPinned={item.is_pinned}
                          rightSlot={
                            <span
                              className={`px-2 py-0.5 rounded-full border font-mono text-[10px] ${statusMeta.chipClass}`}
                            >
                              {statusMeta.label}
                            </span>
                          }
                        />
                        <Link
                          to={`/library/${item.id}`}
                          state={homeOrigin}
                          className="font-display text-headline-serif text-on-surface hover:text-primary leading-tight break-words mt-0.5"
                        >
                          {item.title}
                        </Link>
                        {item.description && (
                          <p className="font-body text-body-sm text-on-surface-muted line-clamp-2">
                            {item.description}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="px-4 py-2.5 border-t border-outline/70 bg-surface-muted/25 flex items-center justify-between gap-2">
                      <span className="font-mono text-mono-xs text-primary truncate">
                        {item.next_experiment ? `Next step: ${item.next_experiment}` : item.domain}
                      </span>
                      <Link
                        to={`/library/${item.id}`}
                        state={homeOrigin}
                        className="font-label text-label-md text-on-surface hover:text-primary underline shrink-0"
                      >
                        Details
                      </Link>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {/* Inbox Queue */}
        <section className="lg:col-span-4 bg-surface border border-outline rounded-md p-4 ink-shadow-sm flex flex-col gap-2.5">
          <div className="flex items-center justify-between border-b border-outline pb-2">
            <h2 className="font-headline text-headline-md text-on-surface">Inbox</h2>
            <span className="px-2 py-0.5 rounded-full bg-tomato-container text-on-tomato-container font-mono text-mono-xs tabular-nums font-medium">
              {inbox.length}
            </span>
          </div>
          {inbox.length === 0 ? (
            <p className="font-body text-body-sm text-on-surface-muted py-2">
              Inbox zero. Everything is organized.
            </p>
          ) : (
            <div className="divide-y divide-outline/70">
              {inbox.slice(0, 5).map((item) => (
                <div key={item.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <Link
                      to={`/library/${item.id}`}
                      state={homeOrigin}
                      className="font-label text-label-lg text-on-surface hover:text-primary block truncate"
                    >
                      {item.title}
                    </Link>
                    <span className="font-mono text-mono-xs text-on-surface-muted block truncate">
                      {item.domain} · {formatRelativeDate(item.created_at)}
                    </span>
                  </div>
                  <Link
                    to={`/library/${item.id}`}
                    state={homeOrigin}
                    className="btn-tactile px-2.5 py-0.5 rounded-full border border-outline bg-surface-muted font-mono text-mono-xs hover:bg-primary hover:text-on-primary shrink-0"
                  >
                    Sort
                  </Link>
                </div>
              ))}
            </div>
          )}
        </section>
      </section>

      {/* Recent Activity */}
      <section className="bg-surface border border-outline rounded-md p-4 ink-shadow-sm flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <span className="font-mono text-mono-xs uppercase text-on-surface-muted">
            RECENT ACTIVITY
          </span>
          <Link to="/library?sort=newest" className="font-mono text-mono-xs text-primary underline">
            View Library
          </Link>
        </div>
        {activities.length === 0 ? (
          <p className="font-body text-body-sm text-on-surface-muted py-1">
            Activity will appear here as you save, organize, and annotate resources.
          </p>
        ) : (
          <div className="divide-y divide-outline font-body text-body-sm">
            {activities.map((act) => (
              <div key={act.id} className="py-1.5 flex items-center justify-between gap-3">
                <span className="min-w-0 truncate">
                  <strong className="font-medium">{formatActionLabel(act.action)}</strong>{' '}
                  {act.entity_type === 'resource' && act.entity_id ? (
                    <Link
                      to={`/library/${act.entity_id}`}
                      state={homeOrigin}
                      className="underline hover:text-primary"
                    >
                      {act.entity_title}
                    </Link>
                  ) : (
                    <span>{act.entity_title}</span>
                  )}
                </span>
                <span className="font-mono text-mono-xs text-on-surface-muted shrink-0">
                  {formatRelativeDate(act.created_at)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Compact Secondary Footer Strips: Recently Opened & Revisit Later */}
      {(recentlyOpened.length > 0 || revisitItem) && (
        <section className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
          {recentlyOpened.length > 0 && (
            <div className="bg-surface/70 border border-outline rounded-sm px-3.5 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-mono-xs">
              <span className="text-on-surface-muted uppercase shrink-0">Recently opened:</span>
              {recentlyOpened.map((item) => (
                <Link
                  key={item.id}
                  to={`/library/${item.id}`}
                  state={homeOrigin}
                  className="text-on-surface hover:text-primary underline truncate max-w-[180px]"
                >
                  {item.title}
                </Link>
              ))}
            </div>
          )}

          {revisitItem && (
            <div className="bg-secondary-container/70 border border-outline rounded-sm px-3.5 py-2.5 flex items-center justify-between gap-3 font-mono text-mono-xs text-on-secondary-container">
              <div className="flex items-center gap-2 min-w-0">
                <History className="w-3.5 h-3.5 text-secondary shrink-0" aria-hidden="true" />
                <span className="uppercase shrink-0">Revisit later:</span>
                <Link
                  to={`/library/${revisitItem.id}`}
                  state={homeOrigin}
                  className="underline font-medium truncate"
                >
                  {revisitItem.title}
                </Link>
              </div>
              <span className="shrink-0 opacity-80">
                {formatRelativeDate(revisitItem.last_opened_at ?? revisitItem.created_at)}
              </span>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
