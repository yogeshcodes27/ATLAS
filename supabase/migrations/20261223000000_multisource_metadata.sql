-- =============================================================================
-- DevAtlas Final Additive Migration: Multi-Source Discovery Support
-- File: supabase/migrations/20261223000000_multisource_metadata.sql
--
-- Tailored from live Supabase pre-flight snapshot (2026-12-21):
--   - Already live on public.resources: source_platform, external_id,
--     source_verified_at, 17-value resources_resource_type_check,
--     resources_source_platform_format_check, resources_external_id_nonempty_check,
--     idx_resources_user_source, uq_resources_user_source_external_id.
--   - Already live: public.resource_source_contents (anon revoked -> HTTP 401).
--   - Adds missing integrity pieces idempotently (and safely reproduces the
--     entire multi-source schema from scratch on a fresh database):
--       1. uq_resources_id_source_platform on public.resources (id, source_platform)
--       2. resource_source_contents_content_size_check (octet_length(content) <= 524288)
--       3. fk_resource_source_contents_resource_platform composite FK with
--          ON DELETE CASCADE ON UPDATE CASCADE
--
-- Untouched guarantees:
--   - Zero changes to public.resource_readmes (GitHub READMEs only)
--   - Zero changes to public.categories or public.resource_classifications
--   - Zero drops of existing resource rows, Auth, or RLS policies
--   - Transactional (all-or-nothing)
-- =============================================================================

begin;

-- 1. Verify prerequisites & validate existing resource_type values
do $$
declare
  v_resource_type_udt text;
  v_has_domain boolean;
  v_bad_types text;
begin
  if to_regclass('public.resources') is null then
    raise exception 'Prerequisite missing: public.resources table does not exist.';
  end if;

  select c.udt_name into v_resource_type_udt
  from information_schema.columns c
  where c.table_schema = 'public'
    and c.table_name = 'resources'
    and c.column_name = 'resource_type';

  if v_resource_type_udt is null then
    raise exception 'Column public.resources.resource_type does not exist.';
  end if;

  if v_resource_type_udt not in ('text', 'varchar', 'bpchar') then
    raise exception 'Unexpected data type (%) for public.resources.resource_type. Manual review required.', v_resource_type_udt;
  end if;

  select exists (
    select 1
    from information_schema.columns c
    where c.table_schema = 'public'
      and c.table_name = 'resources'
      and c.column_name = 'domain'
  ) into v_has_domain;

  if not v_has_domain then
    raise notice 'Column public.resources.domain not found; GitHub source_platform backfill will be skipped.';
  end if;

  select string_agg(quote_literal(distinct_val), ', ' order by distinct_val)
  into v_bad_types
  from (
    select distinct r.resource_type as distinct_val
    from public.resources r
    where r.resource_type not in (
      'repo', 'tool', 'ai_tool', 'mcp', 'skill', 'framework',
      'paper', 'docs', 'dataset', 'opensource', 'ui_design',
      'tutorial', 'article', 'model', 'space', 'discussion', 'other'
    )
  ) bad;

  if v_bad_types is not null then
    raise exception 'Migration aborted: existing rows contain unexpected resource_type value(s): %. Preserve/map these values first.', v_bad_types;
  end if;
end $$;

-- 2. Add source identity & freshness columns (idempotent; already live)
alter table public.resources
  add column if not exists source_platform text not null default 'web',
  add column if not exists external_id text,
  add column if not exists source_verified_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.resources'::regclass
      and conname = 'resources_source_platform_format_check'
  ) then
    alter table public.resources
      add constraint resources_source_platform_format_check
      check (source_platform ~ '^[a-z][a-z0-9_-]{0,31}$') not valid;
    alter table public.resources
      validate constraint resources_source_platform_format_check;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.resources'::regclass
      and conname = 'resources_external_id_nonempty_check'
  ) then
    alter table public.resources
      add constraint resources_external_id_nonempty_check
      check (external_id is null or length(btrim(external_id)) > 0) not valid;
    alter table public.resources
      validate constraint resources_external_id_nonempty_check;
  end if;
end $$;

-- 3. Conditional backfill of existing GitHub resources (no-op if already backfilled)
do $$
declare
  v_updated integer;
begin
  if exists (
    select 1
    from information_schema.columns c
    where c.table_schema = 'public'
      and c.table_name = 'resources'
      and c.column_name = 'domain'
  ) then
    update public.resources
    set source_platform = 'github'
    where source_platform = 'web'
      and lower(btrim(domain)) in ('github.com', 'www.github.com');

    get diagnostics v_updated = row_count;
    raise notice 'Backfilled % existing GitHub resource row(s) to source_platform = ''github''.', v_updated;
  end if;
