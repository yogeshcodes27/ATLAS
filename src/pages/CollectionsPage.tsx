import { useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Layers, Plus } from 'lucide-react';
import { useCollections, useCreateCollection } from '@/hooks/useDevAtlasData';
import { ACCENT_BADGE_CLASS, formatRelativeDate } from '@/lib/constants';
import { useToast } from '@/context/ToastContext';
import { CardSkeleton } from '@/components/common/BrandedLoader';
import { useSpotlightCard } from '@/components/common/PlaygroundMotion';
import { EmptyState } from '@/components/common/EmptyState';
import type { AccentColor } from '@/types/database';

export function CollectionsPage() {
  const { showToast } = useToast();
  const { data: allCollections = [], isLoading } = useCollections();
  const createCollection = useCreateCollection();

  const [creatorOpen, setCreatorOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [accent, setAccent] = useState<AccentColor>('primary');
  const { onMouseMove, spotlightStyle } = useSpotlightCard('var(--color-mustard)');

  const collections = useMemo(
    () => allCollections.filter((c) => c.kind === 'collection'),
    [allCollections],
  );
  const featured = collections.find((c) => c.is_featured) ?? collections[0] ?? null;

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    try {
      await createCollection.mutateAsync({
        title: title.trim(),
        description: description.trim() || null,
        accent_color: accent,
        kind: 'collection',
      });
      setTitle('');
      setDescription('');
      setCreatorOpen(false);
      showToast('Collection created.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not create collection.', 'error');
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-outline pb-5">
        <div className="flex flex-col gap-1">
          <span className="font-mono text-mono-xs uppercase text-primary tracking-wider">
            COLLECTIONS // ORGANIZED GROUPS
          </span>
          <h1 className="font-display text-headline-serif sm:text-display-editorial text-on-background">
            Group related resources.
          </h1>
        </div>
        <button
          type="button"
          onClick={() => setCreatorOpen((v) => !v)}
          className="btn-tactile inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-mustard text-on-mustard ink-shadow-sm font-label text-label-md shrink-0"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>New Collection</span>
        </button>
      </section>

      <AnimatePresence>
        {creatorOpen && (
          <motion.section
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <form
              onSubmit={handleCreate}
              className="bg-surface border border-outline rounded-md p-5 ink-shadow grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
            >
              <div className="md:col-span-3 flex flex-col gap-1">
                <label htmlFor="col-title" className="font-label text-label-md">
                  Name
                </label>
                <input
                  id="col-title"
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., MCP Tooling"
                  className="rounded-xs border border-outline bg-background/70 px-3 py-2 font-body text-body-sm"
                />
              </div>
              <div className="md:col-span-5 flex flex-col gap-1">
                <label htmlFor="col-desc" className="font-label text-label-md">
                  Description (optional)
                </label>
                <input
                  id="col-desc"
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="What belongs in this collection?"
                  className="rounded-xs border border-outline bg-background/70 px-3 py-2 font-body text-body-sm"
                />
              </div>
              <div className="md:col-span-2 flex flex-col gap-1">
                <label htmlFor="col-color" className="font-label text-label-md">
                  Color
                </label>
                <select
                  id="col-color"
                  value={accent}
                  onChange={(e) => setAccent(e.target.value as AccentColor)}
                  className="rounded-xs border border-outline bg-background/70 px-2.5 py-2 font-body text-body-sm"
                >
                  <option value="primary">Green</option>
                  <option value="secondary">Blue</option>
                  <option value="tomato">Tomato</option>
                  <option value="mustard">Mustard</option>
                </select>
              </div>
              <div className="md:col-span-2">
                <button
                  type="submit"
                  disabled={createCollection.isPending}
                  className="btn-tactile w-full px-4 py-2 rounded-xs bg-primary text-on-primary ink-shadow-sm font-label text-label-md"
                >
                  Create
                </button>
              </div>
            </form>
          </motion.section>
        )}
      </AnimatePresence>

      {isLoading ? (
        <CardSkeleton count={3} />
      ) : collections.length === 0 ? (
        <EmptyState
          icon={<Layers className="w-6 h-6" aria-hidden="true" />}
          title="No collections yet"
          description="Create groups of related links from your Library. Deleting a collection never deletes its resources."
          action={
            <button
              type="button"
              onClick={() => setCreatorOpen(true)}
              className="btn-tactile px-4 py-2 rounded-full bg-mustard text-on-mustard ink-shadow-sm font-label text-label-md"
            >
              + New Collection
            </button>
          }
        />
      ) : (
        <>
          {featured && (
            <section className="bg-mustard-container/50 border border-mustard/35 rounded-lg p-5 sm:p-6 ink-shadow grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
              <div className="lg:col-span-8 flex flex-col gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-full bg-tomato text-on-tomato font-mono text-[10.5px] font-medium">
                    Featured
                  </span>
                  <span className="font-mono text-mono-xs text-on-mustard-container tabular-nums">
                    {featured.resource_count ?? 0} resource{featured.resource_count === 1 ? '' : 's'} · Updated{' '}
                    {formatRelativeDate(featured.updated_at)}
                  </span>
                </div>
                <h2 className="font-display text-headline-serif text-on-surface">
                  {featured.title}
                </h2>
                {featured.description && (
                  <p className="font-body text-body-md text-on-surface-muted">
                    {featured.description}
                  </p>
                )}
              </div>
              <div className="lg:col-span-4 bg-surface border border-outline rounded-md p-4 ink-shadow-sm flex flex-col gap-2">
                <span className="font-mono text-mono-xs text-on-surface-muted">INCLUDED</span>
                {(featured.preview_resources ?? []).length === 0 ? (
                  <span className="font-body text-body-sm text-on-surface-muted">
                    Open to add resources from your Library.
                  </span>
                ) : (
                  featured.preview_resources!.map((r) => (
                    <Link
                      key={r.id}
                      to={`/library/${r.id}`}
                      state={{ from: `/collections/${featured.id}`, fromLabel: featured.title }}
                      className="font-mono text-mono-xs text-primary hover:underline truncate"
                    >
                      {r.title}
                    </Link>
                  ))
                )}
                <Link
                  to={`/collections/${featured.id}`}
                  className="font-label text-label-md text-on-surface hover:text-primary underline pt-1"
                >
                  Open collection &rarr;
                </Link>
              </div>
            </section>
          )}

          <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-gutter-lg items-stretch">
            {collections.map((col, idx) => (
              <motion.article
                key={col.id}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, delay: idx * 0.03 }}
                onMouseMove={onMouseMove}
                style={spotlightStyle}
                className="spotlight-card h-full bg-surface border border-outline rounded-md p-5 ink-shadow-sm ink-shadow-hover flex flex-col justify-between gap-4"
              >
                <div className="flex flex-col gap-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`px-2.5 py-0.5 rounded-full font-mono text-[10.5px] font-medium ${ACCENT_BADGE_CLASS[col.accent_color]}`}
                    >
                      {col.resource_count ?? 0} item{col.resource_count === 1 ? '' : 's'}
                    </span>
                    <span className="font-mono text-[11px] text-on-surface-muted">
                      {formatRelativeDate(col.updated_at)}
                    </span>
                  </div>
                  <h3 className="font-headline text-headline-lg text-on-surface">{col.title}</h3>
                  {col.description && (
                    <p className="font-body text-body-sm text-on-surface-muted line-clamp-3">
                      {col.description}
                    </p>
                  )}
                </div>
                <Link
                  to={`/collections/${col.id}`}
                  className="font-label text-label-md text-primary hover:underline self-start"
                >
                  Open collection &rarr;
                </Link>
              </motion.article>
            ))}
          </section>
        </>
      )}
    </div>
  );
}
