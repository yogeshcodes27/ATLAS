-- DevAtlas Initial Schema & Row Level Security
-- Safe, idempotent-friendly migration for Supabase PostgreSQL

create extension if not exists "pgcrypto";

-- Helper: updated_at trigger
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- 1. Profiles
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique,
  display_name text,
  bio text,
  avatar_url text,
  motion_pref text not null default 'system' check (motion_pref in ('system', 'reduced', 'full')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- Auto-create profile on signup
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  fallback_name text;
  base_username text;
begin
  fallback_name := coalesce(
    new.raw_user_meta_data ->> 'display_name',
    split_part(coalesce(new.email, 'explorer'), '@', 1)
  );
  base_username := regexp_replace(lower(split_part(coalesce(new.email, 'dev'), '@', 1)), '[^a-z0-9_-]', '', 'g');
  if length(base_username) = 0 then
    base_username := 'dev';
  end if;

  insert into public.profiles (id, username, display_name)
  values (
    new.id,
    base_username || '-' || substr(replace(new.id::text, '-', ''), 1, 6),
    fallback_name
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 2. Categories
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  slug text not null,
  label text not null,
  accent_color text not null default 'primary' check (accent_color in ('primary', 'secondary', 'tomato', 'mustard')),
  created_at timestamptz not null default now()
);

create unique index if not exists idx_categories_owner_slug
  on public.categories (coalesce(user_id, '00000000-0000-0000-0000-000000000000'::uuid), slug);

-- Seed system categories (user_id is null)
insert into public.categories (user_id, slug, label, accent_color) values
  (null, 'repo',       'GitHub Repos',       'primary'),
  (null, 'tool',       'Developer Tools',    'mustard'),
  (null, 'ai_tool',    'AI & Assistants',    'tomato'),
  (null, 'mcp',        'MCP Servers',        'primary'),
  (null, 'skill',      'Agent Skills',       'mustard'),
  (null, 'framework',  'Frameworks & Libs',  'primary'),
  (null, 'paper',      'Research Papers',    'secondary'),
  (null, 'docs',       'Documentation',      'secondary'),
  (null, 'dataset',    'Datasets',           'secondary'),
  (null, 'opensource', 'Open Source',        'primary'),
  (null, 'ui_design',  'UI & Design',        'tomato'),
  (null, 'tutorial',   'Tutorials',          'mustard')
on conflict do nothing;

-- 3. Resources (The Stash)
create table if not exists public.resources (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  url text not null,
  normalized_url text not null,
  domain text not null,
  title text not null,
  description text,
  resource_type text not null default 'other' check (
    resource_type in (
      'repo','tool','ai_tool','mcp','skill','framework',
      'paper','docs','dataset','opensource','ui_design',
      'tutorial','article','other'
    )
  ),
  category_id uuid references public.categories(id) on delete set null,
  status text not null default 'inbox' check (
    status in ('inbox','evaluating','active','reading','finished','archived')
  ),
  is_pinned boolean not null default false,
  is_bookmarked boolean not null default false,
  spark_rating smallint check (spark_rating between 1 and 5),
  next_experiment text,
  next_experiment_done boolean not null default false,
  source_metadata jsonb not null default '{}'::jsonb,
  last_opened_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_resources_user_normalized_url unique (user_id, normalized_url)
);

create index if not exists idx_resources_user_created on public.resources (user_id, created_at desc);
create index if not exists idx_resources_user_status on public.resources (user_id, status);
create index if not exists idx_resources_user_type on public.resources (user_id, resource_type);
create index if not exists idx_resources_user_pinned on public.resources (user_id, is_pinned) where is_pinned = true;
create index if not exists idx_resources_user_opened on public.resources (user_id, last_opened_at desc nulls last);
create index if not exists idx_resources_search on public.resources using gin (
  to_tsvector('english', coalesce(title, '') || ' ' || coalesce(description, '') || ' ' || coalesce(domain, ''))
);

drop trigger if exists trg_resources_updated_at on public.resources;
create trigger trg_resources_updated_at
  before update on public.resources
  for each row execute function public.set_updated_at();

-- 4. Tags & Resource Tags
create table if not exists public.tags (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now(),
  constraint uq_tags_user_name unique (user_id, name)
);

create table if not exists public.resource_tags (
  resource_id uuid not null references public.resources(id) on delete cascade,
  tag_id uuid not null references public.tags(id) on delete cascade,
  primary key (resource_id, tag_id)
);

create index if not exists idx_resource_tags_tag on public.resource_tags (tag_id);

-- 5. Collections (Rabbit Holes & Reading Lists)
create table if not exists public.collections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null,
  description text,
  accent_color text not null default 'primary' check (accent_color in ('primary', 'secondary', 'tomato', 'mustard')),
  kind text not null default 'collection' check (kind in ('collection', 'reading_list')),
  is_featured boolean not null default false,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_collections_user_updated on public.collections (user_id, updated_at desc);

drop trigger if exists trg_collections_updated_at on public.collections;
create trigger trg_collections_updated_at
  before update on public.collections
  for each row execute function public.set_updated_at();

create table if not exists public.collection_resources (
  collection_id uuid not null references public.collections(id) on delete cascade,
  resource_id uuid not null references public.resources(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (collection_id, resource_id)
);

create index if not exists idx_collection_resources_res on public.collection_resources (resource_id);

-- 6. Projects (The Workshop)
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null,
  description text,
  status text not null default 'idea' check (status in ('idea', 'active', 'paused', 'completed', 'archived')),
  accent_color text not null default 'primary' check (accent_color in ('primary', 'secondary', 'tomato', 'mustard')),
  repo_url text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_projects_user_updated on public.projects (user_id, updated_at desc);

drop trigger if exists trg_projects_updated_at on public.projects;
create trigger trg_projects_updated_at
  before update on public.projects
  for each row execute function public.set_updated_at();

create table if not exists public.project_tasks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null,
  task_type text not null default 'task' check (task_type in ('task', 'experiment', 'learning')),
  is_done boolean not null default false,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_project_tasks_project on public.project_tasks (project_id, position, created_at);

drop trigger if exists trg_project_tasks_updated_at on public.project_tasks;
create trigger trg_project_tasks_updated_at
  before update on public.project_tasks
  for each row execute function public.set_updated_at();

create table if not exists public.project_resources (
  project_id uuid not null references public.projects(id) on delete cascade,
  resource_id uuid not null references public.resources(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (project_id, resource_id)
);

create index if not exists idx_project_resources_res on public.project_resources (resource_id);

-- 7. Field Notes & Marginalia
create table if not exists public.notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  resource_id uuid references public.resources(id) on delete cascade,
  collection_id uuid references public.collections(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  label text,
  content text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_notes_single_target check (num_nonnulls(resource_id, collection_id, project_id) = 1)
);

create index if not exists idx_notes_resource on public.notes (resource_id, created_at desc) where resource_id is not null;
create index if not exists idx_notes_collection on public.notes (collection_id, created_at desc) where collection_id is not null;
create index if not exists idx_notes_project on public.notes (project_id, created_at desc) where project_id is not null;

drop trigger if exists trg_notes_updated_at on public.notes;
create trigger trg_notes_updated_at
  before update on public.notes
  for each row execute function public.set_updated_at();

-- 8. Activity Logs (Recent Desk Log)
create table if not exists public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  action text not null,
  entity_type text not null check (entity_type in ('resource', 'collection', 'project', 'note', 'task')),
  entity_id uuid,
  entity_title text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_activity_user_created on public.activity_logs (user_id, created_at desc);

-- 9. Feedback
create table if not exists public.feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  topic text not null check (topic in ('bug', 'idea', 'question', 'other')),
  message text not null,
  created_at timestamptz not null default now()
);

-- =============================================================================
-- ROW LEVEL SECURITY
-- =============================================================================

alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.resources enable row level security;
alter table public.tags enable row level security;
alter table public.resource_tags enable row level security;
alter table public.collections enable row level security;
alter table public.collection_resources enable row level security;
alter table public.projects enable row level security;
alter table public.project_tasks enable row level security;
alter table public.project_resources enable row level security;
alter table public.notes enable row level security;
alter table public.activity_logs enable row level security;
alter table public.feedback enable row level security;

-- Profiles
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles for select using (auth.uid() = id);
drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles for insert with check (auth.uid() = id);
drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);

-- Categories (system categories visible to all authenticated users; custom ones owned)
drop policy if exists "categories_select" on public.categories;
create policy "categories_select" on public.categories for select using (user_id is null or auth.uid() = user_id);
drop policy if exists "categories_insert_own" on public.categories;
create policy "categories_insert_own" on public.categories for insert with check (auth.uid() = user_id);
drop policy if exists "categories_update_own" on public.categories;
create policy "categories_update_own" on public.categories for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "categories_delete_own" on public.categories;
create policy "categories_delete_own" on public.categories for delete using (auth.uid() = user_id);

-- Resources
drop policy if exists "resources_all_own" on public.resources;
create policy "resources_all_own" on public.resources for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Tags
drop policy if exists "tags_all_own" on public.tags;
create policy "tags_all_own" on public.tags for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Resource Tags (verify ownership of both sides)
drop policy if exists "resource_tags_select_own" on public.resource_tags;
create policy "resource_tags_select_own" on public.resource_tags for select
  using (
    exists (select 1 from public.resources r where r.id = resource_id and r.user_id = auth.uid())
    and exists (select 1 from public.tags t where t.id = tag_id and t.user_id = auth.uid())
  );
drop policy if exists "resource_tags_insert_own" on public.resource_tags;
create policy "resource_tags_insert_own" on public.resource_tags for insert
  with check (
    exists (select 1 from public.resources r where r.id = resource_id and r.user_id = auth.uid())
    and exists (select 1 from public.tags t where t.id = tag_id and t.user_id = auth.uid())
  );
drop policy if exists "resource_tags_delete_own" on public.resource_tags;
create policy "resource_tags_delete_own" on public.resource_tags for delete
  using (
    exists (select 1 from public.resources r where r.id = resource_id and r.user_id = auth.uid())
  );

-- Collections
drop policy if exists "collections_all_own" on public.collections;
create policy "collections_all_own" on public.collections for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Collection Resources (verify ownership of both sides)
drop policy if exists "collection_resources_select_own" on public.collection_resources;
create policy "collection_resources_select_own" on public.collection_resources for select
  using (
    exists (select 1 from public.collections c where c.id = collection_id and c.user_id = auth.uid())
    and exists (select 1 from public.resources r where r.id = resource_id and r.user_id = auth.uid())
  );
drop policy if exists "collection_resources_insert_own" on public.collection_resources;
create policy "collection_resources_insert_own" on public.collection_resources for insert
  with check (
    exists (select 1 from public.collections c where c.id = collection_id and c.user_id = auth.uid())
    and exists (select 1 from public.resources r where r.id = resource_id and r.user_id = auth.uid())
  );
drop policy if exists "collection_resources_delete_own" on public.collection_resources;
create policy "collection_resources_delete_own" on public.collection_resources for delete
  using (
    exists (select 1 from public.collections c where c.id = collection_id and c.user_id = auth.uid())
  );

-- Projects
drop policy if exists "projects_all_own" on public.projects;
create policy "projects_all_own" on public.projects for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Project Tasks
drop policy if exists "project_tasks_all_own" on public.project_tasks;
create policy "project_tasks_all_own" on public.project_tasks for all
  using (
    auth.uid() = user_id
    and exists (select 1 from public.projects p where p.id = project_id and p.user_id = auth.uid())
  )
  with check (
    auth.uid() = user_id
    and exists (select 1 from public.projects p where p.id = project_id and p.user_id = auth.uid())
  );

-- Project Resources
drop policy if exists "project_resources_select_own" on public.project_resources;
create policy "project_resources_select_own" on public.project_resources for select
  using (
    exists (select 1 from public.projects p where p.id = project_id and p.user_id = auth.uid())
    and exists (select 1 from public.resources r where r.id = resource_id and r.user_id = auth.uid())
  );
drop policy if exists "project_resources_insert_own" on public.project_resources;
create policy "project_resources_insert_own" on public.project_resources for insert
  with check (
    exists (select 1 from public.projects p where p.id = project_id and p.user_id = auth.uid())
    and exists (select 1 from public.resources r where r.id = resource_id and r.user_id = auth.uid())
  );
drop policy if exists "project_resources_delete_own" on public.project_resources;
create policy "project_resources_delete_own" on public.project_resources for delete
  using (
    exists (select 1 from public.projects p where p.id = project_id and p.user_id = auth.uid())
  );

-- Notes
drop policy if exists "notes_all_own" on public.notes;
create policy "notes_all_own" on public.notes for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Activity Logs
drop policy if exists "activity_logs_all_own" on public.activity_logs;
create policy "activity_logs_all_own" on public.activity_logs for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Feedback
drop policy if exists "feedback_select_own" on public.feedback;
create policy "feedback_select_own" on public.feedback for select using (auth.uid() = user_id);
drop policy if exists "feedback_insert_own" on public.feedback;
create policy "feedback_insert_own" on public.feedback for insert with check (auth.uid() = user_id);
