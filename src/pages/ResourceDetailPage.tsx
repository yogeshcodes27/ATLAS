import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  Bookmark,
  Check,
  Copy,
  ExternalLink,
  FileText,
  Layers,
  Loader2,
  Pin,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  useCategories,
  useCollections,
  useCreateNote,
  useDeleteNote,
  useDeleteResource,
  useNotes,
  useResource,
  useResourceCategories,
  useResourceClassification,
  useResourceReadme,
  useResourceSourceContents,
  useSaveResourceCategories,
  useSaveResourceClassification,
  useSaveResourceReadme,
  useToggleCollectionResource,
  useUpdateResource,
} from '@/hooks/useDevAtlasData';
import { markResourceOpened } from '@/lib/api';
import { classifyResource } from '@/lib/classifier';
import { fetchGitHubReadme, fetchGitHubRepo } from '@/lib/github';
import { readNavOrigin } from '@/lib/navigation';
import { parseGitHubRepoUrl } from '@/lib/url';
import {
  CONTENT_KIND_LABELS,
  RESOURCE_STATUSES,
  RESOURCE_TYPES,
  formatRelativeDate,
  getResourceStatusMeta,
  getResourceTypeMeta,
  getSourcePlatformLabel,
} from '@/lib/constants';
import { useToast } from '@/context/ToastContext';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { BrandedLoader } from '@/components/common/BrandedLoader';
import { ReadmeViewer } from '@/components/resources/ReadmeViewer';
import type { ResourceReadme, ResourceStatus, ResourceType } from '@/types/database';

