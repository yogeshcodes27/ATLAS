import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Archive, Grid, List, Plus, Search, SlidersHorizontal, X } from 'lucide-react';
import {
  useCollections,
  useDeleteResource,
  useResources,
  useTags,
  useToggleCollectionResource,
  useUpdateResource,
} from '@/hooks/useDevAtlasData';
import { useToast } from '@/context/ToastContext';
import { RESOURCE_STATUSES, RESOURCE_TYPES, getResourceStatusMeta } from '@/lib/constants';
import { navOrigin } from '@/lib/navigation';
import { ResourceCard } from '@/components/resources/ResourceCard';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { CardSkeleton } from '@/components/common/BrandedLoader';
import { AnimatedCounter } from '@/components/common/PlaygroundMotion';
import { EmptyState } from '@/components/common/EmptyState';
import type { Resource, ResourceStatus, ResourceType } from '@/types/database';

type SortKey = 'newest' | 'oldest' | 'title' | 'stars' | 'opened';

export function StashPage({ onOpenDrop }: { onOpenDrop: (url?: string) => void }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const { showToast } = useToast();
  const { data: resources = [], isLoading } = useResources();
  const { data: tags = [] } = useTags();
  const { data: collections = [] } = useCollections();
  const updateMutation = useUpdateResource();
  const deleteMutation = useDeleteResource();
  const toggleCollection = useToggleCollectionResource();

  const initialView = searchParams.get('view');
  const initialStatus = searchParams.get('status') as ResourceStatus | null;

  const [query, setQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | 'pinned' | 'bookmarked' | ResourceType>(
    initialView === 'pinned' ? 'pinned' : initialView === 'bookmarked' ? 'bookmarked' : 'all',
  );
  const [statusFilter, setStatusFilter] = useState<'all' | ResourceStatus>(
    initialStatus && RESOURCE_STATUSES.some((s) => s.value === initialStatus)
      ? initialStatus
      : 'all',
  );
  const [tagFilter, setTagFilter] = useState<string>('all');
  const [collectionFilter, setCollectionFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<SortKey>(
    (searchParams.get('sort') as SortKey) || 'newest',
  );
  const [layoutMode, setLayoutMode] = useState<'grid' | 'list'>('grid');
  const [showFilters, setShowFilters] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Resource | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = resources.filter((r) => {
      if (kindFilter === 'pinned' && !r.is_pinned) return false;
      if (kindFilter === 'bookmarked' && !r.is_bookmarked) return false;
      if (
        kindFilter !== 'all' &&
        kindFilter !== 'pinned' &&
        kindFilter !== 'bookmarked' &&
        r.resource_type !== kindFilter
      ) {
        return false;
      }
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (tagFilter !== 'all' && !(r.tags ?? []).some((t) => t.name === tagFilter)) return false;
      if (collectionFilter !== 'all' && !(r.collection_ids ?? []).includes(collectionFilter)) {
        return false;
      }
      if (q) {
        const hay = `${r.title} ${r.description ?? ''} ${r.domain} ${r.url} ${(r.tags ?? [])
          .map((t) => t.name)
          .join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      switch (sortBy) {
        case 'oldest':
          return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
        case 'title':
          return a.title.localeCompare(b.title);
        case 'stars':
          return (b.source_metadata?.stars ?? -1) - (a.source_metadata?.stars ?? -1);
        case 'opened':
          return (
            new Date(b.last_opened_at ?? 0).getTime() -
            new Date(a.last_opened_at ?? 0).getTime()
          );
        case 'newest':
        default:
          return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      }
    });
  }, [resources, query, kindFilter, statusFilter, tagFilter, collectionFilter, sortBy]);

  const handleTogglePin = async (resource: Resource) => {
    const prev = resource.is_pinned;
    const next = !prev;
    try {
      await updateMutation.mutateAsync({
        id: resource.id,
        is_pinned: next,
        activityAction: next ? 'pinned' : 'unpinned',
      });
      showToast(next ? `Pinned "${resource.title}"` : `Unpinned "${resource.title}"`, 'success', {
        label: 'Undo',
        onClick: () => {
          updateMutation.mutate({ id: resource.id, is_pinned: prev });
        },
      });
    } catch {
      showToast('Could not update pin state.', 'error');
    }
  };

  const handleToggleBookmark = async (resource: Resource) => {
    const prev = resource.is_bookmarked;
    const next = !prev;
    try {
      await updateMutation.mutateAsync({ id: resource.id, is_bookmarked: next });
      showToast(next ? 'Bookmarked' : 'Bookmark removed', 'info', {
        label: 'Undo',
        onClick: () => {
          updateMutation.mutate({ id: resource.id, is_bookmarked: prev });
        },
      });
    } catch {
      showToast('Could not update bookmark.', 'error');
    }
  };

  const handleChangeStatus = async (resource: Resource, nextStatus: ResourceStatus) => {
    const prevStatus = resource.status;
    if (prevStatus === nextStatus) return;
    try {
      await updateMutation.mutateAsync({
        id: resource.id,
        status: nextStatus,
        activityAction: 'status_changed',
      });
      showToast(
        `Moved "${resource.title}" to ${getResourceStatusMeta(nextStatus).label}`,
        'success',
        {
          label: 'Undo',
          onClick: () => {
            updateMutation.mutate({ id: resource.id, status: prevStatus });
          },
        },
      );
    } catch {
      showToast('Could not update status.', 'error');
    }
  };

  const handleToggleCollection = async (
    collectionId: string,
    resource: Resource,
    present: boolean,
  ) => {
    const colName = collections.find((c) => c.id === collectionId)?.title ?? 'Collection';
    try {
      await toggleCollection.mutateAsync({
        collectionId,
        resourceId: resource.id,
        present,
      });
      showToast(
        present ? `Removed from ${colName}` : `Added to ${colName}`,
        'success',
        {
          label: 'Undo',
          onClick: () => {
            toggleCollection.mutate({
              collectionId,
              resourceId: resource.id,
              present: !present,
            });
          },
        },
      );
    } catch {
      showToast('Could not update collection.', 'error');
    }
  };

  const clearFilters = () => {
    setQuery('');
    setKindFilter('all');
    setStatusFilter('all');
    setTagFilter('all');
    setCollectionFilter('all');
    setSearchParams({});
  };

  const hasActiveFilters =
    Boolean(query.trim()) ||
    kindFilter !== 'all' ||
    statusFilter !== 'all' ||
    tagFilter !== 'all' ||
    collectionFilter !== 'all';

  const origin = navOrigin('/library', 'Library');

  return (
    <div className="flex flex-col gap-5">
      {/* Header */}
      <section className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-outline pb-5">
        <div className="flex flex-col gap-1">
          <span className="font-mono text-mono-xs uppercase text-primary tracking-wider">
            LIBRARY // SAVED RESOURCES
          </span>
          <div className="flex flex-wrap items-baseline gap-3">
            <h1 className="font-display text-headline-serif sm:text-display-editorial text-on-background">
              All saved resources.
            </h1>
            {resources.length > 0 && (
              <span className="px-2.5 py-0.5 rounded-full bg-surface-muted border border-outline font-mono text-[11px] text-on-surface-muted tabular-nums">
                <AnimatedCounter value={resources.length} /> saved
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:flex-none">
            <Search
              className="w-4 h-4 text-on-surface-muted absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <label htmlFor="library-search" className="sr-only">
              Search saved resources
            </label>
            <input
              id="library-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search titles, tags, domains..."
              className="w-full sm:w-64 pl-9 pr-3 py-2 rounded-full border border-outline bg-surface font-body text-body-sm focus:border-primary focus:ring-primary"
            />
          </div>

          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            className={`btn-tactile inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-outline font-mono text-mono-xs ${
              showFilters ? 'bg-mustard-container text-on-mustard-container' : 'bg-surface text-on-surface hover:bg-surface-muted'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Filters</span>
          </button>

          <div
            className="inline-flex rounded-full border border-outline bg-surface overflow-hidden p-0.5 gap-0.5"
            role="group"
            aria-label="Layout mode"
          >
            <button
              type="button"
              onClick={() => setLayoutMode('grid')}
              aria-label="Grid view"
              className={`relative px-3 py-1.5 rounded-full flex items-center gap-1 font-mono text-mono-xs transition-colors ${
                layoutMode === 'grid' ? 'text-on-primary' : 'text-on-surface hover:bg-surface-muted'
              }`}
            >
              {layoutMode === 'grid' && (
                <motion.span
                  layoutId="library-view-pill"
                  transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                  className="absolute inset-0 rounded-full bg-primary -z-0"
                />
              )}
              <Grid className="w-3.5 h-3.5 relative z-10" aria-hidden="true" />
              <span className="hidden sm:inline relative z-10">Grid</span>
            </button>
            <button
              type="button"
              onClick={() => setLayoutMode('list')}
              aria-label="List view"
              className={`relative px-3 py-1.5 rounded-full flex items-center gap-1 font-mono text-mono-xs transition-colors ${
                layoutMode === 'list' ? 'text-on-primary' : 'text-on-surface hover:bg-surface-muted'
              }`}
            >
              {layoutMode === 'list' && (
                <motion.span
                  layoutId="library-view-pill"
                  transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                  className="absolute inset-0 rounded-full bg-primary -z-0"
                />
              )}
              <List className="w-3.5 h-3.5 relative z-10" aria-hidden="true" />
              <span className="hidden sm:inline relative z-10">List</span>
            </button>
          </div>
        </div>
      </section>

      {/* Quick Filter Pills */}
      <section className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Quick filters">
          <button
            type="button"
            onClick={() => {
              setKindFilter('all');
              setStatusFilter('all');
            }}
            className={`relative btn-tactile px-3.5 py-1 rounded-full border font-mono text-mono-xs ${
              kindFilter === 'all' && statusFilter === 'all'
                ? 'text-surface border-transparent'
                : 'bg-surface border-outline text-on-surface hover:bg-surface-muted'
            }`}
          >
            {kindFilter === 'all' && statusFilter === 'all' && (
              <motion.span
                layoutId="library-status-pill"
                transition={{ type: 'spring', stiffness: 440, damping: 32 }}
                className="absolute inset-0 rounded-full bg-ink-black shadow-sm -z-0"
              />
            )}
            <span className="relative z-10">All ({resources.length})</span>
          </button>
          {(['inbox', 'evaluating', 'active'] as ResourceStatus[]).map((st) => {
            const meta = getResourceStatusMeta(st);
            const active = statusFilter === st;
            return (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(active ? 'all' : st)}
                className={`relative btn-tactile px-3.5 py-1 rounded-full border font-mono text-mono-xs ${
                  active ? 'text-surface border-transparent' : 'bg-surface border-outline text-on-surface hover:bg-surface-muted'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="library-status-pill"
                    transition={{ type: 'spring', stiffness: 440, damping: 32 }}
                    className="absolute inset-0 rounded-full bg-ink-black shadow-sm -z-0"
                  />
                )}
                <span className="relative z-10">{meta.label}</span>
              </button>
            );
          })}
          {[
            { id: 'pinned', label: 'Pinned ★' },
            { id: 'bookmarked', label: 'Bookmarked' },
            { id: 'repo', label: 'Repos' },
            { id: 'mcp', label: 'MCP' },
            { id: 'tool', label: 'Tools' },
            { id: 'paper', label: 'Papers' },
          ].map((pill) => {
            const active = kindFilter === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                onClick={() => setKindFilter(active ? 'all' : (pill.id as typeof kindFilter))}
                className={`relative btn-tactile px-3.5 py-1 rounded-full border font-mono text-mono-xs ${
                  active
                    ? 'text-on-primary border-transparent'
                    : pill.id === 'pinned'
                      ? 'bg-mustard-container/80 border-mustard/35 text-on-mustard-container hover:bg-mustard-container'
                      : 'bg-surface border-outline text-on-surface hover:bg-surface-muted'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="library-kind-pill"
                    transition={{ type: 'spring', stiffness: 440, damping: 32 }}
                    className="absolute inset-0 rounded-full bg-primary shadow-sm -z-0"
                  />
                )}
                <span className="relative z-10">{pill.label}</span>
              </button>
            );
          })}
        </div>
        <span className="font-mono text-mono-xs text-on-surface-muted tabular-nums">
          {filtered.length} item{filtered.length === 1 ? '' : 's'}
        </span>
      </section>

      {/* Expandable Advanced Filter Bar */}
      <AnimatePresence initial={false}>
        {showFilters && (
          <motion.section
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <div className="bg-surface border border-outline rounded-md p-4 ink-shadow-sm grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
              <div className="flex flex-col gap-1">
                <label htmlFor="filter-type" className="font-mono text-mono-xs text-on-surface-muted uppercase">
                  Type
                </label>
                <select
                  id="filter-type"
                  value={kindFilter}
                  onChange={(e) => setKindFilter(e.target.value as typeof kindFilter)}
                  className="rounded-xs border border-outline bg-background/60 pl-2.5 pr-8 py-1.5 font-body text-body-sm focus:border-primary focus:ring-primary"
                >
                  <option value="all">All Types</option>
                  <option value="pinned">Pinned Only</option>
                  <option value="bookmarked">Bookmarked Only</option>
                  {RESOURCE_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="filter-status" className="font-mono text-mono-xs text-on-surface-muted uppercase">
                  Status
                </label>
                <select
                  id="filter-status"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'all' | ResourceStatus)}
                  className="rounded-xs border border-outline bg-background/60 pl-2.5 pr-8 py-1.5 font-body text-body-sm focus:border-primary focus:ring-primary"
                >
                  <option value="all">Any Status</option>
                  {RESOURCE_STATUSES.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="filter-collection" className="font-mono text-mono-xs text-on-surface-muted uppercase">
                  Collection
                </label>
                <select
                  id="filter-collection"
                  value={collectionFilter}
                  onChange={(e) => setCollectionFilter(e.target.value)}
                  className="rounded-xs border border-outline bg-background/60 pl-2.5 pr-8 py-1.5 font-body text-body-sm focus:border-primary focus:ring-primary"
                >
                  <option value="all">All Collections</option>
                  {collections.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="filter-tag" className="font-mono text-mono-xs text-on-surface-muted uppercase">
                  Tag
                </label>
                <select
                  id="filter-tag"
                  value={tagFilter}
                  onChange={(e) => setTagFilter(e.target.value)}
                  className="rounded-xs border border-outline bg-background/60 pl-2.5 pr-8 py-1.5 font-body text-body-sm focus:border-primary focus:ring-primary"
                >
                  <option value="all">All Tags</option>
                  {tags.map((t) => (
                    <option key={t.id} value={t.name}>
                      #{t.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="filter-sort" className="font-mono text-mono-xs text-on-surface-muted uppercase">
                  Sort By
                </label>
                <select
                  id="filter-sort"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortKey)}
                  className="rounded-xs border border-outline bg-background/60 pl-2.5 pr-8 py-1.5 font-body text-body-sm focus:border-primary focus:ring-primary"
                >
                  <option value="newest">Newest Saved</option>
                  <option value="oldest">Oldest Saved</option>
                  <option value="title">Name (A–Z)</option>
                  <option value="stars">GitHub Stars</option>
                  <option value="opened">Recently Opened</option>
                </select>
              </div>
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      {/* Results */}
      {isLoading ? (
        <CardSkeleton count={6} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Archive className="w-6 h-6" aria-hidden="true" />}
          title={hasActiveFilters ? 'No matching resources' : 'Your Library is empty'}
          description={
            hasActiveFilters
              ? 'Try clearing filters or broadening your search.'
              : 'Save a GitHub repository, developer tool, research paper, or docs link to get started.'
          }
          action={
            hasActiveFilters ? (
              <button
                type="button"
                onClick={clearFilters}
                className="btn-tactile inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-surface-muted border border-outline font-label text-label-md"
              >
                <X className="w-4 h-4" aria-hidden="true" />
                <span>Clear filters</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onOpenDrop()}
                className="btn-tactile btn-cta-glow inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-tomato text-on-tomato ink-shadow-sm font-label text-label-md"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Add Resource</span>
              </button>
            )
          }
        />
      ) : (
        <section
          className={
            layoutMode === 'list'
              ? 'flex flex-col gap-2.5'
              : 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-gutter-lg'
          }
        >
          <AnimatePresence mode="popLayout">
            {filtered.map((resource, idx) => (
              <ResourceCard
                key={resource.id}
                resource={resource}
                mode={layoutMode}
                origin={origin}
                collections={collections}
                index={idx}
                onTogglePin={handleTogglePin}
                onToggleBookmark={handleToggleBookmark}
                onChangeStatus={handleChangeStatus}
                onToggleCollection={handleToggleCollection}
                onDelete={(r) => setDeleteTarget(r)}
              />
            ))}
          </AnimatePresence>
        </section>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete resource?"
        message={`This permanently removes "${deleteTarget?.title}" and its notes from your Library.`}
        confirmLabel="Delete"
        busy={deleteMutation.isPending}
        onConfirm={async () => {
          if (!deleteTarget) return;
          const target = deleteTarget;
          await deleteMutation.mutateAsync({ id: target.id, title: target.title });
          setDeleteTarget(null);
          showToast(`Deleted "${target.title}"`, 'info');
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