end $$;

-- 4. Inspect resource_type CHECK constraint (skips cleanly on live 17-value DB)
do $$
declare
  v_attnum smallint;
  v_rec record;
  v_target_exists boolean := false;
  v_val text;
  v_new_values text[] := array[
    'repo', 'tool', 'ai_tool', 'mcp', 'skill', 'framework',
    'paper', 'docs', 'dataset', 'opensource', 'ui_design',
    'tutorial', 'article', 'model', 'space', 'discussion', 'other'
  ];
begin
  select attnum into v_attnum
  from pg_attribute
  where attrelid = 'public.resources'::regclass
    and attname = 'resource_type'
    and not attisdropped;

  for v_rec in
    select conname, conkey, pg_get_constraintdef(oid) as condef
    from pg_constraint
    where conrelid = 'public.resources'::regclass
      and contype = 'c'
      and v_attnum = any(conkey)
  loop
    raise notice 'Inspecting resource_type constraint: % => %', v_rec.conname, v_rec.condef;

    if v_rec.conname = 'resources_resource_type_check'
       and not exists (
         select 1
         from unnest(v_new_values) as req
         where v_rec.condef not like '%' || quote_literal(req) || '%'
       )
    then
      v_target_exists := true;
      raise notice 'resources_resource_type_check already covers all 17 target values; leaving untouched.';
      continue;
    end if;

    if array_length(v_rec.conkey, 1) = 1
       and v_rec.condef ~* '^CHECK\s*\(\(?\s*resource_type\s*=\s*ANY\s*\(\s*ARRAY\['
    then
      for v_val in
        select m[1]
        from regexp_matches(v_rec.condef, '''([^'']+)''(?:\s*::[a-z_ ]+)?', 'gi') as m
      loop
        if not (v_val = any(v_new_values)) then
          raise exception 'Migration aborted: existing constraint % permits value % which is missing from the new allow-list.', v_rec.conname, quote_literal(v_val);
        end if;
      end loop;

      raise notice 'Replacing allow-list constraint % with expanded resources_resource_type_check.', v_rec.conname;
      execute format('alter table public.resources drop constraint %I', v_rec.conname);
    else
      raise exception 'Migration aborted: found unexpected constraint % (%) on resource_type. Review manually before replacing.', v_rec.conname, v_rec.condef;
    end if;
  end loop;

  if not v_target_exists then
    alter table public.resources
      add constraint resources_resource_type_check
      check (
        resource_type in (
          'repo', 'tool', 'ai_tool', 'mcp', 'skill', 'framework',
          'paper', 'docs', 'dataset', 'opensource', 'ui_design',
          'tutorial', 'article', 'model', 'space', 'discussion', 'other'
        )
      ) not valid;

    alter table public.resources
      validate constraint resources_resource_type_check;
  end if;
end $$;

-- 5. Add UNIQUE (id, source_platform) on public.resources for composite FK target
--    Always satisfiable because id is already PRIMARY KEY.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.resources'::regclass
      and conname = 'uq_resources_id_source_platform'
  ) then
    alter table public.resources
      add constraint uq_resources_id_source_platform
      unique (id, source_platform);
    raise notice 'Added uq_resources_id_source_platform on public.resources (id, source_platform).';
  else
    raise notice 'uq_resources_id_source_platform already exists; skipping.';
  end if;
end $$;

-- 6. Check duplicate non-null identities, then ensure partial unique & source indexes
do $$
declare
  v_dup_count integer;
begin
  select count(*) into v_dup_count
  from (
    select user_id, source_platform, external_id
    from public.resources
    where external_id is not null
    group by user_id, source_platform, external_id
    having count(*) > 1
  ) dups;

  if v_dup_count > 0 then
    raise exception 'Migration aborted: found % duplicate (user_id, source_platform, external_id) group(s). Resolve duplicates before adding unique index.', v_dup_count;
  end if;
end $$;

create unique index if not exists uq_resources_user_source_external_id
  on public.resources (user_id, source_platform, external_id)
  where external_id is not null;

create index if not exists idx_resources_user_source
  on public.resources (user_id, source_platform);

-- 7. Dedicated table for non-README source contents
--    (public.resource_readmes stays strictly dedicated to GitHub READMEs!)
create table if not exists public.resource_source_contents (
  id              uuid primary key default gen_random_uuid(),
  resource_id     uuid not null,
  user_id         uuid not null default auth.uid() references auth.users(id) on delete cascade,
  source_platform text not null check (source_platform ~ '^[a-z][a-z0-9_-]{0,31}$'),
  content_kind    text not null check (
    content_kind in ('abstract', 'model_card', 'dataset_card', 'space_card', 'question_body', 'product_summary')
  ),
  format          text not null default 'plain' check (format in ('plain', 'markdown')),
  content         text not null,
  source_url      text check (source_url is null or source_url ~* '^https?://'),
  byte_size       integer not null default 0 check (byte_size >= 0),
  is_truncated    boolean not null default false,
  fetched_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint uq_resource_source_contents_kind unique (resource_id, content_kind),
  constraint resource_source_contents_content_size_check check (octet_length(content) <= 524288),
  constraint fk_resource_source_contents_resource_platform
    foreign key (resource_id, source_platform)
    references public.resources (id, source_platform)
    on delete cascade
    on update cascade
);

-- 8. Ensure 512 KB content limit & composite FK exist on already-created live table
do $$
declare
  v_oversized_count integer;
  v_mismatch_count integer;
begin
  -- 8a. 512 KB (524,288 UTF-8 bytes) hard cap on content
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.resource_source_contents'::regclass
      and conname = 'resource_source_contents_content_size_check'
  ) then
    select count(*) into v_oversized_count
    from public.resource_source_contents
    where octet_length(content) > 524288;

    if v_oversized_count > 0 then
      raise exception 'Migration aborted: % row(s) in resource_source_contents exceed 524,288 UTF-8 bytes. Truncate before adding check constraint.', v_oversized_count;
    end if;

    alter table public.resource_source_contents
      add constraint resource_source_contents_content_size_check
      check (octet_length(content) <= 524288) not valid;
    alter table public.resource_source_contents
      validate constraint resource_source_contents_content_size_check;
    raise notice 'Added resource_source_contents_content_size_check (<= 524,288 bytes).';
  else
    raise notice 'resource_source_contents_content_size_check already exists; skipping.';
  end if;

  -- 8b. Composite FK ensuring source_platform always matches parent public.resources
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.resource_source_contents'::regclass
      and conname = 'fk_resource_source_contents_resource_platform'
  ) then
    select count(*) into v_mismatch_count
    from public.resource_source_contents c
    left join public.resources r
      on r.id = c.resource_id
     and r.source_platform = c.source_platform
    where r.id is null;

    if v_mismatch_count > 0 then
      raise exception 'Migration aborted: % row(s) in resource_source_contents have a missing parent or mismatched source_platform. Reconcile rows before adding composite FK.', v_mismatch_count;
    end if;

    alter table public.resource_source_contents
      add constraint fk_resource_source_contents_resource_platform
      foreign key (resource_id, source_platform)
      references public.resources (id, source_platform)
      on delete cascade
      on update cascade
      not valid;
    alter table public.resource_source_contents
      validate constraint fk_resource_source_contents_resource_platform;
    raise notice 'Added fk_resource_source_contents_resource_platform (ON DELETE CASCADE ON UPDATE CASCADE).';
  else
    raise notice 'fk_resource_source_contents_resource_platform already exists; skipping.';
  end if;
end $$;

create index if not exists idx_resource_source_contents_user
  on public.resource_source_contents (user_id);

drop trigger if exists trg_resource_source_contents_updated_at on public.resource_source_contents;
create trigger trg_resource_source_contents_updated_at
  before update on public.resource_source_contents
  for each row execute function public.set_updated_at();

alter table public.resource_source_contents enable row level security;

revoke all on public.resource_source_contents from anon;
grant select, insert, update, delete on public.resource_source_contents to authenticated;

drop policy if exists "resource_source_contents_select_own" on public.resource_source_contents;
create policy "resource_source_contents_select_own" on public.resource_source_contents
  for select to authenticated
  using (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.resources r
      where r.id = resource_id and r.user_id = (select auth.uid())
    )
  );

drop policy if exists "resource_source_contents_insert_own" on public.resource_source_contents;
create policy "resource_source_contents_insert_own" on public.resource_source_contents
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.resources r
      where r.id = resource_id and r.user_id = (select auth.uid())
    )
  );

drop policy if exists "resource_source_contents_update_own" on public.resource_source_contents;
create policy "resource_source_contents_update_own" on public.resource_source_contents
  for update to authenticated
  using (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.resources r
      where r.id = resource_id and r.user_id = (select auth.uid())
    )
  )
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.resources r
      where r.id = resource_id and r.user_id = (select auth.uid())
    )
  );

drop policy if exists "resource_source_contents_delete_own" on public.resource_source_contents;
create policy "resource_source_contents_delete_own" on public.resource_source_contents
  for delete to authenticated
  using (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.resources r
      where r.id = resource_id and r.user_id = (select auth.uid())
    )
  );

notify pgrst, 'reload schema';

commit;