export function ResourceDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const backOrigin = readNavOrigin(location.state, { from: '/library', fromLabel: 'Library' });

  const { data: resource, isLoading } = useResource(id);
  const { data: allCollections = [] } = useCollections();
  const { data: allCategories = [] } = useCategories();
  const { data: notes = [] } = useNotes({ resource_id: id });
  const { data: readmeQuery, isLoading: loadingReadme } = useResourceReadme(id);
  const { data: sourceContentsQuery } = useResourceSourceContents(id);
  const { data: catLinksQuery } = useResourceCategories(id);
  const { data: classQuery } = useResourceClassification(id);

  const updateMutation = useUpdateResource();
  const deleteMutation = useDeleteResource();
  const toggleCollection = useToggleCollectionResource();
  const createNote = useCreateNote();
  const deleteNote = useDeleteNote(`res:${id}`);
  const saveReadme = useSaveResourceReadme();
  const saveCategories = useSaveResourceCategories();
  const saveClassification = useSaveResourceClassification();

  const collections = allCollections.filter((c) => c.kind === 'collection');
  const ghParsed = resource ? parseGitHubRepoUrl(resource.url) : null;
  const isGitHub = Boolean(ghParsed);

  const [activeTab, setActiveTab] = useState<'overview' | 'readme'>('overview');
  const [editing, setEditing] = useState(searchParams.get('edit') === '1');
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editType, setEditType] = useState<ResourceType>('tool');
  const [editNext, setEditNext] = useState('');
  const [tagsDraft, setTagsDraft] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [noteLabel, setNoteLabel] = useState('');
  const [copied, setCopied] = useState(false);
  const [refreshingGh, setRefreshingGh] = useState(false);
  const [refreshingReadme, setRefreshingReadme] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [liveReadmeFallback, setLiveReadmeFallback] = useState<ResourceReadme | null>(null);
  const [liveClassFallback, setLiveClassFallback] = useState<{
    primary_category_slug: string;
    secondary_category_slugs: string[];
    suggested_tags: string[];
    confidence: number;
    explanation: string;
  } | null>(null);

  useEffect(() => {
    if (id) {
      markResourceOpened(id).catch(() => {});
    }
  }, [id]);

  useEffect(() => {
    if (resource) {
      setEditTitle(resource.title);
      setEditDesc(resource.description ?? '');
      setEditType(resource.resource_type);
      setEditNext(resource.next_experiment ?? '');
      setTagsDraft((resource.tags ?? []).map((t) => t.name).join(', '));
    }
  }, [resource]);

  const effectiveReadme = readmeQuery?.readme ?? liveReadmeFallback;
  const effectiveClassification = classQuery?.classification ?? liveClassFallback;
  const assignedCatIds = useMemo(() => {
    const links = catLinksQuery?.links ?? [];
    if (links.length > 0) return links.map((l) => l.category_id);
    return resource?.category_id ? [resource.category_id] : [];
  }, [catLinksQuery?.links, resource?.category_id]);

  const primaryCatId = useMemo(() => {
    const links = catLinksQuery?.links ?? [];
    const primary = links.find((l) => l.is_primary);
    return primary?.category_id ?? resource?.category_id ?? null;
  }, [catLinksQuery?.links, resource?.category_id]);

  // Auto-fetch README once when opening README tab if not yet cached
  useEffect(() => {
    if (activeTab !== 'readme' || !resource || !ghParsed || loadingReadme) return;
    if (effectiveReadme || refreshingReadme) return;
    void handleRefreshReadme(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, resource?.id, loadingReadme]);

  if (isLoading) return <BrandedLoader label="Loading resource details..." />;

  if (!resource) {
    return (
      <div className="bg-surface border border-outline rounded-md p-8 text-center ink-shadow-sm flex flex-col items-center gap-3">
        <h1 className="font-headline text-headline-lg">Resource not found</h1>
        <p className="font-body text-body-sm text-on-surface-muted">
          It may have been removed or belongs to a different account.
        </p>
        <Link
          to={backOrigin.from}
          className="btn-tactile px-4 py-2 rounded-full bg-primary text-on-primary border border-primary/20 ink-shadow-sm font-label text-label-md"
        >
          Back to {backOrigin.fromLabel}
        </Link>
      </div>
    );
  }

  const statusMeta = getResourceStatusMeta(resource.status);
  const typeMeta = getResourceTypeMeta(resource.resource_type);
  const meta = resource.source_metadata ?? {};

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(resource.url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      showToast('Clipboard permission denied.', 'error');
    }
  };

  const handleRefreshGitHub = async () => {
    setRefreshingGh(true);
    try {
      const gh = await fetchGitHubRepo(resource.url);
      if (!gh) {
        showToast('Could not fetch repository details.', 'error');
        return;
      }
      await updateMutation.mutateAsync({
        id: resource.id,
        description: resource.description || gh.description,
        source_metadata: gh.metadata,
      });
      showToast(gh.warning ?? 'GitHub metadata refreshed.', gh.warning ? 'info' : 'success');
    } finally {
      setRefreshingGh(false);
    }
  };

  async function handleRefreshReadme(silentIfUnchanged = false) {
    if (!resource || !ghParsed) return;
    setRefreshingReadme(true);
    try {
      const res = await fetchGitHubReadme(ghParsed.owner, ghParsed.repo, {
        knownSha: effectiveReadme?.sha ?? null,
        defaultBranch: resource.source_metadata?.default_branch ?? null,
      });

      if (res.unchanged) {
        if (!silentIfUnchanged) showToast('README is already up to date.', 'info');
        return;
      }

      if (readmeQuery?.migrationMissing) {
        setLiveReadmeFallback({
          resource_id: resource.id,
          user_id: resource.user_id,
          content: res.content,
          source_url: res.source_url,
          html_url: res.html_url,
          sha: res.sha,
          default_branch: res.default_branch,
          byte_size: res.byte_size,
          is_truncated: res.is_truncated,
          status: res.status,
          error_message: res.error_message,
          fetched_at: res.fetched_at,
          updated_at: res.fetched_at,
        });
      } else {
        await saveReadme.mutateAsync({
          resource_id: resource.id,
          content: res.content,
          source_url: res.source_url,
          html_url: res.html_url,
          sha: res.sha,
          default_branch: res.default_branch,
          byte_size: res.byte_size,
          is_truncated: res.is_truncated,
          status: res.status,
          error_message: res.error_message,
          fetched_at: res.fetched_at,
        });
      }

      if (!silentIfUnchanged) {
        showToast(
          res.status === 'available'
            ? 'README updated.'
            : res.error_message ?? 'README unavailable.',
          res.status === 'available' ? 'success' : 'info',
        );
      }
    } finally {
      setRefreshingReadme(false);
    }
  }

  const handleAnalyze = async (forceApply = false) => {
    setAnalyzing(true);
    try {
      let readmeText = effectiveReadme?.content ?? null;
      if (!readmeText && ghParsed) {
        const rm = await fetchGitHubReadme(ghParsed.owner, ghParsed.repo, {
          defaultBranch: meta.default_branch ?? null,
        });
        readmeText = rm.content;
        if (!readmeQuery?.migrationMissing && !rm.unchanged) {
          await saveReadme.mutateAsync({
            resource_id: resource.id,
            content: rm.content,
            source_url: rm.source_url,
            html_url: rm.html_url,
            sha: rm.sha,
            default_branch: rm.default_branch,
            byte_size: rm.byte_size,
            is_truncated: rm.is_truncated,
            status: rm.status,
            error_message: rm.error_message,
            fetched_at: rm.fetched_at,
          });
        } else if (readmeQuery?.migrationMissing) {
          setLiveReadmeFallback({
            resource_id: resource.id,
            user_id: resource.user_id,
            content: rm.content,
            source_url: rm.source_url,
            html_url: rm.html_url,
            sha: rm.sha,
            default_branch: rm.default_branch,
            byte_size: rm.byte_size,
            is_truncated: rm.is_truncated,
            status: rm.status,
            error_message: rm.error_message,
            fetched_at: rm.fetched_at,
            updated_at: rm.fetched_at,
          });
        }
      }

      const cls = classifyResource({
        title: resource.title,
        description: resource.description,
        metadata: meta,
        readme: readmeText,
      });

      if (classQuery?.migrationMissing) {
        setLiveClassFallback(cls);
        showToast('Classification analyzed (run migration to persist suggestions).', 'info');
        return;
      }

      await saveClassification.mutateAsync({
        resource_id: resource.id,
        ...cls,
        is_user_override: forceApply ? false : undefined,
      });

      const primaryCat = allCategories.find((c) => c.slug === cls.primary_category_slug);
      const secondaryIds = cls.secondary_category_slugs
        .map((slug) => allCategories.find((c) => c.slug === slug)?.id)
        .filter((cid): cid is string => Boolean(cid));

      const applied = await saveCategories.mutateAsync({
        resourceId: resource.id,
        primaryCategoryId: primaryCat?.id ?? null,
        secondaryCategoryIds: secondaryIds,
        source: forceApply ? 'user' : 'auto',
      });

      showToast(
        applied
          ? 'Categories analyzed & updated.'
          : 'Updated suggestions (kept your manual categories intact).',
        applied ? 'success' : 'info',
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const handleToggleCategory = async (categoryId: string) => {
    const exists = assignedCatIds.includes(categoryId);
    let nextPrimary = primaryCatId;
    let nextSecondaries = assignedCatIds.filter((cid) => cid !== primaryCatId);

    if (exists) {
      if (categoryId === primaryCatId) {
        nextPrimary = nextSecondaries[0] ?? null;
        nextSecondaries = nextSecondaries.slice(1);
      } else {
        nextSecondaries = nextSecondaries.filter((cid) => cid !== categoryId);
      }
    } else if (!nextPrimary) {
      nextPrimary = categoryId;
    } else {
      nextSecondaries = [...nextSecondaries, categoryId];
    }

    if (catLinksQuery?.migrationMissing) {
      await updateMutation.mutateAsync({ id: resource.id, category_id: nextPrimary });
      showToast('Updated primary category.');
      return;
    }

    await saveCategories.mutateAsync({
      resourceId: resource.id,
      primaryCategoryId: nextPrimary,
      secondaryCategoryIds: nextSecondaries,
      source: 'user',
    });
    showToast('Categories saved (manual override enabled).');
  };

  const handleAddSuggestedTag = async (tag: string) => {
    const current = (resource.tags ?? []).map((t) => t.name.toLowerCase());
    const clean = tag.toLowerCase();
    if (current.includes(clean)) return;
    await updateMutation.mutateAsync({
      id: resource.id,
      tags: [...current, clean],
    });
    showToast(`Added tag #${clean}`);
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await updateMutation.mutateAsync({
        id: resource.id,
        title: editTitle.trim(),
        description: editDesc.trim() || null,
        resource_type: editType,
        next_experiment: editNext.trim() || null,
        tags: tagsDraft
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
      });
      setEditing(false);
      showToast('Resource updated.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Update failed.', 'error');
    }
  };

  const handleStatusChange = async (next: ResourceStatus) => {
    const prev = resource.status;
    if (prev === next) return;
    await updateMutation.mutateAsync({
      id: resource.id,
      status: next,
      activityAction: 'status_changed',
    });
    showToast(`Status set to ${getResourceStatusMeta(next).label}`, 'success', {
      label: 'Undo',
      onClick: () => updateMutation.mutate({ id: resource.id, status: prev }),
    });
  };

  const handleTogglePin = async () => {
    const prev = resource.is_pinned;
    await updateMutation.mutateAsync({
      id: resource.id,
      is_pinned: !prev,
      activityAction: prev ? 'unpinned' : 'pinned',
    });
    showToast(!prev ? 'Pinned' : 'Unpinned', 'success', {
      label: 'Undo',
      onClick: () => updateMutation.mutate({ id: resource.id, is_pinned: prev }),
    });
  };

  const handleToggleBookmark = async () => {
    const prev = resource.is_bookmarked;
    await updateMutation.mutateAsync({ id: resource.id, is_bookmarked: !prev });
    showToast(!prev ? 'Bookmarked' : 'Bookmark removed', 'info', {
      label: 'Undo',
      onClick: () => updateMutation.mutate({ id: resource.id, is_bookmarked: prev }),
    });
  };

  const handleAddNote = async (e: FormEvent) => {
    e.preventDefault();
    if (!noteContent.trim()) return;
    try {
      await createNote.mutateAsync({
        resource_id: resource.id,
        content: noteContent.trim(),
        label: noteLabel.trim() || null,
        entityTitle: resource.title,
      });
      setNoteContent('');
      setNoteLabel('');
      showToast('Note added.');
    } catch {
      showToast('Could not save note.', 'error');
    }
  };

  const handleDelete = async () => {
    try {
      await deleteMutation.mutateAsync({ id: resource.id, title: resource.title });
      showToast(`Deleted "${resource.title}"`, 'info');
      navigate(backOrigin.from);
    } catch {
      showToast('Could not delete resource.', 'error');
    }
  };

  const existingTagSet = new Set((resource.tags ?? []).map((t) => t.name.toLowerCase()));
  const heuristicPct =
    effectiveClassification?.confidence !== null && effectiveClassification?.confidence !== undefined
      ? Math.round(Number(effectiveClassification.confidence) * 100)
      : null;

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <section className="bg-surface border border-outline rounded-md p-5 sm:p-6 ink-shadow flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            to={backOrigin.from}
            className="inline-flex items-center gap-1 font-mono text-mono-xs text-on-surface-muted hover:text-on-surface"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Back to {backOrigin.fromLabel}</span>
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              onClick={handleTogglePin}
              className={`btn-tactile inline-flex items-center gap-1 px-3 py-1 rounded-full border font-mono text-mono-xs ${
                resource.is_pinned
                  ? 'bg-tomato text-on-tomato border-transparent shadow-sm'
                  : 'bg-surface-muted border-outline text-on-surface hover:bg-mustard-container'
              }`}
            >
              <motion.span
                key={resource.is_pinned ? 'p1' : 'p0'}
                initial={resource.is_pinned ? { rotate: -30, scale: 1.3 } : { scale: 1 }}
                animate={{ rotate: 0, scale: 1 }}
                transition={{ type: 'spring', stiffness: 450, damping: 18 }}
                className="inline-flex"
              >
                <Pin className={`w-3.5 h-3.5 ${resource.is_pinned ? 'fill-current' : ''}`} aria-hidden="true" />
              </motion.span>
              <span>{resource.is_pinned ? 'Pinned' : 'Pin'}</span>
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              onClick={handleToggleBookmark}
              className={`btn-tactile inline-flex items-center gap-1 px-3 py-1 rounded-full border font-mono text-mono-xs ${
                resource.is_bookmarked
                  ? 'bg-primary text-on-primary border-transparent shadow-sm'
                  : 'bg-surface-muted border-outline text-on-surface hover:bg-primary-container'
              }`}
            >
              <motion.span
                key={resource.is_bookmarked ? 'b1' : 'b0'}
                initial={resource.is_bookmarked ? { scaleY: 1.35, scaleX: 0.85 } : { scale: 1 }}
                animate={{ scaleY: 1, scaleX: 1 }}
                transition={{ type: 'spring', stiffness: 450, damping: 18 }}
                className="inline-flex"
              >
                <Bookmark className={`w-3.5 h-3.5 ${resource.is_bookmarked ? 'fill-current' : ''}`} aria-hidden="true" />
              </motion.span>
              <span>{resource.is_bookmarked ? 'Bookmarked' : 'Bookmark'}</span>
            </motion.button>

            <span className={`px-2.5 py-1 rounded-full border font-mono text-mono-xs ${statusMeta.chipClass}`}>
              {statusMeta.label}
            </span>
          </div>
        </div>

        {editing ? (
          <form onSubmit={handleSaveEdit} className="flex flex-col gap-3 pt-2 border-t border-outline">
            <input
              type="text"
              required
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              className="w-full rounded-xs border border-outline-strong bg-background px-3 py-2 font-headline text-headline-md"
            />
            <textarea
              rows={2}
              value={editDesc}
              onChange={(e) => setEditDesc(e.target.value)}
              placeholder="Description..."
              className="w-full rounded-xs border border-outline-strong bg-background px-3 py-2 font-body text-body-sm"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <select
                value={editType}
                onChange={(e) => setEditType(e.target.value as ResourceType)}
                className="rounded-xs border border-outline-strong bg-background px-3 py-2 font-body text-body-sm"
              >
                {RESOURCE_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={tagsDraft}
                onChange={(e) => setTagsDraft(e.target.value)}
                placeholder="Tags (comma-separated)"
                className="rounded-xs border border-outline-strong bg-background px-3 py-2 font-mono text-mono-sm"
              />
            </div>
            <input
              type="text"
              value={editNext}
              onChange={(e) => setEditNext(e.target.value)}
              placeholder="Next step (optional)..."
              className="w-full rounded-xs border border-outline-strong bg-background px-3 py-2 font-body text-body-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="px-3 py-1.5 rounded-xs bg-surface-muted border border-outline-strong font-label text-label-md"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-xs bg-primary text-on-primary border border-outline-strong font-label text-label-md"
              >
                Save Changes
              </button>
            </div>
          </form>
        ) : (
          <>
            <h1 className="font-display text-headline-serif sm:text-display-editorial text-on-background break-words">
              {resource.title}
            </h1>
            {resource.description && (
              <p className="font-body text-body-md text-on-surface-muted max-w-3xl">
                {resource.description}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <a
                href={resource.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-mono text-mono-sm text-secondary hover:underline break-all"
              >
                <span>{resource.url}</span>
                <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              </a>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs bg-surface-muted border border-outline-strong font-mono text-mono-xs hover:bg-mustard-container"
              >
                {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>{copied ? 'Copied!' : 'Copy'}</span>
              </button>
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="px-2 py-0.5 rounded-xs bg-surface-muted border border-outline-strong font-mono text-mono-xs hover:bg-primary-container"
              >
                Edit
              </button>
              <button
                type="button"
                onClick={() => setConfirmOpen(true)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs bg-tomato-container text-on-tomato-container border border-outline-strong font-mono text-mono-xs hover:bg-tomato hover:text-on-tomato"
              >
                <Trash2 className="w-3 h-3" aria-hidden="true" />
                <span>Delete</span>
              </button>
            </div>
          </>
        )}

        {/* Section Tabs (for GitHub repos with README) */}
        {isGitHub && (
          <div className="flex gap-1.5 pt-3 border-t border-outline" role="tablist" aria-label="Resource view">
            <button
              role="tab"
              aria-selected={activeTab === 'overview'}
              type="button"
              onClick={() => setActiveTab('overview')}
              className="relative px-3.5 py-1.5 rounded-xs border border-outline-strong font-mono text-mono-xs overflow-hidden"
            >
              {activeTab === 'overview' && (
                <motion.span
                  layoutId="detail-view-pill"
                  transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                  className="absolute inset-0 bg-primary"
                />
              )}
              <span className={`relative z-10 ${activeTab === 'overview' ? 'text-on-primary' : 'text-on-surface'}`}>
                Overview &amp; Notes
              </span>
            </button>
            <button
              role="tab"
              aria-selected={activeTab === 'readme'}
              type="button"
              onClick={() => setActiveTab('readme')}
              className="relative inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xs border border-outline-strong font-mono text-mono-xs overflow-hidden"
            >
              {activeTab === 'readme' && (
                <motion.span
                  layoutId="detail-view-pill"
                  transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                  className="absolute inset-0 bg-primary"
                />
              )}
              <FileText className={`relative z-10 w-3.5 h-3.5 ${activeTab === 'readme' ? 'text-on-primary' : 'text-on-surface'}`} aria-hidden="true" />
              <span className={`relative z-10 ${activeTab === 'readme' ? 'text-on-primary' : 'text-on-surface'}`}>
                README
              </span>
            </button>
          </div>
        )}
      </section>

      {/* Main Content */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 flex flex-col gap-6 min-w-0">
          {activeTab === 'readme' && ghParsed ? (
            <ReadmeViewer
              readme={effectiveReadme}
              owner={ghParsed.owner}
              repo={ghParsed.repo}
              defaultBranch={effectiveReadme?.default_branch ?? meta.default_branch ?? 'HEAD'}
              loading={loadingReadme && !effectiveReadme}
              refreshing={refreshingReadme}
              migrationMissing={readmeQuery?.migrationMissing}
              onRefresh={() => void handleRefreshReadme(false)}
            />
          ) : (
            <>
              {resource.next_experiment && (
                <section className="bg-mustard-container border border-mustard/40 rounded-md p-4 ink-shadow-sm flex items-center gap-3">
                  <input
                    type="checkbox"
                    checked={resource.next_experiment_done}
                    onChange={() =>
                      updateMutation.mutate({
                        id: resource.id,
                        next_experiment_done: !resource.next_experiment_done,
                      })
                    }
                    aria-label="Mark next step complete"
                    className="rounded-xs border border-outline-strong text-primary focus:ring-primary shrink-0 w-5 h-5"
                  />
                  <div className="min-w-0">
                    <span className="font-mono text-mono-xs uppercase text-on-mustard-container block">
                      NEXT STEP
                    </span>
                    <p
                      className={`font-body text-body-md text-on-mustard-container ${
                        resource.next_experiment_done ? 'line-through opacity-65' : ''
                      }`}
                    >
                      {resource.next_experiment}
                    </p>
                  </div>
                </section>
              )}

              {/* Notes */}
              <section className="bg-surface border border-outline rounded-md ink-shadow-sm overflow-hidden flex flex-col">
                <div className="px-4 py-3 border-b border-outline bg-surface-muted/70 flex items-center justify-between">
                  <h2 className="font-headline text-headline-md text-on-surface">Notes</h2>
                  <span className="font-mono text-mono-xs text-on-surface-muted tabular-nums">
                    {notes.length} {notes.length === 1 ? 'note' : 'notes'}
                  </span>
                </div>

                {notes.length === 0 ? (
                  <p className="p-5 font-body text-body-sm text-on-surface-muted">
                    No notes yet. Add a takeaway, command snippet, or question below.
                  </p>
                ) : (
                  <div className="divide-y divide-outline">
                    {notes.map((n) => (
                      <article key={n.id} className="p-4 flex flex-col gap-1.5">
                        <div className="flex items-center justify-between gap-2 font-mono text-mono-xs text-on-surface-muted">
                          <span>{formatRelativeDate(n.created_at)}</span>
                          <div className="flex items-center gap-2">
                            {n.label && (
                              <span className="px-2 py-0.5 bg-surface-muted border border-outline rounded-full">
                                {n.label}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => deleteNote.mutate(n.id)}
                              aria-label="Delete note"
                              className="text-on-surface-muted hover:text-tomato transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                        <p className="font-body text-body-md text-on-surface whitespace-pre-wrap break-words">
                          {n.content}
                        </p>
                      </article>
                    ))}
                  </div>
                )}

                <form
                  onSubmit={handleAddNote}
                  className="p-4 bg-surface-muted/70 border-t border-outline flex flex-col gap-2.5"
                >
                  <label htmlFor="note-content" className="sr-only">
                    Add a note
                  </label>
                  <textarea
                    id="note-content"
                    rows={2}
                    value={noteContent}
                    onChange={(e) => setNoteContent(e.target.value)}
                    placeholder="Write a note, snippet, or takeaway..."
                    className="w-full rounded-sm border border-outline bg-surface px-3 py-2 font-body text-body-sm focus:border-primary focus:ring-primary"
                  />
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <input
                      type="text"
                      value={noteLabel}
                      onChange={(e) => setNoteLabel(e.target.value)}
                      placeholder="Optional label"
                      className="sm:w-56 rounded-full border border-outline bg-surface px-3 py-1.5 font-mono text-mono-xs focus:border-primary focus:ring-primary"
                    />
                    <button
                      type="submit"
                      disabled={!noteContent.trim() || createNote.isPending}
                      className="btn-tactile px-4 py-1.5 rounded-full bg-primary text-on-primary border border-primary/20 ink-shadow-sm font-label text-label-md disabled:opacity-50"
                    >
                      + Add Note
                    </button>
                  </div>
                </form>
              </section>

              {/* Non-README Source Contents (Abstract, Model Card, Dataset Card, etc.) */}
              {(sourceContentsQuery?.contents ?? []).map((sc) => (
                <section
                  key={sc.id}
                  className="bg-surface border border-outline rounded-md ink-shadow-sm overflow-hidden flex flex-col"
                >
                  <div className="px-4 py-3 border-b border-outline bg-surface-muted/70 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-headline text-headline-md text-on-surface">
                        {CONTENT_KIND_LABELS[sc.content_kind]}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-background border border-outline font-mono text-[10.5px] text-on-surface-muted">
                        {getSourcePlatformLabel(sc.source_platform)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 font-mono text-mono-xs text-on-surface-muted">
                      <span>Fetched {formatRelativeDate(sc.fetched_at)}</span>
                      {sc.source_url && (
                        <a
                          href={sc.source_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-primary underline"
                        >
                          Source
                          <ExternalLink className="w-3 h-3" aria-hidden="true" />
                        </a>
                      )}
                    </div>
                  </div>
                  <div className="p-4 font-body text-body-md text-on-surface whitespace-pre-wrap break-words leading-relaxed">
                    {sc.content}
                  </div>
                  {sc.is_truncated && (
                    <p className="px-4 py-2 bg-mustard-container border-t border-mustard/30 font-mono text-[11px] text-on-mustard-container">
                      Truncated safely at 512 KB UTF-8 limit (original size: {sc.byte_size.toLocaleString()} bytes).
                    </p>
                  )}
                </section>
              ))}

              {/* Metadata Spec Sheet */}
              <section className="bg-surface border border-outline rounded-md ink-shadow-sm overflow-hidden flex flex-col">
                <div className="px-4 py-3 border-b border-outline bg-surface-muted/70 flex items-center justify-between gap-2">
                  <h2 className="font-headline text-headline-md text-on-surface">
                    {isGitHub ? 'Repository Metadata' : 'Source Metadata'}
                  </h2>
                  {isGitHub && (
                    <button
                      type="button"
                      onClick={handleRefreshGitHub}
                      disabled={refreshingGh}
                      className="btn-tactile inline-flex items-center gap-1 px-3 py-1 rounded-full bg-surface border border-outline font-mono text-mono-xs hover:bg-primary-container disabled:opacity-60"
                    >
                      {refreshingGh ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>Refresh</span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-outline border-b border-outline">
                  <div className="p-3.5 min-w-0">
                    <span className="font-mono text-mono-xs text-on-surface-muted block">SOURCE</span>
                    <span className="font-mono text-mono-sm text-on-surface truncate block">
                      {getSourcePlatformLabel(resource.source_platform)}
                      {meta.owner ? ` · ${meta.owner}` : ''}
                    </span>
                  </div>
                  <div className="p-3.5">
                    <span className="font-mono text-mono-xs text-on-surface-muted block">LANGUAGE</span>
                    <span className="font-mono text-mono-sm text-on-surface block">
                      {meta.language ?? '—'}
                    </span>
                  </div>
                  <div className="p-3.5 col-span-2 sm:col-span-1">
                    <span className="font-mono text-mono-xs text-on-surface-muted block">
                      {meta.pushed_at ? 'LAST PUSHED' : meta.published_at ? 'PUBLISHED' : 'VERIFIED'}
                    </span>
                    <span className="font-mono text-mono-sm text-on-surface tabular-nums block">
                      {meta.pushed_at
                        ? new Date(meta.pushed_at).toLocaleDateString()
                        : meta.published_at
                          ? new Date(meta.published_at).toLocaleDateString()
                          : resource.source_verified_at
                            ? new Date(resource.source_verified_at).toLocaleDateString()
                            : '—'}
                    </span>
                  </div>
                </div>
                <div className="grid grid-cols-3 divide-x divide-outline">
                  <div className="p-3.5">
                    <span className="font-mono text-mono-xs text-on-surface-muted block">LICENSE</span>
                    <span className="font-mono text-mono-sm text-on-surface block truncate" title={meta.license ?? undefined}>
                      {meta.license ?? '—'}
                    </span>
                  </div>
                  <div className="p-3.5">
                    <span className="font-mono text-mono-xs text-on-surface-muted block">
                      {typeof meta.citations === 'number'
                        ? 'CITATIONS'
                        : typeof meta.downloads === 'number'
                          ? 'DOWNLOADS'
                          : typeof meta.score === 'number'
                            ? 'VOTES'
                            : typeof meta.votes_count === 'number'
                              ? 'VOTES'
                              : 'STARS'}
                    </span>
                    <span className="font-mono text-mono-sm text-on-surface tabular-nums block">
                      {typeof meta.citations === 'number'
                        ? meta.citations.toLocaleString()
                        : typeof meta.downloads === 'number'
                          ? meta.downloads.toLocaleString()
                          : typeof meta.score === 'number'
                            ? meta.score.toLocaleString()
                            : typeof meta.votes_count === 'number'
                              ? meta.votes_count.toLocaleString()
                              : typeof meta.stars === 'number'
                                ? meta.stars.toLocaleString()
                                : '—'}
                    </span>
                  </div>
                  <div className="p-3.5">
                    <span className="font-mono text-mono-xs text-on-surface-muted block">
                      {typeof meta.likes === 'number'
                        ? 'LIKES'
                        : typeof meta.answer_count === 'number'
                          ? 'ANSWERS'
                          : typeof meta.comments_count === 'number'
                            ? 'COMMENTS'
                            : 'FORKS'}
                    </span>
                    <span className="font-mono text-mono-sm text-on-surface tabular-nums block">
                      {typeof meta.likes === 'number'
                        ? meta.likes.toLocaleString()
                        : typeof meta.answer_count === 'number'
                          ? meta.answer_count.toLocaleString()
                          : typeof meta.comments_count === 'number'
                            ? meta.comments_count.toLocaleString()
                            : typeof meta.forks === 'number'
                              ? meta.forks.toLocaleString()
                              : '—'}
                    </span>
                  </div>
                </div>
                {meta.topics && meta.topics.length > 0 && (
                  <div className="px-3.5 py-2.5 border-t border-outline flex flex-wrap gap-1.5">
                    {meta.topics.map((topic) => (
                      <span
                        key={topic}
                        className="px-2 py-0.5 rounded-xs bg-surface-muted border border-outline font-mono text-mono-xs text-on-surface-muted"
                      >
                        {topic}
                      </span>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}
        </div>

        {/* Details Sidebar */}
        <aside className="lg:col-span-4 bg-surface border border-outline rounded-md p-5 ink-shadow flex flex-col gap-5">
          <span className="font-mono text-mono-xs uppercase text-on-surface-muted border-b border-outline pb-1.5">
            RESOURCE DETAILS
          </span>

          <div className="flex flex-col gap-1">
            <label htmlFor="detail-status" className="font-label text-label-md text-on-surface">
              Status
            </label>
            <select
              id="detail-status"
              value={resource.status}
              onChange={(e) => handleStatusChange(e.target.value as ResourceStatus)}
              className="rounded-xs border border-outline-strong bg-background px-3 py-2 font-body text-body-sm focus:border-primary focus:ring-primary"
            >
              {RESOURCE_STATUSES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>

          {/* Multi-Label Categories & Auto-Classification */}
          <div className="flex flex-col gap-2 pt-3 border-t border-outline">
            <div className="flex items-center justify-between gap-2">
              <span className="font-label text-label-md text-on-surface inline-flex items-center gap-1">
                <Layers className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
                <span>Categories</span>
              </span>
              {isGitHub && (
                <button
                  type="button"
                  onClick={() => void handleAnalyze(false)}
                  disabled={analyzing}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs bg-mustard-container text-on-mustard-container border border-outline-strong font-mono text-[11px] hover:bg-mustard disabled:opacity-60"
                >
                  {analyzing ? (
                    <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                  ) : (
                    <Sparkles className="w-3 h-3" aria-hidden="true" />
                  )}
                  <span>{analyzing ? 'Analyzing...' : 'Auto-classify'}</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {allCategories.map((cat) => {
                const active = assignedCatIds.includes(cat.id);
                const isPrimary = cat.id === primaryCatId;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => void handleToggleCategory(cat.id)}
                    className={`px-2 py-0.5 rounded-xs border font-mono text-[11px] transition-colors ${
                      isPrimary
                        ? 'bg-primary text-on-primary border-outline-strong'
                        : active
                          ? 'bg-primary-container text-on-primary-container border-outline-strong'
                          : 'bg-surface-muted text-on-surface-muted border-outline hover:border-outline-strong hover:text-on-surface'
                    }`}
                  >
                    {isPrimary ? '★ ' : active ? '✓ ' : ''}
                    {cat.label}
                  </button>
                );
              })}
            </div>

            {effectiveClassification && (
              <div className="bg-surface-muted/70 border border-outline rounded-xs p-2.5 flex flex-col gap-1.5 font-mono text-[11px]">
                <div className="flex items-center justify-between gap-2 text-on-surface-muted">
                  <span>
                    Heuristic confidence:{' '}
                    <strong className="text-on-surface">
                      {heuristicPct !== null ? `${heuristicPct}%` : '—'}
                    </strong>
                  </span>
                  {'is_user_override' in effectiveClassification &&
                    effectiveClassification.is_user_override && (
                      <span className="px-1.5 py-0.5 rounded-xs bg-surface border border-outline text-on-surface">
                        Manual
                      </span>
                    )}
                </div>
                {effectiveClassification.explanation && (
                  <p className="font-body text-[12px] text-on-surface-muted leading-snug">
                    {effectiveClassification.explanation}
                  </p>
                )}
                {effectiveClassification.suggested_tags.filter((t) => !existingTagSet.has(t.toLowerCase()))
                  .length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-1">
                    {effectiveClassification.suggested_tags
                      .filter((t) => !existingTagSet.has(t.toLowerCase()))
                      .map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => void handleAddSuggestedTag(tag)}
                          className="px-1.5 py-0.5 rounded-xs bg-surface border border-dashed border-outline-strong text-primary hover:bg-primary-container"
                        >
                          + #{tag}
                        </button>
                      ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-col gap-1.5 pt-3 border-t border-outline">
            <div className="flex items-center justify-between">
              <span className="font-label text-label-md text-on-surface">Rating</span>
              <span className="font-mono text-mono-xs text-primary tabular-nums">
                {resource.spark_rating ? `${resource.spark_rating} / 5` : 'Unrated'}
              </span>
            </div>
            <div className="grid grid-cols-5 gap-1">
              {[1, 2, 3, 4, 5].map((n) => {
                const active = (resource.spark_rating ?? 0) >= n;
                return (
                  <motion.button
                    key={n}
                    type="button"
                    whileTap={{ scale: 0.88 }}
                    onClick={() =>
                      updateMutation.mutate({
                        id: resource.id,
                        spark_rating: resource.spark_rating === n ? null : n,
                      })
                    }
                    className={`py-1.5 rounded-xs border border-outline-strong font-mono text-mono-xs transition-colors ${
                      active
                        ? 'bg-primary text-on-primary'
                        : 'bg-surface-muted text-on-surface hover:bg-primary-container'
                    }`}
                  >
                    {n}
                  </motion.button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-1.5 pt-3 border-t border-outline">
            <span className="font-label text-label-md text-on-surface">Collections</span>
            {collections.length === 0 ? (
              <Link to="/collections" className="font-mono text-mono-xs text-primary underline">
                Create a collection &rarr;
              </Link>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {collections.map((col) => {
                  const present = (resource.collection_ids ?? []).includes(col.id);
                  return (
                    <button
                      key={col.id}
                      type="button"
                      onClick={() => {
                        toggleCollection.mutate({
                          collectionId: col.id,
                          resourceId: resource.id,
                          present,
                        });
                        showToast(
                          present ? `Removed from ${col.title}` : `Added to ${col.title}`,
                          'success',
                          {
                            label: 'Undo',
                            onClick: () =>
                              toggleCollection.mutate({
                                collectionId: col.id,
                                resourceId: resource.id,
                                present: !present,
                              }),
                          },
                        );
                      }}
                      className={`px-2 py-1 rounded-xs border border-outline-strong font-mono text-mono-xs transition-colors ${
                        present
                          ? 'bg-primary-container text-on-primary-container'
                          : 'bg-surface-muted text-on-surface hover:bg-mustard-container'
                      }`}
                    >
                      {present ? '✓ ' : '+ '}
                      {col.title}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex flex-col gap-1.5 pt-3 border-t border-outline">
            <span className="font-label text-label-md text-on-surface">Tags</span>
            {resource.tags && resource.tags.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {resource.tags.map((t) => (
                  <span
                    key={t.id}
                    className="px-2 py-0.5 bg-surface-muted border border-outline rounded-xs font-mono text-mono-xs"
                  >
                    #{t.name}
                  </span>
                ))}
              </div>
            ) : (
              <span className="font-mono text-mono-xs text-on-surface-muted">
                No tags yet — click Edit above or accept suggested tags.
              </span>
            )}
          </div>

          <div className="pt-3 border-t border-outline flex flex-col gap-1 font-mono text-mono-xs">
            <div className="flex justify-between">
              <span className="text-on-surface-muted">Type</span>
              <span>{typeMeta.label}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-on-surface-muted">Saved</span>
              <span>{new Date(resource.created_at).toLocaleDateString()}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-on-surface-muted">Updated</span>
              <span>{formatRelativeDate(resource.updated_at)}</span>
            </div>
          </div>
        </aside>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title="Delete resource?"
        message={`This permanently deletes "${resource.title}" and its notes from your Library.`}
        confirmLabel="Delete"
        busy={deleteMutation.isPending}
        onConfirm={handleDelete}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}
