-- DevAtlas Additive Migration: README Caching, Multi-Label Categories & Auto-Classification
-- Non-destructive: preserves all existing tables, rows, enums, routes, and RLS policies.
-- Run once in Supabase Dashboard -> SQL Editor.

-- ---------------------------------------------------------------------------
-- 1. public.resource_readmes (1:1 cache separated from core resources table)
-- ---------------------------------------------------------------------------
create table if not exists public.resource_readmes (
  resource_id    uuid primary key references public.resources(id) on delete cascade,
  user_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  content        text,
  source_url     text,
  html_url       text,
  sha            text,
  default_branch text,
  byte_size      integer not null default 0 check (byte_size >= 0),
  is_truncated   boolean not null default false,
  status         text not null check (status in ('available', 'missing', 'error')),
  error_message  text,
  fetched_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index if not exists idx_resource_readmes_user on public.resource_readmes (user_id);

drop trigger if exists trg_resource_readmes_updated_at on public.resource_readmes;
create trigger trg_resource_readmes_updated_at
  before update on public.resource_readmes
  for each row execute function public.set_updated_at();

alter table public.resource_readmes enable row level security;

drop policy if exists "resource_readmes_select_own" on public.resource_readmes;
create policy "resource_readmes_select_own" on public.resource_readmes for select
  using (
    auth.uid() = user_id
    and exists (
      select 1 from public.resources r
      where r.id = resource_id and r.user_id = auth.uid()
    )
  );

drop policy if exists "resource_readmes_insert_own" on public.resource_readmes;
create policy "resource_readmes_insert_own" on public.resource_readmes for insert
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.resources r
      where r.id = resource_id and r.user_id = auth.uid()
    )
  );

drop policy if exists "resource_readmes_update_own" on public.resource_readmes;
create policy "resource_readmes_update_own" on public.resource_readmes for update
  using (
    auth.uid() = user_id
    and exists (
      select 1 from public.resources r
      where r.id = resource_id and r.user_id = auth.uid()
    )
  )
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.resources r
      where r.id = resource_id and r.user_id = auth.uid()
    )
  );

drop policy if exists "resource_readmes_delete_own" on public.resource_readmes;
create policy "resource_readmes_delete_own" on public.resource_readmes for delete
  using (
    auth.uid() = user_id
    and exists (
      select 1 from public.resources r
      where r.id = resource_id and r.user_id = auth.uid()
    )
  );

-- ---------------------------------------------------------------------------
-- 2. public.resource_categories (multi-label categories with single primary)
-- ---------------------------------------------------------------------------
create table if not exists public.resource_categories (
  resource_id  uuid not null references public.resources(id) on delete cascade,
  category_id  uuid not null references public.categories(id) on delete cascade,
  is_primary   boolean not null default false,
  source       text not null default 'user' check (source in ('auto', 'user')),
  created_at   timestamptz not null default now(),
  primary key (resource_id, category_id)
);

create index if not exists idx_resource_categories_cat on public.resource_categories (category_id);

-- Enforce AT MOST ONE primary category per resource
create unique index if not exists idx_resource_categories_single_primary
  on public.resource_categories (resource_id)
  where is_primary = true;

-- Keep public.resources.category_id synchronized with the primary category
create or replace function public.sync_resource_primary_category()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  target_resource_id uuid;
  primary_cat_id uuid;
begin
  target_resource_id := coalesce(new.resource_id, old.resource_id);

  select rc.category_id into primary_cat_id
  from public.resource_categories rc
  where rc.resource_id = target_resource_id and rc.is_primary = true
  limit 1;

  update public.resources
  set category_id = primary_cat_id
  where id = target_resource_id
    and category_id is distinct from primary_cat_id;

  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_sync_resource_primary_category on public.resource_categories;
create trigger trg_sync_resource_primary_category
  after insert or update or delete on public.resource_categories
  for each row execute function public.sync_resource_primary_category();

alter table public.resource_categories enable row level security;

