import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  addResourceToCollection,
  createCollection,
  createNote,
  createProject,
  createProjectTask,
  createResource,
  deleteCollection,
  deleteNote,
  deleteProject,
  deleteProjectTask,
  deleteResource,
  fetchActivityLogs,
  fetchCategories,
  fetchCollections,
  fetchNotes,
  fetchProjects,
  fetchResourceById,
  fetchResourceCategories,
  fetchResourceClassification,
  fetchResourceReadme,
  fetchResourceSourceContents,
  fetchResources,
  fetchTags,
  linkResourceToProject,
  removeResourceFromCollection,
  saveResourceCategories,
  toggleProjectTask,
  unlinkResourceFromProject,
  updateCollection,
  updateProject,
  updateResource,
  upsertResourceClassification,
  upsertResourceReadme,
  upsertResourceSourceContent,
  type CreateResourceInput,
  type UpdateResourceInput,
} from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import type { AccentColor, CollectionKind, ProjectStatus, TaskType } from '@/types/database';

export const QK = {
  resources: ['resources'] as const,
  resource: (id: string) => ['resources', id] as const,
  categories: ['categories'] as const,
  tags: ['tags'] as const,
  collections: ['collections'] as const,
  projects: ['projects'] as const,
  notes: (key: string) => ['notes', key] as const,
  activity: ['activity'] as const,
  readme: (id: string) => ['readme', id] as const,
  sourceContents: (id: string) => ['source-contents', id] as const,
  resourceCategories: (id: string) => ['resource-categories', id] as const,
  classification: (id: string) => ['classification', id] as const,
};

export function useResources() {
  const { user } = useAuth();
  return useQuery({
    queryKey: QK.resources,
    queryFn: fetchResources,
    enabled: Boolean(user),
  });
}

export function useResource(id: string | undefined) {
  const { user } = useAuth();
  return useQuery({
    queryKey: QK.resource(id ?? ''),
    queryFn: () => fetchResourceById(id!),
    enabled: Boolean(user && id),
  });
}

export function useCategories() {
  const { user } = useAuth();
  return useQuery({
    queryKey: QK.categories,
    queryFn: fetchCategories,
    enabled: Boolean(user),
    staleTime: 5 * 60 * 1000,
  });
}

export function useTags() {
  const { user } = useAuth();
  return useQuery({
    queryKey: QK.tags,
    queryFn: fetchTags,
    enabled: Boolean(user),
  });
}

export function useCollections() {
  const { user } = useAuth();
  return useQuery({
    queryKey: QK.collections,
    queryFn: fetchCollections,
    enabled: Boolean(user),
  });
}

export function useProjects() {
  const { user } = useAuth();
  return useQuery({
    queryKey: QK.projects,
    queryFn: fetchProjects,
    enabled: Boolean(user),
  });
}

export function useActivityLogs(limit = 12) {
  const { user } = useAuth();
  return useQuery({
    queryKey: [...QK.activity, limit],
    queryFn: () => fetchActivityLogs(limit),
    enabled: Boolean(user),
  });
}

export function useNotes(target: { resource_id?: string; collection_id?: string; project_id?: string }) {
  const { user } = useAuth();
  const key = target.resource_id
    ? `res:${target.resource_id}`
    : target.collection_id
      ? `col:${target.collection_id}`
      : `proj:${target.project_id}`;
  return useQuery({
    queryKey: QK.notes(key),
    queryFn: () => fetchNotes(target),
    enabled: Boolean(user && (target.resource_id || target.collection_id || target.project_id)),
  });
}

export function useCreateResource() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateResourceInput) => createResource(input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: QK.resources });
      qc.invalidateQueries({ queryKey: QK.collections });
      qc.invalidateQueries({ queryKey: QK.tags });
      qc.invalidateQueries({ queryKey: QK.activity });
    },
  });
}

export function useUpdateResource() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateResourceInput) => updateResource(input),
    onSuccess: (updated) => {
      qc.invalidateQueries({ queryKey: QK.resources });
      qc.invalidateQueries({ queryKey: QK.resource(updated.id) });
      qc.invalidateQueries({ queryKey: QK.collections });
      qc.invalidateQueries({ queryKey: QK.tags });
      qc.invalidateQueries({ queryKey: QK.activity });
    },
  });
}

export function useDeleteResource() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, title }: { id: string; title: string }) => deleteResource(id, title),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: QK.resources });
      qc.invalidateQueries({ queryKey: QK.collections });
      qc.invalidateQueries({ queryKey: QK.projects });
      qc.invalidateQueries({ queryKey: QK.activity });
    },
  });
}

export function useCreateCollection() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      title: string;
      description?: string | null;
      accent_color?: AccentColor;
      kind?: CollectionKind;
      notes?: string | null;
    }) => createCollection(input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: QK.collections });
      qc.invalidateQueries({ queryKey: QK.activity });
    },
  });
}

export function useUpdateCollection() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      patch,
    }: {
      id: string;
      patch: Partial<{ title: string; description: string | null; accent_color: AccentColor; is_featured: boolean; notes: string | null }>;
    }) => updateCollection(id, patch),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: QK.collections });
    },
  });
}

export function useDeleteCollection() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteCollection(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: QK.collections });
      qc.invalidateQueries({ queryKey: QK.resources });
    },
  });
}

