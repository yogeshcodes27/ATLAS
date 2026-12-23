import { useCallback, useState } from 'react';
import {
  DuplicateUrlError,
  findResourceByDoi,
  findResourceByIdentity,
  findResourceByNormalizedUrl,
  saveResourceCategories,
  upsertResourceClassification,
  upsertResourceReadme,
  upsertResourceSourceContent,
} from '@/lib/api';
import { classifyResource } from '@/lib/classifier';
import { fetchGitHubReadme, fetchGitHubRepo } from '@/lib/github';
import { normalizeDoi, normalizeExternalId } from '@/lib/text';
import {
  detectResourceType,
  inferSourcePlatform,
  isSafeHttpUrl,
  parseGitHubRepoUrl,
  suggestTitleFromUrl,
} from '@/lib/url';
import { resourceSchema } from '@/lib/validation';
import { useCategories, useCreateResource } from './useDevAtlasData';
import type {
  Resource,
  ResourceStatus,
  ResourceType,
  SourceContentKind,
  SourceMetadata,
} from '@/types/database';

export interface CaptureOptions {
  url: string;
  title?: string;
  description?: string | null;
  resource_type?: ResourceType;
  status?: ResourceStatus;
  collection_ids?: string[];
  tags?: string[];
  next_experiment?: string | null;
  initial_note?: string | null;
  source_platform?: string;
  external_id?: string | null;
  source_verified_at?: string | null;
  source_metadata?: SourceMetadata;
  autoFetchMetadata?: boolean;
  /** GitHub README ONLY — never pass abstracts or model/dataset cards here. */
  cachedReadme?: {
    content: string;
    source_url: string | null;
    html_url: string | null;
    sha: string | null;
    default_branch: string | null;
    byte_size: number;
    is_truncated: boolean;
    fetched_at: string;
  } | null;
  /** Non-README source content stored in public.resource_source_contents. */
  sourceContent?: {
    content_kind: SourceContentKind;
    format: 'plain' | 'markdown';
    content: string;
    source_url?: string | null;
    fetched_at?: string;
  } | null;
}

export interface CaptureOutcome {
  ok: boolean;
  resource?: Resource;
  duplicate?: { id: string; title: string };
  error?: string;
  warning?: string;
}

/**
 * Single shared capture pipeline used by:
 * - Home Quick Add
 * - Global Add Resource modal
 * - Reading "Add to Reading"
 * - Discover "Save to Library"
 */
