import { isSchemaMissingError, supabase } from './supabase';
import { normalizeDoi, normalizeExternalId, truncateUtf8 } from './text';
import { extractDomain, inferSourcePlatform, normalizeUrl } from './url';
import type {
  AccentColor,
  ActivityLog,
  Category,
  Collection,
  CollectionKind,
  MotionPref,
  Note,
  Profile,
  Project,
  ProjectStatus,
  ProjectTask,
  Resource,
  ResourceCategoryLink,
  ResourceClassification,
  ResourceReadme,
  ResourceSourceContent,
  ResourceStatus,
  ResourceType,
  SourceContentKind,
  SourceMetadata,
  Tag,
  TaskType,
} from '@/types/database';

export class DuplicateUrlError extends Error {
  existingResourceId?: string;
  constructor(message: string, existingResourceId?: string) {
    super(message);
    this.name = 'DuplicateUrlError';
    this.existingResourceId = existingResourceId;
  }
}

const SCHEMA_ERROR_MSG =
  'Database tables are not set up yet. Open Supabase Dashboard → SQL Editor and run supabase/migrations/20261221000000_initial_schema.sql.';

function normalizeApiError(error: unknown): Error {
  if (isSchemaMissingError(error)) {
    return new Error(SCHEMA_ERROR_MSG);
  }
  if (error instanceof Error) return error;
  if (error && typeof error === 'object' && 'message' in error && typeof (error as { message: unknown }).message === 'string') {
    return new Error((error as { message: string }).message);
  }
  return new Error('Database request failed. Please try again.');
}

async function getCurrentUserId(): Promise<string> {
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session?.user) {
    throw new Error('You must be signed in to continue.');
  }
  return data.session.user.id;
}

export async function logActivity(input: {
  action: string;
  entity_type: ActivityLog['entity_type'];
  entity_id?: string | null;
  entity_title: string;
  details?: Record<string, unknown>;
}) {
  try {
    const userId = await getCurrentUserId();
    await supabase.from('activity_logs').insert({
      user_id: userId,
      action: input.action,
      entity_type: input.entity_type,
      entity_id: input.entity_id ?? null,
      entity_title: input.entity_title,
      details: input.details ?? {},
    });
  } catch {
    // Non-blocking audit log
  }
}

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------
export async function fetchProfile(): Promise<Profile | null> {
  const userId = await getCurrentUserId();
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle();
  if (error) throw error;
  return data as Profile | null;
}

export async function updateProfile(patch: {
  display_name?: string;
  username?: string;
  bio?: string | null;
  motion_pref?: MotionPref;
}): Promise<Profile> {
  const userId = await getCurrentUserId();
  const { data, error } = await supabase
    .from('profiles')
    .upsert({ id: userId, ...patch }, { onConflict: 'id' })
    .select('*')
    .single();
  if (error) throw error;
  return data as Profile;
}

// ---------------------------------------------------------------------------
// Categories & Tags
// ---------------------------------------------------------------------------
export async function fetchCategories(): Promise<Category[]> {
  const { data, error } = await supabase
    .from('categories')
    .select('*')
    .order('label', { ascending: true });
  if (error) throw error;
  return (data ?? []) as Category[];
}

export async function fetchTags(): Promise<Tag[]> {
  const { data, error } = await supabase
    .from('tags')
    .select('*')
    .order('name', { ascending: true });
  if (error) throw error;
  return (data ?? []) as Tag[];
}

