import { useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { BookOpen, ExternalLink, Plus } from 'lucide-react';
import {
  useCollections,
  useCreateCollection,
  useResources,
  useUpdateResource,
} from '@/hooks/useDevAtlasData';
import {
  READING_TYPES,
  formatRelativeDate,
  getResourceStatusMeta,
  getResourceTypeMeta,
} from '@/lib/constants';
import { navOrigin } from '@/lib/navigation';
import { useToast } from '@/context/ToastContext';
import { CardSkeleton } from '@/components/common/BrandedLoader';
import { EmptyState } from '@/components/common/EmptyState';
import type { ResourceStatus } from '@/types/database';

export function ReadingCornerPage({ onOpenDrop }: { onOpenDrop: () => void }) {
  const { showToast } = useToast();
  const { data: resources = [], isLoading } = useResources();
  const { data: collections = [] } = useCollections();
  const updateResource = useUpdateResource();
  const createCollection = useCreateCollection();

  const [statusTab, setStatusTab] = useState<'all' | 'inbox' | 'reading' | 'finished'>('all');
  const [listTitle, setListTitle] = useState('');
  const [showListForm, setShowListForm] = useState(false);

  const readingItems = useMemo(
    () =>
      resources.filter(
        (r) =>
          READING_TYPES.includes(r.resource_type) ||
          r.status === 'reading' ||
          r.status === 'finished',
      ),
    [resources],
  );

  const filtered = useMemo(
    () =>
      readingItems.filter((r) => {
        if (statusTab === 'all') return true;
        return r.status === statusTab;
      }),
    [readingItems, statusTab],
  );

  const readingLists = useMemo(
    () => collections.filter((c) => c.kind === 'reading_list'),
    [collections],
  );

  const handleCreateReadingList = async (e: FormEvent) => {
    e.preventDefault();
    if (!listTitle.trim()) return;
    await createCollection.mutateAsync({
      title: listTitle.trim(),
      kind: 'reading_list',
      accent_color: 'secondary',
    });
    setListTitle('');
    setShowListForm(false);
    showToast('Reading list created.');
  };

  const origin = navOrigin('/reading', 'Reading');

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-outline pb-5">
        <div className="flex flex-col gap-1">
          <span className="font-mono text-mono-xs uppercase text-secondary tracking-wider">
            READING // PAPERS, DOCS &amp; ARTICLES
          </span>
          <h1 className="font-display text-headline-serif sm:text-display-editorial text-on-background">
            Reading queue &amp; lists.
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setShowListForm((v) => !v)}
            className="btn-tactile inline-flex items-center gap-1 px-3.5 py-2 rounded-full bg-secondary-container text-on-secondary-container font-mono text-mono-xs"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>New Reading List</span>
          </button>
          <button
            type="button"
            onClick={onOpenDrop}
            className="btn-tactile inline-flex items-center gap-1 px-4 py-2 rounded-full bg-secondary text-on-secondary ink-shadow-sm font-label text-label-md"
          >
            <span>+ Add to Reading</span>
          </button>
        </div>
      </section>

      <AnimatePresence initial={false}>
        {showListForm && (
          <motion.section
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.18 }}
            className="overflow-hidden"
          >
            <form
              onSubmit={handleCreateReadingList}
              className="bg-surface border border-outline rounded-md p-4 ink-shadow-sm flex flex-col sm:flex-row gap-2"
            >
              <input
                type="text"
                required
                value={listTitle}
                onChange={(e) => setListTitle(e.target.value)}
                placeholder="e.g., Distributed Systems Papers"
                className="flex-1 rounded-xs border border-outline bg-background/70 px-3 py-2 font-body text-body-sm"
              />
              <button
                type="submit"
                className="btn-tactile px-4 py-2 rounded-xs bg-secondary text-on-secondary ink-shadow-sm font-label text-label-md"
              >
                Create List
              </button>
            </form>
          </motion.section>
        )}
      </AnimatePresence>

      {/* Reading Lists stay inside /reading/lists/:id */}
      {readingLists.length > 0 && (
        <section className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {readingLists.map((list) => (
            <Link
              key={list.id}
              to={`/reading/lists/${list.id}`}
              className="bg-secondary-container/70 border border-secondary/25 rounded-md p-4 ink-shadow-sm ink-shadow-hover flex flex-col gap-1"
            >
              <span className="font-mono text-mono-xs uppercase text-on-secondary-container/80">
                READING LIST
              </span>
              <span className="font-headline text-headline-sm text-on-secondary-container">
                {list.title}
              </span>
              <span className="font-mono text-mono-xs text-on-secondary-container/80 tabular-nums">
                {list.resource_count ?? 0} item{list.resource_count === 1 ? '' : 's'}
              </span>
            </Link>
          ))}
        </section>
      )}

      {/* Filter Tabs */}
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Reading status filter">
        {[
          { id: 'all', label: `All (${readingItems.length})` },
          { id: 'inbox', label: 'Inbox' },
          { id: 'reading', label: 'Reading' },
          { id: 'finished', label: 'Finished' },
        ].map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={statusTab === t.id}
            type="button"
            onClick={() => setStatusTab(t.id as typeof statusTab)}
            className={`btn-tactile px-3.5 py-1 rounded-full border font-mono text-mono-xs ${
              statusTab === t.id
                ? 'bg-secondary text-on-secondary border-transparent shadow-sm'
                : 'bg-surface border-outline text-on-surface hover:bg-surface-muted'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {isLoading ? (
        <CardSkeleton count={3} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<BookOpen className="w-6 h-6" aria-hidden="true" />}
          title="Nothing to read here yet"
          description="Save a paper, article, documentation page, or tutorial from your Library or click below."
          action={
            <button
              type="button"
              onClick={onOpenDrop}
              className="btn-tactile px-4 py-2 rounded-full bg-secondary text-on-secondary ink-shadow-sm font-label text-label-md"
            >
              + Add to Reading
            </button>
          }
        />
      ) : (
        <div className="flex flex-col gap-3">
          {filtered.map((item) => {
            const typeMeta = getResourceTypeMeta(item.resource_type);
            const statusMeta = getResourceStatusMeta(item.status);
            return (
              <article
                key={item.id}
                className="bg-surface border border-outline rounded-md ink-shadow-sm ink-shadow-hover flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4"
              >
                <div className="min-w-0 flex-1 flex flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 rounded-full bg-secondary-container text-on-secondary-container font-mono text-[10.5px]">
                      {typeMeta.shortLabel}
                    </span>
                    <span className="font-mono text-mono-xs text-on-surface-muted">
                      {item.domain} · Saved {formatRelativeDate(item.created_at)}
                    </span>
                  </div>
                  <Link
                    to={`/library/${item.id}`}
                    state={origin}
                    className="font-display text-headline-serif text-on-surface hover:text-secondary leading-tight"
                  >
                    {item.title}
                  </Link>
                  {item.description && (
                    <p className="font-body text-body-sm text-on-surface-muted line-clamp-2">
                      {item.description}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <select
                    aria-label={`Reading status for ${item.title}`}
                    value={item.status}
                    onChange={(e) => {
                      const prev = item.status;
                      const next = e.target.value as ResourceStatus;
                      updateResource.mutate({
                        id: item.id,
                        status: next,
                        activityAction: 'status_changed',
                      });
                      showToast(`Marked as ${getResourceStatusMeta(next).label}`, 'success', {
                        label: 'Undo',
                        onClick: () => updateResource.mutate({ id: item.id, status: prev }),
                      });
                    }}
                    className={`pl-2 pr-6 rounded-xs border py-1 font-mono text-mono-xs ${statusMeta.chipClass}`}
                  >
                    <option value="inbox">Inbox</option>
                    <option value="reading">Reading</option>
                    <option value="finished">Finished</option>
                    <option value="active">Active</option>
                    <option value="archived">Archived</option>
                  </select>
                  <Link
                    to={`/library/${item.id}`}
                    state={origin}
                    className="px-2.5 py-1 rounded-xs bg-surface-muted border border-outline-strong font-mono text-mono-xs hover:bg-secondary-container"
                  >
                    Notes
                  </Link>
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Open ${item.title}`}
                    className="p-1.5 rounded-xs hover:bg-surface-muted"
                  >
                    <ExternalLink className="w-4 h-4" aria-hidden="true" />
                  </a>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
