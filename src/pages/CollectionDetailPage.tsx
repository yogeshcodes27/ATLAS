import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, Check, Plus, Star, Trash2 } from 'lucide-react';
import {
  useCollections,
  useCreateNote,
  useDeleteCollection,
  useDeleteNote,
  useNotes,
  useResources,
  useToggleCollectionResource,
  useUpdateCollection,
} from '@/hooks/useDevAtlasData';
import { ACCENT_BADGE_CLASS, formatRelativeDate } from '@/lib/constants';
import { navOrigin } from '@/lib/navigation';
import { useToast } from '@/context/ToastContext';
import { ResourceCard } from '@/components/resources/ResourceCard';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { BrandedLoader } from '@/components/common/BrandedLoader';

export function CollectionDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const { data: collections = [], isLoading } = useCollections();
  const { data: resources = [] } = useResources();
  const { data: notes = [] } = useNotes({ collection_id: id });
  const updateCol = useUpdateCollection();
  const deleteCol = useDeleteCollection();
  const toggleRes = useToggleCollectionResource();
  const createNote = useCreateNote();
  const deleteNote = useDeleteNote(`col:${id}`);

  const collection = collections.find((c) => c.id === id);
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [noteText, setNoteText] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  if (isLoading) return <BrandedLoader label="Opening..." />;

  if (!collection) {
    return (
      <div className="bg-surface border border-outline rounded-md p-8 text-center flex flex-col items-center gap-3 ink-shadow-sm">
        <h1 className="font-headline text-headline-lg">Not found</h1>
        <Link
          to="/collections"
          className="btn-tactile px-4 py-2 rounded-full bg-primary text-on-primary ink-shadow-sm font-label text-label-md"
        >
          Back to Collections
        </Link>
      </div>
    );
  }

  const isReadingList = collection.kind === 'reading_list';
  const backPath = isReadingList ? '/reading' : '/collections';
  const backLabel = isReadingList ? 'Reading' : 'Collections';
  const currentPath = isReadingList ? `/reading/lists/${collection.id}` : `/collections/${collection.id}`;
  const origin = navOrigin(currentPath, collection.title);

  const members = resources.filter((r) => (r.collection_ids ?? []).includes(collection.id));
  const nonMembers = resources.filter((r) => !(r.collection_ids ?? []).includes(collection.id));

  const startEdit = () => {
    setEditTitle(collection.title);
    setEditDesc(collection.description ?? '');
    setEditing(true);
  };

  const saveEdit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await updateCol.mutateAsync({
        id: collection.id,
        patch: { title: editTitle.trim(), description: editDesc.trim() || null },
      });
      setEditing(false);
      showToast('Updated.');
    } catch {
      showToast('Could not update.', 'error');
    }
  };

  const handleAddNote = async (e: FormEvent) => {
    e.preventDefault();
    if (!noteText.trim()) return;
    await createNote.mutateAsync({
      collection_id: collection.id,
      content: noteText.trim(),
      label: null,
      entityTitle: collection.title,
    });
    setNoteText('');
    showToast('Note added.');
  };

  const handleRemoveMember = (resourceId: string, resourceTitle: string) => {
    toggleRes.mutate({ collectionId: collection.id, resourceId, present: true });
    showToast(`Removed "${resourceTitle}"`, 'info', {
      label: 'Undo',
      onClick: () => toggleRes.mutate({ collectionId: collection.id, resourceId, present: false }),
    });
  };

  return (
    <div className="flex flex-col gap-6">
      <section className="bg-surface border border-outline rounded-md p-5 sm:p-6 ink-shadow flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Link
              to={backPath}
              className="inline-flex items-center gap-1 font-mono text-mono-xs text-on-surface-muted hover:text-on-surface"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Back to {backLabel}</span>
            </Link>
            <span
              className={`px-2.5 py-0.5 rounded-full font-mono text-[10.5px] font-medium ${ACCENT_BADGE_CLASS[collection.accent_color]}`}
            >
              {isReadingList ? 'Reading List' : 'Collection'} · {members.length}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {!isReadingList && (
              <button
                type="button"
                onClick={() =>
                  updateCol.mutate({
                    id: collection.id,
                    patch: { is_featured: !collection.is_featured },
                  })
                }
                className={`btn-tactile inline-flex items-center gap-1 px-3 py-1 rounded-full border font-mono text-mono-xs ${
                  collection.is_featured
                    ? 'bg-mustard text-on-mustard border-transparent shadow-sm'
                    : 'bg-surface-muted border-outline text-on-surface'
                }`}
              >
                <Star className={`w-3.5 h-3.5 ${collection.is_featured ? 'fill-current' : ''}`} />
                <span>{collection.is_featured ? 'Featured' : 'Feature'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={startEdit}
              className="btn-tactile px-3 py-1 rounded-full bg-surface-muted border border-outline font-mono text-mono-xs"
            >
              Rename / Edit
            </button>
            <button
              type="button"
              onClick={() => setConfirmOpen(true)}
              className="btn-tactile px-3 py-1 rounded-full bg-tomato-container text-on-tomato-container font-mono text-mono-xs"
            >
              Delete
            </button>
          </div>
        </div>

        {editing ? (
          <form onSubmit={saveEdit} className="flex flex-col gap-3">
            <input
              type="text"
              required
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              className="rounded-xs border border-outline bg-background/70 px-3 py-2 font-headline text-headline-md"
            />
            <textarea
              rows={2}
              value={editDesc}
              onChange={(e) => setEditDesc(e.target.value)}
              placeholder="Description..."
              className="rounded-xs border border-outline bg-background/70 px-3 py-2 font-body text-body-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="btn-tactile px-3 py-1.5 rounded-xs bg-surface-muted border border-outline font-label text-label-md"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn-tactile px-4 py-1.5 rounded-xs bg-primary text-on-primary ink-shadow-sm font-label text-label-md"
              >
                Save
              </button>
            </div>
          </form>
        ) : (
          <>
            <h1 className="font-display text-headline-serif sm:text-display-editorial text-on-background">
              {collection.title}
            </h1>
            {collection.description && (
              <p className="font-body text-body-md text-on-surface-muted max-w-2xl">
                {collection.description}
              </p>
            )}
          </>
        )}
      </section>

      {/* Resources */}
      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between border-b border-outline pb-2">
          <h2 className="font-headline text-headline-lg">Resources ({members.length})</h2>
          <button
            type="button"
            onClick={() => setPickerOpen((v) => !v)}
            className="btn-tactile inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full bg-primary text-on-primary ink-shadow-sm font-mono text-mono-xs"
          >
            {pickerOpen ? (
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{pickerOpen ? 'Done' : 'Add from Library'}</span>
          </button>
        </div>

        <AnimatePresence initial={false}>
          {pickerOpen && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.18 }}
              className="overflow-hidden"
            >
              <div className="bg-surface-muted/70 border border-outline rounded-md p-4 flex flex-col gap-2">
                <span className="font-mono text-mono-xs uppercase text-on-surface-muted">
                  Select resources to add
                </span>
                {nonMembers.length === 0 ? (
                  <p className="font-body text-body-sm text-on-surface-muted">
                    Every resource in your Library is already here.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {nonMembers.map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() =>
                          toggleRes.mutate({ collectionId: collection.id, resourceId: r.id, present: false })
                        }
                        className="btn-tactile px-3 py-1 rounded-full bg-surface border border-outline font-mono text-mono-xs hover:bg-primary-container"
                      >
                        + {r.title}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {members.length === 0 ? (
          <p className="font-body text-body-sm text-on-surface-muted bg-surface/80 border border-dashed border-outline-strong rounded-md p-6 text-center">
            No resources added yet. Click &ldquo;Add from Library&rdquo; above.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-gutter-lg items-stretch">
            {members.map((r, idx) => (
              <div key={r.id} className="flex flex-col h-full gap-1.5 min-w-0">
                <div className="flex-1 min-w-0">
                  <ResourceCard resource={r} origin={origin} index={idx} />
                </div>
                <button
                  type="button"
                  onClick={() => handleRemoveMember(r.id, r.title)}
                  className="self-end font-mono text-mono-xs text-on-surface-muted hover:text-tomato underline"
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Notes */}
      <section className="bg-surface border border-outline rounded-md overflow-hidden ink-shadow-sm flex flex-col">
        <div className="px-4 py-3 border-b border-outline bg-surface-muted/60 flex items-center justify-between">
          <h2 className="font-headline text-headline-md">Notes</h2>
          <span className="font-mono text-mono-xs text-on-surface-muted">{notes.length} notes</span>
        </div>
        <div className="divide-y divide-outline/70">
          {notes.map((n) => (
            <div key={n.id} className="p-4 flex items-start justify-between gap-3">
              <div>
                <span className="font-mono text-mono-xs text-on-surface-muted block mb-1">
                  {formatRelativeDate(n.created_at)}
                </span>
                <p className="font-body text-body-sm whitespace-pre-wrap">{n.content}</p>
              </div>
              <button
                type="button"
                onClick={() => deleteNote.mutate(n.id)}
                aria-label="Delete note"
                className="text-on-surface-muted hover:text-tomato"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
        <form
          onSubmit={handleAddNote}
          className="p-4 bg-surface-muted/40 border-t border-outline flex flex-col sm:flex-row gap-2"
        >
          <input
            type="text"
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
            placeholder="Write a note..."
            className="flex-1 rounded-xs border border-outline bg-surface px-3 py-2 font-body text-body-sm"
          />
          <button
            type="submit"
            disabled={!noteText.trim()}
            className="btn-tactile px-4 py-2 rounded-xs bg-primary text-on-primary ink-shadow-sm font-label text-label-md disabled:opacity-50"
          >
            + Add Note
          </button>
        </form>
      </section>

      <ConfirmDialog
        open={confirmOpen}
        title={isReadingList ? 'Delete reading list?' : 'Delete collection?'}
        message={`"${collection.title}" will be removed. Your saved resources in the Library stay safe.`}
        confirmLabel="Delete"
        busy={deleteCol.isPending}
        onConfirm={async () => {
          await deleteCol.mutateAsync(collection.id);
          showToast(isReadingList ? 'Reading list deleted.' : 'Collection deleted.', 'info');
          navigate(backPath);
        }}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}