async function syncResourceTags(userId: string, resourceId: string, rawTags: string[]) {
  const cleanTags = Array.from(
    new Set(rawTags.map((t) => t.trim().toLowerCase().replace(/^#/, '')).filter(Boolean)),
  );

  // Clear existing links
  await supabase.from('resource_tags').delete().eq('resource_id', resourceId);
  if (cleanTags.length === 0) return;

  // Upsert tags
  const { data: upserted, error: tagErr } = await supabase
    .from('tags')
    .upsert(
      cleanTags.map((name) => ({ user_id: userId, name })),
      { onConflict: 'user_id,name' },
    )
    .select('*');
  if (tagErr) throw tagErr;

  if (upserted && upserted.length > 0) {
    const { error: linkErr } = await supabase.from('resource_tags').insert(
      upserted.map((t) => ({ resource_id: resourceId, tag_id: t.id })),
    );
    if (linkErr) throw linkErr;
  }
}

async function syncResourceCollections(resourceId: string, collectionIds: string[]) {
  await supabase.from('collection_resources').delete().eq('resource_id', resourceId);
  const uniqueIds = Array.from(new Set(collectionIds));
  if (uniqueIds.length === 0) return;
  const { error } = await supabase.from('collection_resources').insert(
    uniqueIds.map((collection_id) => ({ collection_id, resource_id: resourceId })),
  );
  if (error) throw error;
}

// ---------------------------------------------------------------------------
// Resources
// ---------------------------------------------------------------------------
export async function fetchResources(): Promise<Resource[]> {
  const { data: rows, error } = await supabase
    .from('resources')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw error;

  const resources = (rows ?? []) as Resource[];
  if (resources.length === 0) return [];

  const ids = resources.map((r) => r.id);

  const [rtRes, crRes] = await Promise.all([
    supabase
      .from('resource_tags')
      .select('resource_id, tags(*)')
      .in('resource_id', ids),
    supabase
      .from('collection_resources')
      .select('resource_id, collection_id')
      .in('resource_id', ids),
  ]);

  const tagsByRes = new Map<string, Tag[]>();
  if (!rtRes.error && rtRes.data) {
    for (const row of rtRes.data as unknown as { resource_id: string; tags: Tag | null }[]) {
      if (!row.tags) continue;
      const list = tagsByRes.get(row.resource_id) ?? [];
      list.push(row.tags);
      tagsByRes.set(row.resource_id, list);
    }
  }

  const colsByRes = new Map<string, string[]>();
  if (!crRes.error && crRes.data) {
    for (const row of crRes.data as { resource_id: string; collection_id: string }[]) {
      const list = colsByRes.get(row.resource_id) ?? [];
      list.push(row.collection_id);
      colsByRes.set(row.resource_id, list);
    }
  }

  return resources.map((r) => ({
    ...r,
    source_platform: r.source_platform || inferSourcePlatform(r.url),
    external_id: r.external_id ?? null,
    source_verified_at: r.source_verified_at ?? null,
    source_metadata: (r.source_metadata ?? {}) as SourceMetadata,
    tags: tagsByRes.get(r.id) ?? [],
    collection_ids: colsByRes.get(r.id) ?? [],
  }));
}

export async function fetchResourceById(id: string): Promise<Resource | null> {
  const { data, error } = await supabase
    .from('resources')
    .select('*')
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;

  const [rtRes, crRes] = await Promise.all([
    supabase.from('resource_tags').select('tags(*)').eq('resource_id', id),
    supabase.from('collection_resources').select('collection_id').eq('resource_id', id),
  ]);

  const tags = ((rtRes.data ?? []) as unknown as { tags: Tag | null }[])
    .map((x) => x.tags)
    .filter((t): t is Tag => Boolean(t));

  const collection_ids = ((crRes.data ?? []) as { collection_id: string }[]).map(
    (x) => x.collection_id,
  );

  return {
    ...(data as Resource),
    source_platform: (data as Resource).source_platform || inferSourcePlatform((data as Resource).url),
    external_id: (data as Resource).external_id ?? null,
    source_verified_at: (data as Resource).source_verified_at ?? null,
    source_metadata: ((data as Resource).source_metadata ?? {}) as SourceMetadata,
    tags,
    collection_ids,
  };
}

export async function findResourceByNormalizedUrl(url: string): Promise<Pick<Resource, 'id' | 'title' | 'url'> | null> {
  const normalized = normalizeUrl(url);
  const { data, error } = await supabase
    .from('resources')
    .select('id, title, url')
    .eq('normalized_url', normalized)
    .maybeSingle();
  if (error) return null;
  return data as Pick<Resource, 'id' | 'title' | 'url'> | null;
}

export async function findResourceByIdentity(
  sourcePlatform: string,
  externalId: string | null | undefined,
): Promise<Pick<Resource, 'id' | 'title' | 'url'> | null> {
  if (!externalId) return null;
  const { data, error } = await supabase
    .from('resources')
    .select('id, title, url')
    .eq('source_platform', sourcePlatform)
    .eq('external_id', externalId)
    .maybeSingle();
  if (error) return null;
  return data as Pick<Resource, 'id' | 'title' | 'url'> | null;
}

export async function findResourceByDoi(rawDoi: string | null | undefined): Promise<Pick<Resource, 'id' | 'title' | 'url'> | null> {
  const doi = normalizeDoi(rawDoi);
  if (!doi) return null;
  const { data, error } = await supabase
    .from('resources')
    .select('id, title, url')
    .contains('source_metadata', { doi })
    .limit(1)
    .maybeSingle();
  if (error) return null;
  return data as Pick<Resource, 'id' | 'title' | 'url'> | null;
}

export interface CreateResourceInput {
  url: string;
  title: string;
  description?: string | null;
  resource_type: ResourceType;
  category_id?: string | null;
  status: ResourceStatus;
  is_pinned?: boolean;
  is_bookmarked?: boolean;
  next_experiment?: string | null;
  source_platform?: string;
  external_id?: string | null;
  source_verified_at?: string | null;
  source_metadata?: SourceMetadata;
  tags?: string[];
  collection_ids?: string[];
  initial_note?: string | null;
}

export async function createResource(input: CreateResourceInput): Promise<Resource> {
  const userId = await getCurrentUserId();
  const normalized_url = normalizeUrl(input.url);
  const domain = extractDomain(input.url);
  const source_platform = input.source_platform?.trim().toLowerCase() || inferSourcePlatform(input.url);
  const external_id = normalizeExternalId(source_platform, input.external_id, {
    hfKind: input.source_metadata?.hf_kind,
    site: input.source_metadata?.site,
  });

  const existingByIdentity = await findResourceByIdentity(source_platform, external_id);
  if (existingByIdentity) {
    throw new DuplicateUrlError(`"${existingByIdentity.title}" is already in your Library.`, existingByIdentity.id);
  }

  const existing = await findResourceByNormalizedUrl(input.url);
  if (existing) {
    throw new DuplicateUrlError(`"${existing.title}" is already in your Library.`, existing.id);
  }

  const normalizedDoi = normalizeDoi(input.source_metadata?.doi);
  if (normalizedDoi) {
    const existingByDoi = await findResourceByDoi(normalizedDoi);
    if (existingByDoi) {
      throw new DuplicateUrlError(`"${existingByDoi.title}" (same DOI) is already in your Library.`, existingByDoi.id);
    }
  }

  const metadataPayload: SourceMetadata = normalizedDoi
    ? { ...(input.source_metadata ?? {}), doi: normalizedDoi }
    : (input.source_metadata ?? {});

  const { data, error } = await supabase
    .from('resources')
    .insert({
      user_id: userId,
      url: input.url.trim(),
      normalized_url,
      domain,
      title: input.title.trim(),
      description: input.description?.trim() || null,
      resource_type: input.resource_type,
      category_id: input.category_id || null,
      status: input.status,
      is_pinned: Boolean(input.is_pinned),
      is_bookmarked: Boolean(input.is_bookmarked),
      next_experiment: input.next_experiment?.trim() || null,
      source_platform,
      external_id,
      source_verified_at: input.source_verified_at ?? metadataPayload.last_verified_at ?? metadataPayload.fetched_at ?? null,
      source_metadata: metadataPayload,
    })
    .select('*')
    .single();

  if (error) {
    if (error.code === '23505') {
      const dupe =
        (await findResourceByIdentity(source_platform, external_id)) ??
        (await findResourceByNormalizedUrl(input.url));
      throw new DuplicateUrlError(
        dupe ? `"${dupe.title}" is already in your Library.` : 'This resource is already saved in your Library.',
        dupe?.id,
      );
    }
    throw normalizeApiError(error);
  }

  const resource = data as Resource;

  await Promise.all([
    input.tags && input.tags.length > 0
      ? syncResourceTags(userId, resource.id, input.tags)
      : Promise.resolve(),
    input.collection_ids && input.collection_ids.length > 0
      ? syncResourceCollections(resource.id, input.collection_ids)
      : Promise.resolve(),
    input.initial_note?.trim()
      ? supabase.from('notes').insert({
          user_id: userId,
          resource_id: resource.id,
          label: 'initial-capture',
          content: input.initial_note.trim(),
        })
      : Promise.resolve(),
  ]);

  await logActivity({
    action: 'saved',
    entity_type: 'resource',
    entity_id: resource.id,
    entity_title: resource.title,
  });

  return (await fetchResourceById(resource.id)) ?? resource;
}

export interface UpdateResourceInput {
  id: string;
  title?: string;
  description?: string | null;
  url?: string;
  resource_type?: ResourceType;
  category_id?: string | null;
  status?: ResourceStatus;
  is_pinned?: boolean;
  is_bookmarked?: boolean;
  spark_rating?: number | null;
  next_experiment?: string | null;
  next_experiment_done?: boolean;
  source_platform?: string;
  external_id?: string | null;
  source_verified_at?: string | null;
  source_metadata?: SourceMetadata;
  last_opened_at?: string;
  tags?: string[];
  collection_ids?: string[];
  activityAction?: string;
}

export async function updateResource(input: UpdateResourceInput): Promise<Resource> {
  const userId = await getCurrentUserId();
  const { id, tags, collection_ids, activityAction, url, ...rest } = input;
  const patch: Record<string, unknown> = { ...rest };

  if (url !== undefined) {
    patch.url = url.trim();
    patch.normalized_url = normalizeUrl(url);
    patch.domain = extractDomain(url);
  }

  const { data, error } = await supabase
    .from('resources')
    .update(patch)
    .eq('id', id)
    .select('*')
    .single();
  if (error) {
    if (error.code === '23505') {
      throw new DuplicateUrlError('Another item in your Library already uses that URL.');
    }
    throw normalizeApiError(error);
  }

  const resource = data as Resource;

  await Promise.all([
    tags !== undefined ? syncResourceTags(userId, id, tags) : Promise.resolve(),
    collection_ids !== undefined ? syncResourceCollections(id, collection_ids) : Promise.resolve(),
  ]);

  if (activityAction) {
    await logActivity({
      action: activityAction,
      entity_type: 'resource',
      entity_id: resource.id,
      entity_title: resource.title,
    });
  }

  return (await fetchResourceById(id)) ?? resource;
}

export async function deleteResource(id: string, title: string): Promise<void> {
  const { error } = await supabase.from('resources').delete().eq('id', id);
  if (error) throw error;
  await logActivity({
    action: 'deleted',
    entity_type: 'resource',
    entity_id: id,
    entity_title: title,
  });
}

export async function markResourceOpened(id: string): Promise<void> {
  await supabase
    .from('resources')
    .update({ last_opened_at: new Date().toISOString() })
    .eq('id', id);
}

// ---------------------------------------------------------------------------
// Collections & Reading Lists
// ---------------------------------------------------------------------------
export async function fetchCollections(): Promise<Collection[]> {
  const { data: cols, error } = await supabase
    .from('collections')
    .select('*')
    .order('is_featured', { ascending: false })
    .order('updated_at', { ascending: false });
  if (error) throw error;

  const collections = (cols ?? []) as Collection[];
  if (collections.length === 0) return [];

  const { data: links } = await supabase
    .from('collection_resources')
    .select('collection_id, resources(id, title, domain)')
    .in(
      'collection_id',
      collections.map((c) => c.id),
    );

  const map = new Map<string, { id: string; title: string; domain: string }[]>();
  if (links) {
    for (const row of links as unknown as {
      collection_id: string;
      resources: { id: string; title: string; domain: string } | null;
    }[]) {
      if (!row.resources) continue;
      const list = map.get(row.collection_id) ?? [];
      list.push(row.resources);
      map.set(row.collection_id, list);
    }
  }

  return collections.map((c) => {
    const items = map.get(c.id) ?? [];
    return {
      ...c,
      resource_count: items.length,
      preview_resources: items.slice(0, 3),
    };
  });
}

export async function createCollection(input: {
  title: string;
  description?: string | null;
  accent_color?: AccentColor;
  kind?: CollectionKind;
  notes?: string | null;
}): Promise<Collection> {
  const userId = await getCurrentUserId();
  const { data, error } = await supabase
    .from('collections')
    .insert({
      user_id: userId,
      title: input.title.trim(),
      description: input.description?.trim() || null,
      accent_color: input.accent_color ?? 'primary',
      kind: input.kind ?? 'collection',
      notes: input.notes?.trim() || null,
    })
    .select('*')
    .single();
  if (error) throw error;
  await logActivity({
    action: 'collection_created',
    entity_type: 'collection',
    entity_id: (data as Collection).id,
    entity_title: (data as Collection).title,
  });
  return { ...(data as Collection), resource_count: 0, preview_resources: [] };
}

export async function updateCollection(
  id: string,
  patch: Partial<Pick<Collection, 'title' | 'description' | 'accent_color' | 'is_featured' | 'notes'>>,
): Promise<Collection> {
  const { data, error } = await supabase
    .from('collections')
    .update(patch)
    .eq('id', id)
    .select('*')
    .single();
  if (error) throw error;
  return data as Collection;
}

export async function deleteCollection(id: string): Promise<void> {
  const { error } = await supabase.from('collections').delete().eq('id', id);
  if (error) throw error;
}

export async function addResourceToCollection(collectionId: string, resourceId: string): Promise<void> {
  const { error } = await supabase
    .from('collection_resources')
    .upsert({ collection_id: collectionId, resource_id: resourceId }, { onConflict: 'collection_id,resource_id' });
  if (error) throw error;
}

export async function removeResourceFromCollection(collectionId: string, resourceId: string): Promise<void> {
  const { error } = await supabase
    .from('collection_resources')
    .delete()
    .eq('collection_id', collectionId)
    .eq('resource_id', resourceId);
  if (error) throw error;
}

// ---------------------------------------------------------------------------
// Projects & Tasks
// ---------------------------------------------------------------------------
export async function fetchProjects(): Promise<Project[]> {
  const { data: projs, error } = await supabase
    .from('projects')
    .select('*')
    .order('updated_at', { ascending: false });
  if (error) throw error;
  const projects = (projs ?? []) as Project[];
  if (projects.length === 0) return [];

  const ids = projects.map((p) => p.id);
  const [tasksRes, linksRes] = await Promise.all([
    supabase.from('project_tasks').select('*').in('project_id', ids).order('position').order('created_at'),
    supabase.from('project_resources').select('project_id, resource_id').in('project_id', ids),
  ]);

  const tasksMap = new Map<string, ProjectTask[]>();
  for (const t of (tasksRes.data ?? []) as ProjectTask[]) {
    const arr = tasksMap.get(t.project_id) ?? [];
    arr.push(t);
    tasksMap.set(t.project_id, arr);
  }

  const resMap = new Map<string, string[]>();
  for (const r of (linksRes.data ?? []) as { project_id: string; resource_id: string }[]) {
    const arr = resMap.get(r.project_id) ?? [];
    arr.push(r.resource_id);
    resMap.set(r.project_id, arr);
  }

  return projects.map((p) => ({
    ...p,
    tasks: tasksMap.get(p.id) ?? [],
    resource_ids: resMap.get(p.id) ?? [],
  }));
}

export async function createProject(input: {
  title: string;
  description?: string | null;
  status?: ProjectStatus;
  accent_color?: AccentColor;
  repo_url?: string | null;
  notes?: string | null;
}): Promise<Project> {
  const userId = await getCurrentUserId();
  const { data, error } = await supabase
    .from('projects')
    .insert({
      user_id: userId,
      title: input.title.trim(),
      description: input.description?.trim() || null,
      status: input.status ?? 'active',
      accent_color: input.accent_color ?? 'primary',
      repo_url: input.repo_url?.trim() || null,
      notes: input.notes?.trim() || null,
    })
    .select('*')
    .single();
  if (error) throw error;
  await logActivity({
    action: 'project_created',
    entity_type: 'project',
    entity_id: (data as Project).id,
    entity_title: (data as Project).title,
  });
  return { ...(data as Project), tasks: [], resource_ids: [] };
}

export async function updateProject(
  id: string,
  patch: Partial<Pick<Project, 'title' | 'description' | 'status' | 'accent_color' | 'repo_url' | 'notes'>>,
): Promise<Project> {
  const { data, error } = await supabase.from('projects').update(patch).eq('id', id).select('*').single();
  if (error) throw error;
  return data as Project;
}

export async function deleteProject(id: string): Promise<void> {
  const { error } = await supabase.from('projects').delete().eq('id', id);
  if (error) throw error;
}

export async function createProjectTask(input: {
  project_id: string;
  title: string;
  task_type: TaskType;
}): Promise<ProjectTask> {
  const userId = await getCurrentUserId();
  const { data, error } = await supabase
    .from('project_tasks')
    .insert({
      user_id: userId,
      project_id: input.project_id,
      title: input.title.trim(),
      task_type: input.task_type,
    })
    .select('*')
    .single();
  if (error) throw error;
  return data as ProjectTask;
}

export async function toggleProjectTask(id: string, is_done: boolean, title: string): Promise<ProjectTask> {
  const { data, error } = await supabase
    .from('project_tasks')
    .update({ is_done })
    .eq('id', id)
    .select('*')
    .single();
  if (error) throw error;
  if (is_done) {
    await logActivity({
      action: 'task_completed',
      entity_type: 'task',
      entity_id: id,
      entity_title: title,
    });
  }
  return data as ProjectTask;
}

export async function deleteProjectTask(id: string): Promise<void> {
  const { error } = await supabase.from('project_tasks').delete().eq('id', id);
  if (error) throw error;
}

export async function linkResourceToProject(projectId: string, resourceId: string): Promise<void> {
  const { error } = await supabase
    .from('project_resources')
    .upsert({ project_id: projectId, resource_id: resourceId }, { onConflict: 'project_id,resource_id' });
  if (error) throw error;
}

export async function unlinkResourceFromProject(projectId: string, resourceId: string): Promise<void> {
  const { error } = await supabase
    .from('project_resources')
    .delete()
    .eq('project_id', projectId)
    .eq('resource_id', resourceId);
  if (error) throw error;
}

// ---------------------------------------------------------------------------
// Notes
// ---------------------------------------------------------------------------
export async function fetchNotes(target: {
  resource_id?: string;
  collection_id?: string;
  project_id?: string;
}): Promise<Note[]> {
  let query = supabase.from('notes').select('*').order('created_at', { ascending: false });
  if (target.resource_id) query = query.eq('resource_id', target.resource_id);
  if (target.collection_id) query = query.eq('collection_id', target.collection_id);
  if (target.project_id) query = query.eq('project_id', target.project_id);
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as Note[];
}

export async function createNote(input: {
  resource_id?: string | null;
  collection_id?: string | null;
  project_id?: string | null;
  label?: string | null;
  content: string;
  entityTitle?: string;
}): Promise<Note> {
  const userId = await getCurrentUserId();
  const { data, error } = await supabase
    .from('notes')
    .insert({
      user_id: userId,
      resource_id: input.resource_id ?? null,
      collection_id: input.collection_id ?? null,
      project_id: input.project_id ?? null,
      label: input.label?.trim() || null,
      content: input.content.trim(),
    })
    .select('*')
    .single();
  if (error) throw error;
  if (input.entityTitle) {
    await logActivity({
      action: 'note_added',
      entity_type: 'note',
      entity_id: (data as Note).id,
      entity_title: input.entityTitle,
    });
  }
  return data as Note;
}

export async function deleteNote(id: string): Promise<void> {
  const { error } = await supabase.from('notes').delete().eq('id', id);
  if (error) throw error;
}

// ---------------------------------------------------------------------------
// Activity Logs & Feedback
// ---------------------------------------------------------------------------
export async function fetchActivityLogs(limit = 12): Promise<ActivityLog[]> {
  const { data, error } = await supabase
    .from('activity_logs')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as ActivityLog[];
}

export async function submitFeedback(input: {
  topic: 'bug' | 'idea' | 'question' | 'other';
  message: string;
}): Promise<void> {
  const userId = await getCurrentUserId();
  const { error } = await supabase.from('feedback').insert({
    user_id: userId,
    topic: input.topic,
    message: input.message.trim(),
  });
  if (error) throw error;
}

// ---------------------------------------------------------------------------
// README Cache (gracefully no-ops if additive migration isn't applied yet)
// ---------------------------------------------------------------------------
export async function fetchResourceReadme(resourceId: string): Promise<{
  readme: ResourceReadme | null;
  migrationMissing?: boolean;
}> {
  const { data, error } = await supabase
    .from('resource_readmes')
    .select('*')
    .eq('resource_id', resourceId)
    .maybeSingle();

  if (error) {
    if (isSchemaMissingError(error)) {
      return { readme: null, migrationMissing: true };
    }
    throw normalizeApiError(error);
  }
  return { readme: (data as ResourceReadme | null) ?? null };
}

export async function upsertResourceReadme(input: {
  resource_id: string;
  content: string | null;
  source_url: string | null;
  html_url: string | null;
  sha: string | null;
  default_branch: string | null;
  byte_size: number;
  is_truncated: boolean;
  status: 'available' | 'missing' | 'error';
  error_message: string | null;
  fetched_at: string;
}): Promise<ResourceReadme | null> {
  const userId = await getCurrentUserId();
  const { data, error } = await supabase
    .from('resource_readmes')
    .upsert(
      {
        user_id: userId,
        ...input,
      },
      { onConflict: 'resource_id' },
    )
    .select('*')
    .single();

  if (error) {
    if (isSchemaMissingError(error)) return null;
    throw normalizeApiError(error);
  }
  return data as ResourceReadme;
}

// ---------------------------------------------------------------------------
// Multi-Label Resource Categories & Classifications
// ---------------------------------------------------------------------------
export async function fetchResourceCategories(resourceId: string): Promise<{
  links: ResourceCategoryLink[];
  migrationMissing?: boolean;
}> {
  const { data, error } = await supabase
    .from('resource_categories')
    .select('*, category:categories(*)')
    .eq('resource_id', resourceId)
    .order('is_primary', { ascending: false });

  if (error) {
    if (isSchemaMissingError(error)) {
      return { links: [], migrationMissing: true };
    }
    throw normalizeApiError(error);
  }
  return { links: (data ?? []) as unknown as ResourceCategoryLink[] };
}

export async function saveResourceCategories(
  resourceId: string,
  primaryCategoryId: string | null,
  secondaryCategoryIds: string[],
  source: 'auto' | 'user',
): Promise<boolean> {
  // Safeguard: never let auto-classification overwrite manually edited categories
  if (source === 'auto') {
    const { data: cls } = await supabase
      .from('resource_classifications')
      .select('is_user_override')
      .eq('resource_id', resourceId)
      .maybeSingle();
    if (cls?.is_user_override) {
      return false;
    }
    const { data: existingUser } = await supabase
      .from('resource_categories')
      .select('category_id')
      .eq('resource_id', resourceId)
      .eq('source', 'user')
      .limit(1);
    if (existingUser && existingUser.length > 0) {
      return false;
    }
  }

  const { error: delErr } = await supabase
    .from('resource_categories')
    .delete()
    .eq('resource_id', resourceId);
  if (delErr) {
    if (isSchemaMissingError(delErr)) return false;
    throw normalizeApiError(delErr);
  }

  const rows: {
    resource_id: string;
    category_id: string;
    is_primary: boolean;
    source: 'auto' | 'user';
  }[] = [];

  if (primaryCategoryId) {
    rows.push({
      resource_id: resourceId,
      category_id: primaryCategoryId,
      is_primary: true,
      source,
    });
  }

  const uniqueSecondaries = Array.from(new Set(secondaryCategoryIds)).filter(
    (cid) => cid !== primaryCategoryId,
  );
  for (const cid of uniqueSecondaries) {
    rows.push({
      resource_id: resourceId,
      category_id: cid,
      is_primary: false,
      source,
    });
  }

  if (rows.length > 0) {
    const { error: insErr } = await supabase.from('resource_categories').insert(rows);
    if (insErr) {
      if (isSchemaMissingError(insErr)) return false;
      throw normalizeApiError(insErr);
    }
  } else {
    // No primary selected; clear resources.category_id explicitly
    await supabase.from('resources').update({ category_id: null }).eq('id', resourceId);
  }

  if (source === 'user') {
    await supabase
      .from('resource_classifications')
      .update({ is_user_override: true })
      .eq('resource_id', resourceId);
  }

  return true;
}

export async function fetchResourceClassification(resourceId: string): Promise<{
  classification: ResourceClassification | null;
  migrationMissing?: boolean;
}> {
  const { data, error } = await supabase
    .from('resource_classifications')
    .select('*')
    .eq('resource_id', resourceId)
    .maybeSingle();

  if (error) {
    if (isSchemaMissingError(error)) {
      return { classification: null, migrationMissing: true };
    }
    throw normalizeApiError(error);
  }
  return { classification: (data as ResourceClassification | null) ?? null };
}

export async function upsertResourceClassification(input: {
  resource_id: string;
  primary_category_slug: string | null;
  secondary_category_slugs: string[];
  suggested_tags: string[];
  explanation: string | null;
  confidence: number | null;
  source_signals: Record<string, unknown>;
  is_user_override?: boolean;
}): Promise<ResourceClassification | null> {
  const userId = await getCurrentUserId();
  const { data: existing } = await supabase
    .from('resource_classifications')
    .select('is_user_override')
    .eq('resource_id', input.resource_id)
    .maybeSingle();

  const preserveOverride = Boolean(existing?.is_user_override || input.is_user_override);

  const { data, error } = await supabase
    .from('resource_classifications')
    .upsert(
      {
        user_id: userId,
        resource_id: input.resource_id,
        primary_category_slug: input.primary_category_slug,
        secondary_category_slugs: input.secondary_category_slugs,
        suggested_tags: input.suggested_tags,
        explanation: input.explanation,
        confidence: input.confidence,
        source_signals: input.source_signals,
        is_user_override: preserveOverride,
        analyzed_at: new Date().toISOString(),
      },
      { onConflict: 'resource_id' },
    )
    .select('*')
    .single();

  if (error) {
    if (isSchemaMissingError(error)) return null;
    throw normalizeApiError(error);
  }
  return data as ResourceClassification;
}

// ---------------------------------------------------------------------------
// Non-README Source Contents (abstracts, model/dataset/Space cards, Q&A, etc.)
// Note: public.resource_readmes remains strictly dedicated to GitHub READMEs.
// ---------------------------------------------------------------------------
export async function fetchResourceSourceContents(resourceId: string): Promise<{
  contents: ResourceSourceContent[];
  migrationMissing?: boolean;
}> {
  const { data, error } = await supabase
    .from('resource_source_contents')
    .select('*')
    .eq('resource_id', resourceId)
    .order('content_kind', { ascending: true });

  if (error) {
    if (isSchemaMissingError(error)) {
      return { contents: [], migrationMissing: true };
    }
    throw normalizeApiError(error);
  }
  return { contents: (data ?? []) as ResourceSourceContent[] };
}

export async function upsertResourceSourceContent(input: {
  resource_id: string;
  source_platform: string;
  content_kind: SourceContentKind;
  format: 'plain' | 'markdown';
  content: string;
  source_url?: string | null;
  fetched_at?: string;
}): Promise<ResourceSourceContent | null> {
  const userId = await getCurrentUserId();
  const safe = truncateUtf8(input.content);

  const { data, error } = await supabase
    .from('resource_source_contents')
    .upsert(
      {
        user_id: userId,
        resource_id: input.resource_id,
        source_platform: input.source_platform.trim().toLowerCase(),
        content_kind: input.content_kind,
        format: input.format,
        content: safe.content,
        source_url: input.source_url ?? null,
        byte_size: safe.byteSize,
        is_truncated: safe.isTruncated,
        fetched_at: input.fetched_at ?? new Date().toISOString(),
      },
      { onConflict: 'resource_id,content_kind' },
    )
    .select('*')
    .single();

  if (error) {
    if (isSchemaMissingError(error)) return null;
    throw normalizeApiError(error);
  }
  return data as ResourceSourceContent;
}