drop policy if exists "resource_categories_select_own" on public.resource_categories;
create policy "resource_categories_select_own" on public.resource_categories for select
  using (
    exists (
      select 1 from public.resources r
      where r.id = resource_id and r.user_id = auth.uid()
    )
    and exists (
      select 1 from public.categories c
      where c.id = category_id and (c.user_id is null or c.user_id = auth.uid())
    )
  );

drop policy if exists "resource_categories_insert_own" on public.resource_categories;
create policy "resource_categories_insert_own" on public.resource_categories for insert
  with check (
    exists (
      select 1 from public.resources r
      where r.id = resource_id and r.user_id = auth.uid()
    )
    and exists (
      select 1 from public.categories c
      where c.id = category_id and (c.user_id is null or c.user_id = auth.uid())
    )
  );

drop policy if exists "resource_categories_update_own" on public.resource_categories;
create policy "resource_categories_update_own" on public.resource_categories for update
  using (
    exists (
      select 1 from public.resources r
      where r.id = resource_id and r.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.resources r
      where r.id = resource_id and r.user_id = auth.uid()
    )
    and exists (
      select 1 from public.categories c
      where c.id = category_id and (c.user_id is null or c.user_id = auth.uid())
    )
  );

drop policy if exists "resource_categories_delete_own" on public.resource_categories;
create policy "resource_categories_delete_own" on public.resource_categories for delete
  using (
    exists (
      select 1 from public.resources r
      where r.id = resource_id and r.user_id = auth.uid()
    )
  );

-- ---------------------------------------------------------------------------
-- 3. public.resource_classifications (separate from resources.status)
-- Note: confidence is a deterministic heuristic score (0.00 to 1.00).
-- ---------------------------------------------------------------------------
create table if not exists public.resource_classifications (
  resource_id               uuid primary key references public.resources(id) on delete cascade,
  user_id                   uuid not null default auth.uid() references auth.users(id) on delete cascade,
  primary_category_slug     text,
  secondary_category_slugs  text[] not null default '{}',
  suggested_tags            text[] not null default '{}',
  explanation               text,
  confidence                numeric(3,2) check (confidence between 0 and 1),
  source_signals            jsonb not null default '{}'::jsonb,
  is_user_override          boolean not null default false,
  analyzed_at               timestamptz not null default now(),
  updated_at                timestamptz not null default now()
);

create index if not exists idx_resource_classifications_user on public.resource_classifications (user_id);

drop trigger if exists trg_resource_classifications_updated_at on public.resource_classifications;
create trigger trg_resource_classifications_updated_at
  before update on public.resource_classifications
  for each row execute function public.set_updated_at();

alter table public.resource_classifications enable row level security;

drop policy if exists "resource_classifications_select_own" on public.resource_classifications;
create policy "resource_classifications_select_own" on public.resource_classifications for select
  using (
    auth.uid() = user_id
    and exists (
      select 1 from public.resources r
      where r.id = resource_id and r.user_id = auth.uid()
    )
  );

drop policy if exists "resource_classifications_insert_own" on public.resource_classifications;
create policy "resource_classifications_insert_own" on public.resource_classifications for insert
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.resources r
      where r.id = resource_id and r.user_id = auth.uid()
    )
  );

drop policy if exists "resource_classifications_update_own" on public.resource_classifications;
create policy "resource_classifications_update_own" on public.resource_classifications for update
  using (
    auth.uid() = user_id
    and exists (
      select 1 from public.resources r
      where r.id = resource_id and r.user_id = auth.uid()
    )
  )
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.resources r
      where r.id = resource_id and r.user_id = auth.uid()
    )
  );

drop policy if exists "resource_classifications_delete_own" on public.resource_classifications;
create policy "resource_classifications_delete_own" on public.resource_classifications for delete
  using (
    auth.uid() = user_id
    and exists (
      select 1 from public.resources r
      where r.id = resource_id and r.user_id = auth.uid()
    )
  );

-- Safe backfill: mirror any existing resources.category_id into resource_categories
-- without touching or deleting any existing row.
insert into public.resource_categories (resource_id, category_id, is_primary, source)
select id, category_id, true, 'user'
from public.resources
where category_id is not null
on conflict do nothing;