export function useCaptureResource() {
  const { data: categories = [] } = useCategories();
  const createMutation = useCreateResource();
  const [capturing, setCapturing] = useState(false);

  const capture = useCallback(
    async (opts: CaptureOptions): Promise<CaptureOutcome> => {
      const cleanUrl = opts.url.trim();
      if (!isSafeHttpUrl(cleanUrl)) {
        return { ok: false, error: 'Enter a valid http:// or https:// URL.' };
      }

      setCapturing(true);
      try {
        // 1. Consistent duplicate check (source identity -> DOI -> canonical URL)
        const sourcePlatform = opts.source_platform?.trim().toLowerCase() || inferSourcePlatform(cleanUrl);
        let canonicalExternalId = normalizeExternalId(
          sourcePlatform,
          opts.external_id ?? opts.source_metadata?.repo_id,
          {
            hfKind: opts.source_metadata?.hf_kind,
            site: opts.source_metadata?.site,
          },
        );

        const existingById = await findResourceByIdentity(sourcePlatform, canonicalExternalId);
        if (existingById) {
          return {
            ok: false,
            duplicate: { id: existingById.id, title: existingById.title },
            error: `"${existingById.title}" is already in your Library.`,
          };
        }

        const existing = await findResourceByNormalizedUrl(cleanUrl);
        if (existing) {
          return {
            ok: false,
            duplicate: { id: existing.id, title: existing.title },
            error: `"${existing.title}" is already in your Library.`,
          };
        }

        const doi = normalizeDoi(opts.source_metadata?.doi);
        if (doi) {
          const existingByDoi = await findResourceByDoi(doi);
          if (existingByDoi) {
            return {
              ok: false,
              duplicate: { id: existingByDoi.id, title: existingByDoi.title },
              error: `"${existingByDoi.title}" (same DOI) is already in your Library.`,
            };
          }
        }

        // 2. Detect type & optionally fetch real GitHub metadata
        const detectedType = opts.resource_type ?? detectResourceType(cleanUrl);
        const suppliedTitle = opts.title?.trim() ?? '';
        const titleLooksLikeRawUrl = /^https?:\/\//i.test(suppliedTitle);
        let title = (!titleLooksLikeRawUrl && suppliedTitle) || suggestTitleFromUrl(cleanUrl);
        let description = opts.description?.trim() || null;
        let metadata: SourceMetadata = opts.source_metadata ? { ...opts.source_metadata } : {};
        if (doi) metadata.doi = doi;
        let tags = opts.tags ?? [];
        let warning: string | undefined;

        const shouldFetchGh =
          opts.autoFetchMetadata !== false &&
          !metadata.fetched_at &&
          Boolean(parseGitHubRepoUrl(cleanUrl));

        if (shouldFetchGh) {
          const gh = await fetchGitHubRepo(cleanUrl);
          if (gh) {
            if (!suppliedTitle || titleLooksLikeRawUrl) title = gh.title;
            if (!description && gh.description) description = gh.description;
            metadata = gh.metadata;
            if (!canonicalExternalId && gh.metadata.repo_id) {
              canonicalExternalId = normalizeExternalId('github', gh.metadata.repo_id);
            }
            if (tags.length === 0 && gh.metadata.topics && gh.metadata.topics.length > 0) {
              tags = gh.metadata.topics.slice(0, 4);
            }
            if (gh.warning) warning = gh.warning;
          }
        }

        // 3. Validate normalized payload
        const status: ResourceStatus = opts.status ?? 'inbox';
        const parsed = resourceSchema.safeParse({
          url: cleanUrl,
          title,
          description,
          resource_type: detectedType,
          status,
          next_experiment: opts.next_experiment || null,
          source_platform: sourcePlatform,
          external_id: canonicalExternalId,
          source_verified_at:
            opts.source_verified_at ?? metadata.last_verified_at ?? metadata.fetched_at ?? null,
          tags,
          collection_ids: opts.collection_ids ?? [],
        });

        if (!parsed.success) {
          return {
            ok: false,
            error: parsed.error.issues[0]?.message ?? 'Please check the resource fields.',
          };
        }

        const matchingCategory = categories.find((c) => c.slug === parsed.data.resource_type);

        // 4. Persist to Supabase
        const resource = await createMutation.mutateAsync({
          ...parsed.data,
          source_platform: sourcePlatform,
          external_id: canonicalExternalId,
          source_verified_at: parsed.data.source_verified_at ?? null,
          category_id: matchingCategory?.id ?? null,
          source_metadata: metadata,
          initial_note: opts.initial_note || null,
        });

        // 5a. Non-blocking non-README source content persistence (abstract / model card / etc.)
        if (opts.sourceContent && opts.sourceContent.content.trim()) {
          upsertResourceSourceContent({
            resource_id: resource.id,
            source_platform: resource.source_platform,
            content_kind: opts.sourceContent.content_kind,
            format: opts.sourceContent.format,
            content: opts.sourceContent.content,
            source_url: opts.sourceContent.source_url ?? cleanUrl,
            fetched_at: opts.sourceContent.fetched_at,
          }).catch(() => {});
        }

        // 5b. Non-blocking README cache + multi-label auto-classification strictly for GitHub repos
        const ghParsed = parseGitHubRepoUrl(cleanUrl);
        if (ghParsed && resource.source_platform === 'github') {
          const runIntelligence = async (readmeText: string | null) => {
            const cls = classifyResource({
              title,
              description,
              metadata,
              readme: readmeText,
            });
            await upsertResourceClassification({
              resource_id: resource.id,
              ...cls,
            });
            const primaryCat = categories.find((c) => c.slug === cls.primary_category_slug);
            const secondaryCatIds = cls.secondary_category_slugs
              .map((slug) => categories.find((c) => c.slug === slug)?.id)
              .filter((cid): cid is string => Boolean(cid));
            await saveResourceCategories(
              resource.id,
              primaryCat?.id ?? matchingCategory?.id ?? null,
              secondaryCatIds,
              'auto',
            );
          };

          if (opts.cachedReadme) {
            upsertResourceReadme({
              resource_id: resource.id,
              ...opts.cachedReadme,
              status: 'available',
              error_message: null,
            })
              .then(() => runIntelligence(opts.cachedReadme!.content))
              .catch(() => {});
          } else {
            fetchGitHubReadme(ghParsed.owner, ghParsed.repo, {
              defaultBranch: metadata.default_branch ?? null,
            })
              .then(async (rm) => {
                if (!rm.unchanged) {
                  await upsertResourceReadme({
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
                }
                await runIntelligence(rm.content);
              })
              .catch(() => {});
          }
        }

        return { ok: true, resource, warning };
      } catch (err) {
        if (err instanceof DuplicateUrlError) {
          return {
            ok: false,
            duplicate: err.existingResourceId
              ? { id: err.existingResourceId, title: opts.title?.trim() || 'Existing resource' }
              : undefined,
            error: err.message,
          };
        }
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Could not save resource.',
        };
      } finally {
        setCapturing(false);
      }
    },
    [categories, createMutation],
  );

  return { capture, isPending: capturing || createMutation.isPending };
}
