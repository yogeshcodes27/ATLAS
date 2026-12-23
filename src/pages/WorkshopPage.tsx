import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ExternalLink, Link2, Plus, Trash2, Wrench } from 'lucide-react';
import {
  useCreateProject,
  useDeleteProject,
  useProjects,
  useProjectTasksMutations,
  useResources,
  useUpdateProject,
} from '@/hooks/useDevAtlasData';
import { ACCENT_BADGE_CLASS, PROJECT_STATUSES, getProjectStatusMeta } from '@/lib/constants';
import { navOrigin } from '@/lib/navigation';
import { useToast } from '@/context/ToastContext';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { CardSkeleton } from '@/components/common/BrandedLoader';
import { EmptyState } from '@/components/common/EmptyState';
import type { AccentColor, Project, ProjectStatus, TaskType } from '@/types/database';

export function WorkshopPage() {
  const { showToast } = useToast();
  const { data: projects = [], isLoading } = useProjects();
  const { data: resources = [] } = useResources();
  const createProject = useCreateProject();
  const updateProject = useUpdateProject();
  const deleteProject = useDeleteProject();
  const { addTask, toggleTask, removeTask, toggleResource } = useProjectTasksMutations();

  const [creatorOpen, setCreatorOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [repoUrl, setRepoUrl] = useState('');
  const [accent, setAccent] = useState<AccentColor>('tomato');
  const [taskDrafts, setTaskDrafts] = useState<Record<string, { title: string; type: TaskType }>>({});
  const [deleteTarget, setDeleteTarget] = useState<Project | null>(null);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    try {
      await createProject.mutateAsync({
        title: title.trim(),
        description: description.trim() || null,
        repo_url: repoUrl.trim() || null,
        accent_color: accent,
        status: 'active',
      });
      setTitle('');
      setDescription('');
      setRepoUrl('');
      setCreatorOpen(false);
      showToast('Project opened on the bench!');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not create project.', 'error');
    }
  };

  const handleAddTask = async (e: FormEvent, projectId: string) => {
    e.preventDefault();
    const draft = taskDrafts[projectId];
    if (!draft?.title?.trim()) return;
    try {
      await addTask.mutateAsync({
        project_id: projectId,
        title: draft.title.trim(),
        task_type: draft.type || 'task',
      });
      setTaskDrafts((prev) => ({
        ...prev,
        [projectId]: { title: '', type: draft.type || 'task' },
      }));
    } catch {
      showToast('Could not add task.', 'error');
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-outline pb-5">
        <div className="flex flex-col gap-1">
          <span className="font-mono text-mono-xs uppercase text-tomato tracking-wider">
            PROJECTS // TASKS &amp; WORK
          </span>
          <h1 className="font-display text-headline-serif sm:text-display-editorial text-on-background">
            Projects &amp; active work.
          </h1>
        </div>
        <button
          type="button"
          onClick={() => setCreatorOpen((v) => !v)}
          className="btn-tactile inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-tomato text-on-tomato ink-shadow-sm font-label text-label-md shrink-0"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>New Project</span>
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
              className="bg-surface border border-outline rounded-md p-5 ink-shadow flex flex-col gap-3"
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <label htmlFor="proj-title" className="font-label text-label-md">
                    Project Name
                  </label>
                  <input
                    id="proj-title"
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g., Local MCP SQLite Bridge"
                    className="rounded-xs border border-outline bg-background/70 px-3 py-2 font-body text-body-sm"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor="proj-repo" className="font-label text-label-md">
                    Repository URL (optional)
                  </label>
                  <input
                    id="proj-repo"
                    type="url"
                    value={repoUrl}
                    onChange={(e) => setRepoUrl(e.target.value)}
                    placeholder="https://github.com/..."
                    className="rounded-xs border border-outline bg-background/70 px-3 py-2 font-mono text-mono-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                <div className="md:col-span-8 flex flex-col gap-1">
                  <label htmlFor="proj-desc" className="font-label text-label-md">
                    Goal / Notes
                  </label>
                  <input
                    id="proj-desc"
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="What are you building or testing?"
                    className="rounded-xs border border-outline bg-background/70 px-3 py-2 font-body text-body-sm"
                  />
                </div>
                <div className="md:col-span-2 flex flex-col gap-1">
                  <label htmlFor="proj-accent" className="font-label text-label-md">
                    Color
                  </label>
                  <select
                    id="proj-accent"
                    value={accent}
                    onChange={(e) => setAccent(e.target.value as AccentColor)}
                    className="rounded-xs border border-outline bg-background/70 px-2.5 py-2 font-body text-body-sm"
                  >
                    <option value="tomato">Tomato</option>
                    <option value="primary">Green</option>
                    <option value="mustard">Mustard</option>
                    <option value="secondary">Blue</option>
                  </select>
                </div>
                <div className="md:col-span-2">
                  <button
                    type="submit"
                    disabled={createProject.isPending}
                    className="btn-tactile w-full px-4 py-2 rounded-xs bg-primary text-on-primary ink-shadow-sm font-label text-label-md"
                  >
                    Create
                  </button>
                </div>
              </div>
            </form>
          </motion.section>
        )}
      </AnimatePresence>

      {isLoading ? (
        <CardSkeleton count={2} />
      ) : projects.length === 0 ? (
        <EmptyState
          icon={<Wrench className="w-6 h-6" aria-hidden="true" />}
          title="No projects yet"
          description="Create a project to track tasks, progress, and linked resources from your Library."
          action={
            <button
              type="button"
              onClick={() => setCreatorOpen(true)}
              className="btn-tactile px-4 py-2 rounded-full bg-tomato text-on-tomato ink-shadow-sm font-label text-label-md"
            >
              + New Project
            </button>
          }
        />
      ) : (
        <div className="flex flex-col gap-5">
          {projects.map((proj, pIdx) => {
            const tasks = proj.tasks ?? [];
            const doneCount = tasks.filter((t) => t.is_done).length;
            const pct = tasks.length > 0 ? Math.round((doneCount / tasks.length) * 100) : 0;
            const statusMeta = getProjectStatusMeta(proj.status);
            const draft = taskDrafts[proj.id] ?? { title: '', type: 'task' as TaskType };
            const linkedIds = proj.resource_ids ?? [];
            const linkedResources = resources.filter((r) => linkedIds.includes(r.id));

            return (
              <motion.article
                key={proj.id}
                layout
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                className="bg-surface border border-outline rounded-md overflow-hidden ink-shadow flex flex-col"
              >
                <div className="px-5 py-2.5 blueprint-strip border-b border-outline/80 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2.5 py-0.5 rounded-full font-mono text-[10.5px] font-medium ${ACCENT_BADGE_CLASS[proj.accent_color]}`}
                    >
                      Project #{String(pIdx + 1).padStart(2, '0')}
                    </span>
                    <span className={`px-2.5 py-0.5 rounded-full border font-mono text-mono-xs ${statusMeta.chipClass}`}>
                      {statusMeta.label}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-on-surface-muted bg-surface/90 px-2 py-0.5 rounded-full tabular-nums">
                    {pct}% complete
                  </span>
                </div>

                <div className="p-5 flex flex-col gap-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="min-w-0 flex flex-col gap-1">
                    <h2 className="font-display text-headline-serif text-on-surface">
                      {proj.title}
                    </h2>
                    {proj.description && (
                      <p className="font-body text-body-sm text-on-surface-muted">
                        {proj.description}
                      </p>
                    )}
                    {proj.repo_url && (
                      <a
                        href={proj.repo_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-mono-xs text-secondary hover:underline"
                      >
                        <span>{proj.repo_url}</span>
                        <ExternalLink className="w-3 h-3" aria-hidden="true" />
                      </a>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <select
                      aria-label={`Status for ${proj.title}`}
                      value={proj.status}
                      onChange={(e) =>
                        updateProject.mutate({
                          id: proj.id,
                          patch: { status: e.target.value as ProjectStatus },
                        })
                      }
                      className="rounded-xs border border-outline-strong bg-background px-2 py-1 font-mono text-mono-xs"
                    >
                      {PROJECT_STATUSES.map((s) => (
                        <option key={s.value} value={s.value}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(proj)}
                      aria-label={`Delete ${proj.title}`}
                      className="p-1.5 rounded-xs border border-outline-strong bg-tomato-container text-on-tomato-container hover:bg-tomato hover:text-on-tomato"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {/* Animated Progress Bar */}
                <div className="flex flex-col gap-1">
                  <div className="flex justify-between font-mono text-mono-xs text-on-surface-muted tabular-nums">
                    <span>Implementation &amp; Experiment Queue</span>
                    <span>
                      {doneCount} / {tasks.length} done ({pct}%)
                    </span>
                  </div>
                  <div className="h-2.5 bg-surface-muted border border-outline-strong rounded-xs overflow-hidden">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${pct}%` }}
                      transition={{ duration: 0.35, ease: [0.2, 0, 0, 1] }}
                      className="h-full bg-primary"
                    />
                  </div>
                </div>

                {/* Tasks List */}
                <div className="flex flex-col gap-2">
                  {tasks.map((task) => (
                    <div
                      key={task.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-xs bg-background border border-outline"
                    >
                      <label className="flex items-center gap-2.5 flex-1 min-w-0 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={task.is_done}
                          onChange={() =>
                            toggleTask.mutate({
                              id: task.id,
                              is_done: !task.is_done,
                              title: task.title,
                            })
                          }
                          className="rounded-xs border-outline-strong text-primary focus:ring-primary shrink-0"
                        />
                        <span
                          className={`font-body text-body-sm truncate ${
                            task.is_done ? 'line-through text-on-surface-muted' : 'text-on-surface'
                          }`}
                        >
                          {task.title}
                        </span>
                      </label>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="px-1.5 py-0.5 rounded-xs bg-surface-muted border border-outline font-mono text-[10px] uppercase">
                          {task.task_type}
                        </span>
                        <button
                          type="button"
                          onClick={() => removeTask.mutate(task.id)}
                          aria-label={`Remove ${task.title}`}
                          className="text-on-surface-muted hover:text-tomato"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))}

                  <form
                    onSubmit={(e) => handleAddTask(e, proj.id)}
                    className="flex flex-col sm:flex-row gap-2 pt-1"
                  >
                    <input
                      type="text"
                      value={draft.title}
                      onChange={(e) =>
                        setTaskDrafts((prev) => ({
                          ...prev,
                          [proj.id]: { ...draft, title: e.target.value },
                        }))
                      }
                      placeholder="Add task, experiment, or learning item..."
                      className="flex-1 rounded-xs border border-outline-strong bg-background px-3 py-1.5 font-body text-body-sm"
                    />
                    <select
                      value={draft.type}
                      onChange={(e) =>
                        setTaskDrafts((prev) => ({
                          ...prev,
                          [proj.id]: { ...draft, type: e.target.value as TaskType },
                        }))
                      }
                      className="rounded-xs border border-outline-strong bg-background px-2 py-1.5 font-mono text-mono-xs"
                    >
                      <option value="task">Task</option>
                      <option value="experiment">Experiment</option>
                      <option value="learning">Learning</option>
                    </select>
                    <button
                      type="submit"
                      className="px-3 py-1.5 rounded-xs bg-primary text-on-primary border border-outline-strong font-mono text-mono-xs shrink-0"
                    >
                      + Add
                    </button>
                  </form>
                </div>

                {/* Linked Resources */}
                {resources.length > 0 && (
                  <div className="pt-3 border-t border-outline flex flex-col gap-2">
                    <div className="flex items-center gap-1.5 font-mono text-mono-xs uppercase text-on-surface-muted">
                      <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Linked References ({linkedResources.length})</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {linkedResources.map((r) => (
                        <div
                          key={r.id}
                          className="inline-flex items-center gap-1.5 px-2 py-1 rounded-xs bg-primary-container border border-outline-strong font-mono text-mono-xs"
                        >
                          <Link
                            to={`/library/${r.id}`}
                            state={navOrigin('/projects', 'Projects')}
                            className="hover:underline"
                          >
                            {r.title}
                          </Link>
                          <button
                            type="button"
                            onClick={() => {
                              toggleResource.mutate({
                                projectId: proj.id,
                                resourceId: r.id,
                                present: true,
                              });
                              showToast(`Unlinked "${r.title}"`, 'info', {
                                label: 'Undo',
                                onClick: () =>
                                  toggleResource.mutate({
                                    projectId: proj.id,
                                    resourceId: r.id,
                                    present: false,
                                  }),
                              });
                            }}
                            aria-label={`Unlink ${r.title}`}
                            className="text-on-surface-muted hover:text-tomato"
                          >
                            ×
                          </button>
                        </div>
                      ))}
                      <select
                        aria-label={`Link resource to ${proj.title}`}
                        defaultValue=""
                        onChange={(e) => {
                          if (!e.target.value) return;
                          toggleResource.mutate({
                            projectId: proj.id,
                            resourceId: e.target.value,
                            present: false,
                          });
                          e.target.value = '';
                        }}
                        className="rounded-xs border border-outline-strong bg-surface-muted px-2 py-0.5 font-mono text-mono-xs"
                      >
                        <option value="">+ Link from Library...</option>
                        {resources
                          .filter((r) => !linkedIds.includes(r.id))
                          .map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.title}
                            </option>
                          ))}
                      </select>
                    </div>
                  </div>
                )}
                </div>
              </motion.article>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete project?"
        message={`"${deleteTarget?.title}" and its checklist tasks will be deleted permanently.`}
        confirmLabel="Delete project"
        busy={deleteProject.isPending}
        onConfirm={async () => {
          if (!deleteTarget) return;
          await deleteProject.mutateAsync(deleteTarget.id);
          setDeleteTarget(null);
          showToast('Project removed.', 'info');
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