export function useToggleCollectionResource() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ collectionId, resourceId, present }: { collectionId: string; resourceId: string; present: boolean }) =>
      present
        ? removeResourceFromCollection(collectionId, resourceId)
        : addResourceToCollection(collectionId, resourceId),
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: QK.collections });
      qc.invalidateQueries({ queryKey: QK.resources });
      qc.invalidateQueries({ queryKey: QK.resource(vars.resourceId) });
    },
  });
}

export function useCreateProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      title: string;
      description?: string | null;
      status?: ProjectStatus;
      accent_color?: AccentColor;
      repo_url?: string | null;
      notes?: string | null;
    }) => createProject(input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: QK.projects });
      qc.invalidateQueries({ queryKey: QK.activity });
    },
  });
}

export function useUpdateProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      patch,
    }: {
      id: string;
      patch: Partial<{
        title: string;
        description: string | null;
        status: ProjectStatus;
        accent_color: AccentColor;
        repo_url: string | null;
        notes: string | null;
      }>;
    }) => updateProject(id, patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: QK.projects }),
  });
}

export function useDeleteProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteProject(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: QK.projects }),
  });
}

export function useProjectTasksMutations() {
  const qc = useQueryClient();
  return {
    addTask: useMutation({
      mutationFn: (input: { project_id: string; title: string; task_type: TaskType }) =>
        createProjectTask(input),
      onSuccess: () => qc.invalidateQueries({ queryKey: QK.projects }),
    }),
    toggleTask: useMutation({
      mutationFn: ({ id, is_done, title }: { id: string; is_done: boolean; title: string }) =>
        toggleProjectTask(id, is_done, title),
      onSuccess: () => {
        qc.invalidateQueries({ queryKey: QK.projects });
        qc.invalidateQueries({ queryKey: QK.activity });
      },
    }),
    removeTask: useMutation({
      mutationFn: (id: string) => deleteProjectTask(id),
      onSuccess: () => qc.invalidateQueries({ queryKey: QK.projects }),
    }),
    toggleResource: useMutation({
      mutationFn: ({ projectId, resourceId, present }: { projectId: string; resourceId: string; present: boolean }) =>
        present
          ? unlinkResourceFromProject(projectId, resourceId)
          : linkResourceToProject(projectId, resourceId),
      onSuccess: () => qc.invalidateQueries({ queryKey: QK.projects }),
    }),
  };
}

export function useCreateNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: createNote,
    onSuccess: (_data, vars) => {
      const key = vars.resource_id
        ? `res:${vars.resource_id}`
        : vars.collection_id
          ? `col:${vars.collection_id}`
          : `proj:${vars.project_id}`;
      qc.invalidateQueries({ queryKey: QK.notes(key) });
      qc.invalidateQueries({ queryKey: QK.activity });
    },
  });
}

export function useDeleteNote(noteKey: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteNote(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: QK.notes(noteKey) }),
  });
}

export function useResourceReadme(resourceId: string | undefined) {
  const { user } = useAuth();
  return useQuery({
    queryKey: QK.readme(resourceId ?? ''),
    queryFn: () => fetchResourceReadme(resourceId!),
    enabled: Boolean(user && resourceId),
    staleTime: 10 * 60 * 1000,
  });
}

export function useSaveResourceReadme() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: upsertResourceReadme,
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: QK.readme(vars.resource_id) });
    },
  });
}

export function useResourceCategories(resourceId: string | undefined) {
  const { user } = useAuth();
  return useQuery({
    queryKey: QK.resourceCategories(resourceId ?? ''),
    queryFn: () => fetchResourceCategories(resourceId!),
    enabled: Boolean(user && resourceId),
  });
}

export function useSaveResourceCategories() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      resourceId,
      primaryCategoryId,
      secondaryCategoryIds,
      source,
    }: {
      resourceId: string;
      primaryCategoryId: string | null;
      secondaryCategoryIds: string[];
      source: 'auto' | 'user';
    }) => saveResourceCategories(resourceId, primaryCategoryId, secondaryCategoryIds, source),
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: QK.resourceCategories(vars.resourceId) });
      qc.invalidateQueries({ queryKey: QK.classification(vars.resourceId) });
      qc.invalidateQueries({ queryKey: QK.resource(vars.resourceId) });
      qc.invalidateQueries({ queryKey: QK.resources });
    },
  });
}

export function useResourceClassification(resourceId: string | undefined) {
  const { user } = useAuth();
  return useQuery({
    queryKey: QK.classification(resourceId ?? ''),
    queryFn: () => fetchResourceClassification(resourceId!),
    enabled: Boolean(user && resourceId),
  });
}

export function useSaveResourceClassification() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: upsertResourceClassification,
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: QK.classification(vars.resource_id) });
    },
  });
}

export function useResourceSourceContents(resourceId: string | undefined) {
  const { user } = useAuth();
  return useQuery({
    queryKey: QK.sourceContents(resourceId ?? ''),
    queryFn: () => fetchResourceSourceContents(resourceId!),
    enabled: Boolean(user && resourceId),
    staleTime: 10 * 60 * 1000,
  });
}

export function useSaveResourceSourceContent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: upsertResourceSourceContent,
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: QK.sourceContents(vars.resource_id) });
    },
  });
}
