import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, CheckCircle2, Loader2, Sparkles, Star, X } from 'lucide-react';
import {
  RESOURCE_STATUSES,
  RESOURCE_TYPES,
  getResourceStatusMeta,
} from '@/lib/constants';
import { findResourceByIdentity, findResourceByNormalizedUrl } from '@/lib/api';
import { fetchGitHubRepo } from '@/lib/github';
import { normalizeExternalId } from '@/lib/text';
import {
  detectResourceType,
  extractDomain,
  isSafeHttpUrl,
  parseGitHubRepoUrl,
  suggestTitleFromUrl,
} from '@/lib/url';
import { useCollections } from '@/hooks/useDevAtlasData';
import { useCaptureResource } from '@/hooks/useCaptureResource';
import { InlinePlaygroundLoader } from '@/components/common/BrandedLoader';
import { SpecimenCardHeader, getCardSurfaceTreatment } from '@/components/resources/SpecimenChrome';
import { useToast } from '@/context/ToastContext';
import type { GitHubMetadata, ResourceStatus, ResourceType } from '@/types/database';

export interface AddResourceModalOptions {
  url?: string;
  defaultType?: ResourceType;
  defaultStatus?: ResourceStatus;
  title?: string;
}

export function DropLinkModal({
  open,
  options,
  onClose,
}: {
  open: boolean;
  options?: AddResourceModalOptions;
  onClose: () => void;
}) {
  const { showToast } = useToast();
  const { data: allCollections = [] } = useCollections();
  const { capture, isPending } = useCaptureResource();

  const initialUrl = options?.url ?? '';
  const defaultStatus: ResourceStatus = options?.defaultStatus ?? 'inbox';
  const defaultType: ResourceType = options?.defaultType ?? 'repo';
  const modalHeading = options?.title ?? 'Add Resource';

  const collections = allCollections.filter((c) => c.kind === 'collection');

  const [url, setUrl] = useState(initialUrl);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [resourceType, setResourceType] = useState<ResourceType>(defaultType);
  const [typeOverridden, setTypeOverridden] = useState(Boolean(options?.defaultType));
  const [status, setStatus] = useState<ResourceStatus>(defaultStatus);
  const [selectedCollections, setSelectedCollections] = useState<string[]>([]);
  const [tagsRaw, setTagsRaw] = useState('');
  const [nextStep, setNextStep] = useState('');
  const [initialNote, setInitialNote] = useState('');
  const [metadata, setMetadata] = useState<GitHubMetadata>({});
  const [fetchingMeta, setFetchingMeta] = useState(false);
  const [metaNotice, setMetaNotice] = useState<string | null>(null);
  const [duplicate, setDuplicate] = useState<{ id: string; title: string } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setUrl(initialUrl);
      setTitle(initialUrl ? suggestTitleFromUrl(initialUrl) : '');
      setDescription('');
      setResourceType(options?.defaultType ?? (initialUrl ? detectResourceType(initialUrl) : 'repo'));
      setTypeOverridden(Boolean(options?.defaultType));
      setStatus(options?.defaultStatus ?? 'inbox');
      setSelectedCollections([]);
      setTagsRaw('');
      setNextStep('');
      setInitialNote('');
      setMetadata({});
      setFetchingMeta(false);
      setMetaNotice(null);
      setDuplicate(null);
      setFormError(null);
    }
  }, [open, initialUrl, options?.defaultType, options?.defaultStatus]);

  // Live duplicate check, auto-type detection & GitHub metadata preview
  useEffect(() => {
    if (!open || !isSafeHttpUrl(url.trim())) {
      setDuplicate(null);
      setFetchingMeta(false);
      return;
    }

    const cleanUrl = url.trim();
    if (!typeOverridden) {
      setResourceType(detectResourceType(cleanUrl));
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const existing = await findResourceByNormalizedUrl(cleanUrl);
        if (cancelled) return;
        setDuplicate(existing ? { id: existing.id, title: existing.title } : null);

        if (parseGitHubRepoUrl(cleanUrl)) {
          setFetchingMeta(true);
          setMetaNotice(null);
          const result = await fetchGitHubRepo(cleanUrl);
          if (cancelled) return;
          if (result) {
            setTitle((prev) => (prev.trim() ? prev : result.title));
            if (result.description) {
              setDescription((prev) => (prev.trim() ? prev : result.description ?? ''));
            }
            setMetadata(result.metadata);
            const ghId = normalizeExternalId('github', result.metadata.repo_id);
            if (!existing && ghId) {
              const dupById = await findResourceByIdentity('github', ghId);
              if (!cancelled && dupById) {
                setDuplicate({ id: dupById.id, title: dupById.title });
              }
            }
            if (result.metadata.topics && result.metadata.topics.length > 0) {
              setTagsRaw((prev) =>
                prev.trim() ? prev : result.metadata.topics!.slice(0, 4).join(', '),
              );
            }
            if (result.warning) {
              setMetaNotice(result.warning);
            }
          }
        } else {
          setMetadata({});
          setMetaNotice(null);
          setTitle((prev) => (prev.trim() ? prev : suggestTitleFromUrl(cleanUrl)));
        }
      } finally {
        if (!cancelled) setFetchingMeta(false);
      }
    }, 400);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      setFetchingMeta(false);
    };
  }, [url, open, typeOverridden]);

  const toggleCollection = (id: string) => {
    setSelectedCollections((prev) =>
      prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id],
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const tags = tagsRaw
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    const outcome = await capture({
      url,
      title: title || undefined,
      description: description || null,
      resource_type: resourceType,
      status,
      collection_ids: selectedCollections,
      tags,
      next_experiment: nextStep || null,
      initial_note: initialNote || null,
      external_id: metadata.repo_id ? String(metadata.repo_id) : undefined,
      source_metadata: metadata,
    });

    if (!outcome.ok) {
      setFormError(outcome.error ?? 'Could not save resource.');
      if (outcome.duplicate) setDuplicate(outcome.duplicate);
      showToast(outcome.error ?? 'Could not save resource.', outcome.duplicate ? 'info' : 'error');
      return;
    }

    if (outcome.warning) {
      showToast(outcome.warning, 'info');
    } else {
      showToast(`Saved "${outcome.resource?.title ?? 'resource'}" to Library.`);
    }
    onClose();
  };

  const previewDomain = isSafeHttpUrl(url.trim()) ? extractDomain(url.trim()) : 'web';
  const statusMeta = getResourceStatusMeta(status);
  const firstSelectedCollection = collections.find((c) => selectedCollections.includes(c.id));
  const previewFx = getCardSurfaceTreatment(resourceType, { domain: previewDomain });

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end lg:items-center justify-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-resource-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/55 backdrop-blur-[2px]"
          />

          <motion.div
            initial={{ opacity: 0, y: 40, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 32, scale: 0.98 }}
            transition={{ duration: 0.22, ease: [0.2, 0, 0, 1] }}
            className="relative w-full max-w-4xl max-h-[92dvh] overflow-y-auto bg-background border border-outline rounded-t-xl sm:rounded-md ink-shadow"
          >
            {/* Header */}
            <div className="sticky top-0 z-10 bg-surface/95 backdrop-blur-md border-b border-outline px-5 py-3.5 flex items-center justify-between">
              <div className="flex flex-col">
                <span className="font-mono text-mono-xs uppercase text-on-tomato-container">
                  DEVATLAS // QUICK CAPTURE
                </span>
                <h2
                  id="add-resource-title"
                  className="font-display text-headline-serif text-on-surface leading-tight"
                >
                  {modalHeading}
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close dialog"
                className="btn-tactile w-9 h-9 rounded-full bg-surface-muted border border-outline flex items-center justify-center text-on-surface hover:bg-mustard-container"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Short Capture Form */}
              <form
                onSubmit={handleSubmit}
                className="lg:col-span-7 bg-surface border border-outline rounded-md p-5 ink-shadow-sm flex flex-col gap-4"
              >
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="add-url" className="font-headline text-headline-sm text-on-surface">
                      URL
                    </label>
                    {fetchingMeta && <InlinePlaygroundLoader label="Fetching GitHub info..." />}
                    {!fetchingMeta && metadata.fetched_at && !metadata.is_private_or_unavailable && (
                      <span className="inline-flex items-center gap-1 font-mono text-mono-xs text-primary">
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        Metadata loaded
                      </span>
                    )}
                  </div>
                  <input
                    id="add-url"
                    type="url"
                    required
                    autoFocus
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder="https://github.com/owner/repo or any URL..."
                    className="w-full rounded-xs border border-outline bg-background/70 px-3 py-2.5 font-mono text-mono-sm text-on-surface focus:border-primary focus:ring-primary"
                  />
                  {duplicate && (
                    <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xs bg-tomato-container border border-outline-strong font-mono text-mono-xs text-on-tomato-container">
                      <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span className="truncate">Already saved: {duplicate.title}</span>
                      </span>
                      <Link
                        to={`/library/${duplicate.id}`}
                        state={{ from: '/library', fromLabel: 'Library' }}
                        onClick={onClose}
                        className="underline font-semibold shrink-0"
                      >
                        Open
                      </Link>
                    </div>
                  )}
                  {metaNotice && (
                    <p className="font-mono text-mono-xs text-on-mustard-container bg-mustard-container border border-outline-strong px-2.5 py-1.5 rounded-xs">
                      {metaNotice}
                    </p>
                  )}
                </div>

                {/* Optional Collection Picker (only shown if collections exist) */}
                {collections.length > 0 && (
                  <div className="flex flex-col gap-1.5">
                    <span className="font-label text-label-md text-on-surface">
                      Collection <span className="text-on-surface-muted font-normal">(optional)</span>
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {collections.map((col) => {
                        const active = selectedCollections.includes(col.id);
                        return (
                          <button
                            key={col.id}
                            type="button"
                            onClick={() => toggleCollection(col.id)}
                            className={`px-2.5 py-1 rounded-xs border border-outline-strong font-mono text-mono-xs transition-colors ${
                              active
                                ? 'bg-primary text-on-primary'
                                : 'bg-surface-muted text-on-surface hover:bg-mustard-container'
                            }`}
                          >
                            {col.title}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Collapsible Optional Fields */}
                <details className="border-t border-outline pt-3">
                  <summary className="cursor-pointer font-mono text-mono-xs text-on-surface-muted hover:text-on-surface select-none">
                    + More details (title, type, status, description, tags, notes)
                  </summary>
                  <div className="mt-3 flex flex-col gap-3">
                    <div className="flex flex-col gap-1">
                      <label htmlFor="add-title" className="font-label text-label-md text-on-surface">
                        Title
                      </label>
                      <input
                        id="add-title"
                        type="text"
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        placeholder="Auto-filled from URL or GitHub"
                        className="w-full rounded-xs border border-outline-strong bg-background px-3 py-2 font-body text-body-sm focus:border-primary focus:ring-primary"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="flex flex-col gap-1">
                        <label htmlFor="add-type" className="font-label text-label-md text-on-surface">
                          Type
                        </label>
                        <select
                          id="add-type"
                          value={resourceType}
                          onChange={(e) => {
                            setTypeOverridden(true);
                            setResourceType(e.target.value as ResourceType);
                          }}
                          className="rounded-xs border border-outline-strong bg-background px-3 py-2 font-body text-body-sm focus:border-primary focus:ring-primary"
                        >
                          {RESOURCE_TYPES.map((t) => (
                            <option key={t.value} value={t.value}>
                              {t.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="flex flex-col gap-1">
                        <label htmlFor="add-status" className="font-label text-label-md text-on-surface">
                          Status
                        </label>
                        <select
                          id="add-status"
                          value={status}
                          onChange={(e) => setStatus(e.target.value as ResourceStatus)}
                          className="rounded-xs border border-outline-strong bg-background px-3 py-2 font-body text-body-sm focus:border-primary focus:ring-primary"
                        >
                          {RESOURCE_STATUSES.map((s) => (
                            <option key={s.value} value={s.value}>
                              {s.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div className="flex flex-col gap-1">
                      <label htmlFor="add-desc" className="font-label text-label-md text-on-surface">
                        Description
                      </label>
                      <textarea
                        id="add-desc"
                        rows={2}
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        placeholder="Short summary..."
                        className="rounded-xs border border-outline-strong bg-background px-3 py-1.5 font-body text-body-sm focus:border-primary focus:ring-primary"
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <label htmlFor="add-tags" className="font-label text-label-md text-on-surface">
                        Tags (comma-separated)
                      </label>
                      <input
                        id="add-tags"
                        type="text"
                        value={tagsRaw}
                        onChange={(e) => setTagsRaw(e.target.value)}
                        placeholder="mcp, typescript, local-first"
                        className="rounded-xs border border-outline-strong bg-background px-3 py-1.5 font-mono text-mono-sm focus:border-primary focus:ring-primary"
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <label htmlFor="add-note" className="font-label text-label-md text-on-surface">
                        Notes
                      </label>
                      <textarea
                        id="add-note"
                        rows={2}
                        value={initialNote}
                        onChange={(e) => setInitialNote(e.target.value)}
                        placeholder="Why did you save this?"
                        className="rounded-xs border border-outline-strong bg-background px-3 py-1.5 font-body text-body-sm focus:border-primary focus:ring-primary"
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <label htmlFor="add-next" className="font-label text-label-md text-on-surface">
                        Next Step
                      </label>
                      <input
                        id="add-next"
                        type="text"
                        value={nextStep}
                        onChange={(e) => setNextStep(e.target.value)}
                        placeholder="e.g., Test CLI in a sandbox repo"
                        className="rounded-xs border border-outline-strong bg-background px-3 py-1.5 font-body text-body-sm focus:border-primary focus:ring-primary"
                      />
                    </div>
                  </div>
                </details>

                {formError && (
                  <p className="font-mono text-mono-xs text-on-tomato-container bg-tomato-container border border-outline-strong px-3 py-2 rounded-xs">
                    {formError}
                  </p>
                )}

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-outline">
                  <span className="font-mono text-mono-xs text-on-surface-muted">
                    Saves as <strong>{statusMeta.label}</strong>
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={onClose}
                      className="px-4 py-2 rounded-xs bg-surface-muted border border-outline-strong font-label text-label-md text-on-surface"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={isPending || Boolean(duplicate)}
                      className="btn-tactile inline-flex items-center gap-1.5 px-5 py-2 rounded-xs bg-primary text-on-primary ink-shadow-sm font-label text-label-lg disabled:opacity-50"
                    >
                      {isPending ? (
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Sparkles className="w-4 h-4" aria-hidden="true" />
                      )}
                      <span>{isPending ? 'Saving...' : 'Save'}</span>
                    </button>
                  </div>
                </div>
              </form>

              {/* Live Preview Card */}
              <aside aria-label="Resource preview" className="lg:col-span-5 hidden sm:block">
                <div className="bg-surface-muted/60 border border-outline rounded-md p-5 ink-shadow-sm flex flex-col gap-4">
                  <div className="flex items-center justify-between border-b border-outline pb-2">
                    <span className="font-mono text-mono-xs uppercase text-on-surface-muted">
                      LIVE PREVIEW
                    </span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full border font-mono text-mono-xs ${statusMeta.chipClass}`}
                    >
                      {statusMeta.label}
                    </span>
                  </div>
                  <div className={`group relative bg-surface ${previewFx.surfaceTintClass} border border-outline rounded-md overflow-hidden ink-shadow-sm flex flex-col`}>
                    {previewFx.leftSpine}
                    {previewFx.topBanner}
                    <div className="relative p-5 flex flex-col gap-2.5 overflow-hidden">
                      {previewFx.watermark && (
                        <div className="absolute -right-3 -bottom-3 pointer-events-none">
                          {previewFx.watermark}
                        </div>
                      )}
                      <SpecimenCardHeader resourceType={resourceType} domain={previewDomain} />
                      <h3 className="font-display text-headline-serif text-on-surface leading-tight break-words mt-0.5">
                        {title.trim() || (isSafeHttpUrl(url.trim()) ? suggestTitleFromUrl(url.trim()) : 'Untitled resource')}
                      </h3>
                      <p className="font-body text-body-sm text-on-surface-muted">
                        {description.trim() || initialNote.trim() || 'Metadata will auto-fill when available.'}
                      </p>
                      <div className="pt-2.5 border-t border-outline/70 flex items-center justify-between font-mono text-mono-xs text-on-surface-muted">
                        <span>{firstSelectedCollection?.title || statusMeta.label}</span>
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          {typeof metadata.stars === 'number' ? (
                            <>
                              <Star className="w-3.5 h-3.5 text-mustard fill-mustard" aria-hidden="true" />
                              {metadata.stars.toLocaleString()}
                            </>
                          ) : (
                            'Stars: —'
                          )}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </aside>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
