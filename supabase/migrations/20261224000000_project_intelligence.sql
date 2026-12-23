-- =============================================================================
-- DevAtlas Phase 1 Additive Migration (Final Revision): Project Intelligence
-- File: supabase/migrations/20261224000000_project_intelligence.sql
--
-- DRAFT ONLY — DO NOT EXECUTE WITHOUT EXPLICIT USER APPROVAL.
-- Rollback SQL is intentionally NOT placed in supabase/migrations/ so CLI
-- migration runners can never execute it automatically.
--
-- Safety & Design Guarantees:
--   1. Fail-fast aborts if prerequisites are missing (exact 0-arg trigger
--      signature public.set_updated_at() returns trigger) OR if ANY of the 4
--      target tables or 4 helper functions already exist.
--   2. Zero DROP TABLE / DROP TRIGGER / DROP POLICY / ALTER TABLE / REPLACE
--      against any existing DevAtlas database object or row.
--   3. Single-execution, transactional (all-or-nothing inside BEGIN / COMMIT).
--   4. Dual defense on UPDATE registry references: both UPDATE RLS policies
--      (user_tool_states_update_own, pi_recs_update_own) AND a BEFORE UPDATE
--      trigger guard prevent reassigning ecosystem_tool_id to an inactive
--      tool while allowing edits on rows referencing a subsequently retired
--      entry.
--   5. Syntactic URL validation via public.is_valid_http_url(text) supporting
--      valid root URLs with query strings and fragments while rejecting unsafe
--      schemes, whitespace/control chars, credentials/userinfo, invalid ports,
--      bare hosts/localhost, numeric TLDs/IPs, and >2048 chars.
--      NOTE: This is syntactic validation ONLY — NOT complete SSRF protection.
--      Server-side fetchers must also resolve DNS and reject private, loopback,
--      link-local, and reserved IPs, revalidate every redirect target, and
--      enforce timeouts and response-size limits (plus app-level new URL()).
--   6. Expanded 9-bucket taxonomy ('agent', 'mcp', 'skill', 'framework',
--      'library', 'tool', 'dataset', 'paper', 'docs') aligned identically
--      across ecosystem_tools and project_intelligence_recommendations.
--   7. Explicit per-agent compatibility, setup prose, and copy-only command
--      columns for BOTH Antigravity and Claude Code across curated registry
--      records AND live/library recommendations.
-- =============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 0. Prerequisite & Collision Checks (fail fast before any DDL)
-- ---------------------------------------------------------------------------
do $$
declare
  v_existing text;
begin
  if to_regclass('public.resources') is null then
    raise exception 'Migration aborted: prerequisite public.resources does not exist.';
  end if;

  if to_regclass('public.projects') is null then
    raise exception 'Migration aborted: prerequisite public.projects does not exist.';
  end if;

  if not exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'set_updated_at'
      and p.prokind = 'f'
      and p.pronargs = 0
      and not p.proretset
      and p.prorettype = 'pg_catalog.trigger'::regtype
  ) then
    raise exception 'Migration aborted: prerequisite trigger function public.set_updated_at() returning trigger with 0 arguments does not exist.';
  end if;

  foreach v_existing in array array[
    'public.ecosystem_tools',
    'public.user_tool_states',
    'public.project_intelligence_runs',
    'public.project_intelligence_recommendations'
  ] loop
    if to_regclass(v_existing) is not null then
      raise exception 'Migration aborted: table % already exists. Refusing to reuse or overwrite an existing object.', v_existing;
    end if;
  end loop;

  foreach v_existing in array array[
    'public.is_valid_http_url(text)',
    'public.is_existing_user_tool_ecosystem_ref(uuid, uuid)',
    'public.is_existing_pi_rec_ecosystem_ref(uuid, uuid)',
    'public.guard_ecosystem_tool_ref_update()'
  ] loop
    if to_regprocedure(v_existing) is not null then
      raise exception 'Migration aborted: function % already exists. Refusing to overwrite an existing object.', v_existing;
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 0B. Shared Pure SQL Syntactic URL Validation Helper
--     IMPORTANT: Syntactic validation ONLY — NOT complete SSRF protection.
--     A pure IMMUTABLE SQL function cannot prevent DNS resolution to internal
--     addresses, DNS rebinding, or HTTP redirects to private endpoints.
--     Whenever server-side code (Edge Functions / backends) fetches external
--     URLs, it MUST additionally:
--       1. Resolve DNS and reject private, loopback, link-local, multicast,
--          unspecified, and reserved IPv4/IPv6 ranges (e.g., 127.0.0.0/8,
--          10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, 169.254.0.0/16,
--          100.64.0.0/10, 0.0.0.0/8, ::1, fc00::/7, fe80::/10, ::ffff:0:0/96).
--       2. Disable automatic redirects or revalidate every redirect hop
--          (`Location` target) with both syntactic and DNS/IP checks.
--       3. Enforce strict connection/request timeouts and response-size limits.
--     App-level `new URL()` validation must still be performed before opening
--     external URLs or persisting new URLs from clients/connectors.
-- ---------------------------------------------------------------------------
create function public.is_valid_http_url(p_url text)
returns boolean
language plpgsql
immutable
strict
set search_path = ''
as $$
declare
  v_authority text;
  v_host text;
  v_port_text text;
  v_port integer;
  v_tail text;
begin
  if length(p_url) = 0 or length(p_url) > 2048 then
    return false;
  end if;

  -- Reject whitespace, control chars, backslash, quotes, brackets/braces, pipe, caret, backtick
  if p_url ~ '[[:space:][:cntrl:]<>"{}|\\^`]' then
    return false;
  end if;

  -- Require explicit lowercase http:// or https:// scheme
  if p_url !~ '^https?://' then
    return false;
  end if;

  -- Extract authority up to first '/', '?', or '#'
  v_authority := (regexp_match(p_url, '^https?://([^/?#]+)'))[1];
  if v_authority is null or length(v_authority) = 0 then
    return false;
  end if;

  -- Reject credentials / userinfo '@' spoofing in authority (paths with '/@scope' remain allowed)
  if position('@' in v_authority) > 0 then
    return false;
  end if;

  -- Split host and optional port; enforce numeric 1..65535 without leading zeros
  if position(':' in v_authority) > 0 then
    if v_authority !~ '^[^:]+:[1-9][0-9]{0,4}$' then
      return false;
    end if;
    v_host := split_part(v_authority, ':', 1);
    v_port_text := split_part(v_authority, ':', 2);
    v_port := v_port_text::integer;
    if v_port < 1 or v_port > 65535 then
      return false;
    end if;
  else
    v_host := v_authority;
  end if;

  -- Enforce multi-label DNS hostname (rejects localhost, bare labels, '..', numeric TLDs/IPv4)
  if length(v_host) > 253 then
    return false;
  end if;

  if v_host !~ '^([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+([A-Za-z]{2,63}|xn--[A-Za-z0-9]([A-Za-z0-9-]{0,57}[A-Za-z0-9])?)$' then
    return false;
  end if;

  -- Support empty tail OR path/query/fragment on root or nested paths (e.g. https://site.com?q=1#top)
  v_tail := regexp_replace(p_url, '^https?://[^/?#]+', '');
  if length(v_tail) > 0 and v_tail !~ '^[/?#]' then
    return false;
  end if;

  return true;
end;
$$;

revoke all on function public.is_valid_http_url(text) from public, anon;
grant execute on function public.is_valid_http_url(text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 1. public.ecosystem_tools (Global read-only verified registry)
--    Write access is restricted to versioned migrations / service_role only.
-- ---------------------------------------------------------------------------
create table public.ecosystem_tools (
  id                   uuid primary key default gen_random_uuid(),
  slug                 text not null unique
                         check (slug ~ '^[a-z0-9][a-z0-9_-]{1,63}$'),
  registry_version     integer not null default 1
                         check (registry_version >= 1),
  bucket               text not null
                         check (bucket in ('agent', 'mcp', 'skill', 'framework', 'library', 'tool', 'dataset', 'paper', 'docs')),
  title                text not null
                         check (length(btrim(title)) > 0),
  description          text not null
                         check (length(btrim(description)) > 0),
  purpose_template     text not null
                         check (length(btrim(purpose_template)) > 0),
  canonical_url        text not null
                         check (public.is_valid_http_url(canonical_url)),
  evidence_url         text not null
                         check (public.is_valid_http_url(evidence_url)),
  source_platform      text not null default 'web'
                         check (source_platform ~ '^[a-z][a-z0-9_-]{0,31}$'),
  external_id          text
                         check (external_id is null or length(btrim(external_id)) > 0),
  integration_mode     text not null
                         check (integration_mode in ('native', 'manual_install', 'adaptation_required', 'reference_only')),
  antigravity_mode     text not null
                         check (antigravity_mode in ('native_host', 'native_marketplace', 'generic_mcp', 'manual_install', 'adaptation_required', 'reference_only', 'not_applicable', 'not_supported')),
  antigravity_setup    text
                         check (antigravity_setup is null or length(btrim(antigravity_setup)) > 0),
  antigravity_command  text
                         check (antigravity_command is null or length(btrim(antigravity_command)) > 0),
  claude_code_mode     text not null
                         check (claude_code_mode in ('native_host', 'native_plugin', 'generic_mcp', 'manual_install', 'adaptation_required', 'reference_only', 'not_applicable', 'not_supported')),
  claude_code_setup    text
                         check (claude_code_setup is null or length(btrim(claude_code_setup)) > 0),
  claude_code_command  text
                         check (claude_code_command is null or length(btrim(claude_code_command)) > 0),
  supported_agents     text[] not null default '{}'
                         check (supported_agents <@ array['antigravity', 'claude_code']::text[]),
  compatibility_tags   text[] not null default '{}',
  setup_method         text not null
                         check (length(btrim(setup_method)) > 0),
  setup_command        text
                         check (setup_command is null or length(btrim(setup_command)) > 0),
  limitations          text not null
                         check (length(btrim(limitations)) > 0),
  maintenance_status   text not null default 'active'
                         check (maintenance_status in ('active', 'reference', 'deprecated', 'archived')),
  verification_source  text not null
                         check (length(btrim(verification_source)) > 0),
  verified_at          timestamptz not null,
  is_active            boolean not null default true,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint chk_ecosystem_tools_ref_no_cmd check (
    (integration_mode <> 'reference_only' or (setup_command is null and antigravity_command is null and claude_code_command is null))
    and (antigravity_mode not in ('reference_only', 'not_supported', 'not_applicable', 'adaptation_required') or antigravity_command is null)
    and (claude_code_mode not in ('reference_only', 'not_supported', 'not_applicable', 'adaptation_required') or claude_code_command is null)
  ),
  constraint chk_ecosystem_tools_agents_sync check (
    ((antigravity_mode not in ('not_supported', 'not_applicable')) = ('antigravity' = any(supported_agents)))
    and ((claude_code_mode not in ('not_supported', 'not_applicable')) = ('claude_code' = any(supported_agents)))
    and (
      coalesce(array_length(supported_agents, 1), 0) =
        (case when antigravity_mode not in ('not_supported', 'not_applicable') then 1 else 0 end) +
        (case when claude_code_mode not in ('not_supported', 'not_applicable') then 1 else 0 end)
    )
  ),
  constraint chk_ecosystem_tools_deprecated_inactive check (
    maintenance_status not in ('deprecated', 'archived') or is_active = false
  )
);

create index idx_ecosystem_tools_active_bucket
  on public.ecosystem_tools (bucket)
  where is_active = true;

create index idx_ecosystem_tools_agents_gin
  on public.ecosystem_tools using gin (supported_agents);

create index idx_ecosystem_tools_compat_gin
  on public.ecosystem_tools using gin (compatibility_tags);

create trigger trg_ecosystem_tools_updated_at
  before update on public.ecosystem_tools
  for each row execute function public.set_updated_at();

alter table public.ecosystem_tools enable row level security;
revoke all on table public.ecosystem_tools from anon, public;
grant select on table public.ecosystem_tools to authenticated;
grant all on table public.ecosystem_tools to service_role;

create policy "ecosystem_tools_select_authenticated"
  on public.ecosystem_tools for select
  to authenticated
  using (is_active = true);

-- ---------------------------------------------------------------------------
-- 2. public.user_tool_states (User-attested Installed / Evaluating state)
--    Kept separate from public.resources.status (reading/curation lifecycle).
-- ---------------------------------------------------------------------------
create table public.user_tool_states (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null default auth.uid() references auth.users(id) on delete cascade,
  canonical_key      text not null
                       check (
                         length(btrim(canonical_key)) > 0
                         and length(canonical_key) <= 2048
                         and canonical_key !~ '[[:space:][:cntrl:]]'
                       ),
  resource_id        uuid references public.resources(id) on delete set null,
  ecosystem_tool_id  uuid references public.ecosystem_tools(id) on delete set null,
  project_id         uuid references public.projects(id) on delete cascade,
  install_state      text not null
                       check (install_state in ('installed', 'evaluating', 'not_installed')),
  install_scope      text not null default 'global'
                       check (install_scope in ('global', 'project')),
  notes              text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint chk_user_tool_states_scope_project check (
    (install_scope = 'global' and project_id is null)
    or (install_scope = 'project' and project_id is not null)
  )
);

-- Separate partial unique indexes because PostgreSQL treats NULL != NULL in UNIQUE
create unique index uq_user_tool_states_global
  on public.user_tool_states (user_id, canonical_key)
  where project_id is null;

create unique index uq_user_tool_states_project
  on public.user_tool_states (user_id, project_id, canonical_key)
  where project_id is not null;

create index idx_user_tool_states_user
  on public.user_tool_states (user_id, updated_at desc);

create index idx_user_tool_states_resource
  on public.user_tool_states (resource_id)
  where resource_id is not null;

create index idx_user_tool_states_ecosystem_tool
  on public.user_tool_states (ecosystem_tool_id)
  where ecosystem_tool_id is not null;

create index idx_user_tool_states_project
  on public.user_tool_states (project_id)
  where project_id is not null;

-- Helper for user_tool_states_update_own WITH CHECK without RLS self-recursion (42P17)
create function public.is_existing_user_tool_ecosystem_ref(
  p_row_id uuid,
  p_ecosystem_tool_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    p_row_id is not null
    and p_ecosystem_tool_id is not null
    and exists (
      select 1
      from public.user_tool_states cur
      where cur.id = p_row_id
        and cur.user_id = (select auth.uid())
        and cur.ecosystem_tool_id = p_ecosystem_tool_id
    );
$$;

revoke all on function public.is_existing_user_tool_ecosystem_ref(uuid, uuid) from public, anon;
grant execute on function public.is_existing_user_tool_ecosystem_ref(uuid, uuid) to authenticated, service_role;

create trigger trg_user_tool_states_updated_at
  before update on public.user_tool_states
  for each row execute function public.set_updated_at();

alter table public.user_tool_states enable row level security;
revoke all on table public.user_tool_states from anon, public;
grant select, insert, update, delete on table public.user_tool_states to authenticated;
grant all on table public.user_tool_states to service_role;

create policy "user_tool_states_select_own"
  on public.user_tool_states for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "user_tool_states_insert_own"
  on public.user_tool_states for insert
  to authenticated
  with check (
    (select auth.uid()) = user_id
    and (
      resource_id is null
      or exists (
        select 1 from public.resources r
        where r.id = resource_id and r.user_id = (select auth.uid())
      )
    )
    and (
      project_id is null
      or exists (
        select 1 from public.projects p
        where p.id = project_id and p.user_id = (select auth.uid())
      )
    )
    and (
      ecosystem_tool_id is null
      or exists (
        select 1 from public.ecosystem_tools et
        where et.id = ecosystem_tool_id and et.is_active = true
      )
    )
  );

create policy "user_tool_states_update_own"
  on public.user_tool_states for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and (
      resource_id is null
      or exists (
        select 1 from public.resources r
        where r.id = resource_id and r.user_id = (select auth.uid())
      )
    )
    and (
      project_id is null
      or exists (
        select 1 from public.projects p
        where p.id = project_id and p.user_id = (select auth.uid())
      )
    )
    and (
      ecosystem_tool_id is null
      or exists (
        select 1 from public.ecosystem_tools et
        where et.id = ecosystem_tool_id and et.is_active = true
      )
      or public.is_existing_user_tool_ecosystem_ref(id, ecosystem_tool_id)
    )
  );

create policy "user_tool_states_delete_own"
  on public.user_tool_states for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- 3. public.project_intelligence_runs (Saved analysis briefs & provenance)
-- ---------------------------------------------------------------------------
create table public.project_intelligence_runs (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id        uuid references public.projects(id) on delete set null,
  idea_prompt       text not null
                      check (length(btrim(idea_prompt)) between 1 and 2000),
  preferred_agents  text[] not null default array['antigravity', 'claude_code']::text[]
                      check (
                        preferred_agents <@ array['antigravity', 'claude_code']::text[]
                        and case
                          when coalesce(array_length(preferred_agents, 1), 0) = 2 then preferred_agents[1] <> preferred_agents[2]
                          else coalesce(array_length(preferred_agents, 1), 0) <= 1
                        end
                      ),
  constraints       jsonb not null default '{}'::jsonb
                      check (jsonb_typeof(constraints) = 'object'),
  analysis_mode     text not null
                      check (analysis_mode in ('ai', 'deterministic')),
  model_id          text
                      check (model_id is null or length(btrim(model_id)) > 0),
  structured_brief  jsonb not null default '{}'::jsonb
                      check (jsonb_typeof(structured_brief) = 'object'),
  source_statuses   jsonb not null default '[]'::jsonb
                      check (jsonb_typeof(source_statuses) = 'array'),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint uq_pi_runs_id_user unique (id, user_id),
  constraint chk_pi_runs_ai_model_id check (
    analysis_mode <> 'deterministic' or model_id is null
  )
);

create index idx_pi_runs_user_created
  on public.project_intelligence_runs (user_id, created_at desc);

create index idx_pi_runs_project
  on public.project_intelligence_runs (project_id, created_at desc)
  where project_id is not null;

create trigger trg_pi_runs_updated_at
  before update on public.project_intelligence_runs
  for each row execute function public.set_updated_at();

alter table public.project_intelligence_runs enable row level security;
revoke all on table public.project_intelligence_runs from anon, public;
grant select, insert, update, delete on table public.project_intelligence_runs to authenticated;
grant all on table public.project_intelligence_runs to service_role;

create policy "pi_runs_select_own"
  on public.project_intelligence_runs for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "pi_runs_insert_own"
  on public.project_intelligence_runs for insert
  to authenticated
  with check (
    (select auth.uid()) = user_id
    and (
      project_id is null
      or exists (
        select 1 from public.projects p
        where p.id = project_id and p.user_id = (select auth.uid())
      )
    )
  );

create policy "pi_runs_update_own"
  on public.project_intelligence_runs for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and (
      project_id is null
      or exists (
        select 1 from public.projects p
        where p.id = project_id and p.user_id = (select auth.uid())
      )
    )
  );

create policy "pi_runs_delete_own"
  on public.project_intelligence_runs for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- 4. public.project_intelligence_recommendations (Verified per-run outputs)
--    Retains explicit per-agent modes, setup instructions, and commands even
--    for non-registry (live API / library) recommendations.
-- ---------------------------------------------------------------------------
create table public.project_intelligence_recommendations (
  id                   uuid primary key default gen_random_uuid(),
  run_id               uuid not null,
  user_id              uuid not null default auth.uid() references auth.users(id) on delete cascade,
  bucket               text not null
                         check (bucket in ('agent', 'mcp', 'skill', 'framework', 'library', 'tool', 'dataset', 'paper', 'docs')),
  title                text not null
                         check (length(btrim(title)) > 0),
  source_url           text not null
                         check (public.is_valid_http_url(source_url)),
  source_platform      text not null default 'web'
                         check (source_platform ~ '^[a-z][a-z0-9_-]{0,31}$'),
  external_id          text
                         check (external_id is null or length(btrim(external_id)) > 0),
  resource_id          uuid references public.resources(id) on delete set null,
  ecosystem_tool_id    uuid references public.ecosystem_tools(id) on delete set null,
  integration_mode     text not null
                         check (integration_mode in ('native', 'manual_install', 'adaptation_required', 'reference_only')),
  antigravity_mode     text not null default 'not_applicable'
                         check (antigravity_mode in ('native_host', 'native_marketplace', 'generic_mcp', 'manual_install', 'adaptation_required', 'reference_only', 'not_applicable', 'not_supported')),
  antigravity_setup    text
                         check (antigravity_setup is null or length(btrim(antigravity_setup)) > 0),
  antigravity_command  text
                         check (antigravity_command is null or length(btrim(antigravity_command)) > 0),
  claude_code_mode     text not null default 'not_applicable'
                         check (claude_code_mode in ('native_host', 'native_plugin', 'generic_mcp', 'manual_install', 'adaptation_required', 'reference_only', 'not_applicable', 'not_supported')),
  claude_code_setup    text
                         check (claude_code_setup is null or length(btrim(claude_code_setup)) > 0),
  claude_code_command  text
                         check (claude_code_command is null or length(btrim(claude_code_command)) > 0),
  supported_agents     text[] not null default '{}'
                         check (supported_agents <@ array['antigravity', 'claude_code']::text[]),
  verification_level   text not null
                         check (verification_level in ('registry_verified', 'live_api_verified', 'user_library')),
  relevance_score      smallint not null
                         check (relevance_score between 0 and 100),
  quality_score        smallint
                         check (quality_score is null or quality_score between 0 and 100),
  purpose              text not null
                         check (length(btrim(purpose)) > 0),
  relevance_reason     text not null
                         check (length(btrim(relevance_reason)) > 0),
  compatibility_tags   text[] not null default '{}',
  setup_method         text not null
                         check (length(btrim(setup_method)) > 0),
  setup_command        text
                         check (setup_command is null or length(btrim(setup_command)) > 0),
  limitations          text not null
                         check (length(btrim(limitations)) > 0),
  metadata             jsonb not null default '{}'::jsonb
                         check (jsonb_typeof(metadata) = 'object'),
  user_decision        text not null default 'none'
                         check (user_decision in ('none', 'saved', 'linked', 'dismissed')),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  -- DB-level guarantee: recommendation user_id ALWAYS matches parent run user_id
  constraint fk_pi_recs_run_owner
    foreign key (run_id, user_id)
    references public.project_intelligence_runs (id, user_id)
    on delete cascade,
  constraint uq_pi_recs_run_bucket_url unique (run_id, bucket, source_url),
  -- Safe under ON DELETE SET NULL only because ecosystem_tools are soft-retired (is_active = false)
  constraint chk_pi_recs_registry_anchor check (
    verification_level <> 'registry_verified' or ecosystem_tool_id is not null
  ),
  constraint chk_pi_recs_agents_sync check (
    ((antigravity_mode not in ('not_supported', 'not_applicable')) = ('antigravity' = any(supported_agents)))
    and ((claude_code_mode not in ('not_supported', 'not_applicable')) = ('claude_code' = any(supported_agents)))
    and (
      coalesce(array_length(supported_agents, 1), 0) =
        (case when antigravity_mode not in ('not_supported', 'not_applicable') then 1 else 0 end) +
        (case when claude_code_mode not in ('not_supported', 'not_applicable') then 1 else 0 end)
    )
  ),
  constraint chk_pi_recs_ref_no_cmd check (
    (integration_mode <> 'reference_only' or (setup_command is null and antigravity_command is null and claude_code_command is null))
    and (antigravity_mode not in ('reference_only', 'not_supported', 'not_applicable', 'adaptation_required') or antigravity_command is null)
    and (claude_code_mode not in ('reference_only', 'not_supported', 'not_applicable', 'adaptation_required') or claude_code_command is null)
  )
);

create index idx_pi_recs_run_bucket
  on public.project_intelligence_recommendations (run_id, bucket, relevance_score desc);

create index idx_pi_recs_user
  on public.project_intelligence_recommendations (user_id, created_at desc);

create index idx_pi_recs_resource
  on public.project_intelligence_recommendations (resource_id)
  where resource_id is not null;

create index idx_pi_recs_ecosystem_tool
  on public.project_intelligence_recommendations (ecosystem_tool_id)
  where ecosystem_tool_id is not null;

create index idx_pi_recs_agents_gin
  on public.project_intelligence_recommendations using gin (supported_agents);

-- Helper for pi_recs_update_own WITH CHECK without RLS self-recursion (42P17)
create function public.is_existing_pi_rec_ecosystem_ref(
  p_row_id uuid,
  p_ecosystem_tool_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    p_row_id is not null
    and p_ecosystem_tool_id is not null
    and exists (
      select 1
      from public.project_intelligence_recommendations cur
      where cur.id = p_row_id
        and cur.user_id = (select auth.uid())
        and cur.ecosystem_tool_id = p_ecosystem_tool_id
    );
$$;

revoke all on function public.is_existing_pi_rec_ecosystem_ref(uuid, uuid) from public, anon;
grant execute on function public.is_existing_pi_rec_ecosystem_ref(uuid, uuid) to authenticated, service_role;

create trigger trg_pi_recs_updated_at
  before update on public.project_intelligence_recommendations
  for each row execute function public.set_updated_at();

alter table public.project_intelligence_recommendations enable row level security;
revoke all on table public.project_intelligence_recommendations from anon, public;
grant select, insert, update, delete on table public.project_intelligence_recommendations to authenticated;
grant all on table public.project_intelligence_recommendations to service_role;

create policy "pi_recs_select_own"
  on public.project_intelligence_recommendations for select
  to authenticated
  using (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.project_intelligence_runs run
      where run.id = run_id and run.user_id = (select auth.uid())
    )
  );

create policy "pi_recs_insert_own"
  on public.project_intelligence_recommendations for insert
  to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.project_intelligence_runs run
      where run.id = run_id and run.user_id = (select auth.uid())
    )
    and (
      resource_id is null
      or exists (
        select 1 from public.resources r
        where r.id = resource_id and r.user_id = (select auth.uid())
      )
    )
    and (
      ecosystem_tool_id is null
      or exists (
        select 1 from public.ecosystem_tools et
        where et.id = ecosystem_tool_id and et.is_active = true
      )
    )
  );

create policy "pi_recs_update_own"
  on public.project_intelligence_recommendations for update
  to authenticated
  using (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.project_intelligence_runs run
      where run.id = run_id and run.user_id = (select auth.uid())
    )
  )
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.project_intelligence_runs run
      where run.id = run_id and run.user_id = (select auth.uid())
    )
    and (
      resource_id is null
      or exists (
        select 1 from public.resources r
        where r.id = resource_id and r.user_id = (select auth.uid())
      )
    )
    and (
      ecosystem_tool_id is null
      or exists (
        select 1 from public.ecosystem_tools et
        where et.id = ecosystem_tool_id and et.is_active = true
      )
      or public.is_existing_pi_rec_ecosystem_ref(id, ecosystem_tool_id)
    )
  );

create policy "pi_recs_delete_own"
  on public.project_intelligence_recommendations for delete
  to authenticated
  using (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.project_intelligence_runs run
      where run.id = run_id and run.user_id = (select auth.uid())
    )
  );

-- ---------------------------------------------------------------------------
-- 4B. Authoritative BEFORE UPDATE Guard Trigger (Defense-in-Depth)
--     Protects primary key `id` immutability and guarantees OLD vs NEW check
--     without snapshot ambiguity: allows edits when ecosystem_tool_id is
--     unchanged on a subsequently retired tool, and rejects assigning any
--     changed reference to an inactive or nonexistent ecosystem_tools row.
-- ---------------------------------------------------------------------------
create function public.guard_ecosystem_tool_ref_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.id is distinct from old.id then
    raise exception 'Primary key id cannot be modified.'
      using errcode = '42501';
  end if;

  if new.ecosystem_tool_id is not null
     and new.ecosystem_tool_id is distinct from old.ecosystem_tool_id
     and not exists (
       select 1
       from public.ecosystem_tools et
       where et.id = new.ecosystem_tool_id
         and et.is_active = true
     )
  then
    raise exception 'Cannot assign an inactive or nonexistent ecosystem_tools reference (%).', new.ecosystem_tool_id
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function public.guard_ecosystem_tool_ref_update() from public, anon, authenticated;

create trigger trg_user_tool_states_a_guard_tool_ref
  before update on public.user_tool_states
  for each row execute function public.guard_ecosystem_tool_ref_update();

create trigger trg_pi_recs_a_guard_tool_ref
  before update on public.project_intelligence_recommendations
  for each row execute function public.guard_ecosystem_tool_ref_update();

-- ---------------------------------------------------------------------------
-- 5. Initial Verified Registry Seed Data (registry_version = 1, verified 2026-12-23)
--    Zero placeholder executable commands: setup_command, antigravity_command,
--    and claude_code_command are populated ONLY with directly runnable,
--    verified commands (otherwise null, with templates documented in prose).
--    Future corrections ship in new migrations using:
--      ON CONFLICT (slug) DO UPDATE SET ...
--      WHERE public.ecosystem_tools.registry_version < EXCLUDED.registry_version
-- ---------------------------------------------------------------------------
insert into public.ecosystem_tools (
  slug,
  registry_version,
  bucket,
  title,
  description,
  purpose_template,
  canonical_url,
  evidence_url,
  source_platform,
  external_id,
  integration_mode,
  antigravity_mode,
  antigravity_setup,
  antigravity_command,
  claude_code_mode,
  claude_code_setup,
  claude_code_command,
  supported_agents,
  compatibility_tags,
  setup_method,
  setup_command,
  limitations,
  maintenance_status,
  verification_source,
  verified_at
) values
  (
    'google-antigravity', 1, 'agent', 'Google Antigravity',
    'AI-first development platform spanning the standalone desktop app, Antigravity IDE, official editor extensions (VS Code, JetBrains, Android Studio, Visual Studio, Zed, Xcode, Eclipse), and the agy CLI.',
    'Primary agentic coding host for planning, multi-file editing, MCP tool execution, plugins, rules, and subagent workflows.',
    'https://antigravity.google/docs', 'https://antigravity.google/docs/get-started', 'web', 'google-antigravity',
    'native',
    'native_host', 'Download the desktop installer from antigravity.google/download (macOS, Windows, or Linux .deb/.AppImage/.tar.gz), install an official IDE extension, or launch the agy CLI and sign in via browser OAuth. Manage plugins in Plugins > Marketplace (or via agy plugin install <catalog-slug>).', null,
    'not_supported', null, null,
    array['antigravity'], array['desktop-app', 'ide', 'vscode', 'jetbrains', 'android-studio', 'visual-studio', 'zed', 'xcode', 'eclipse', 'cli', 'mcp', 'skills', 'plugins'],
    'Download the Antigravity app installer from antigravity.google/download, install an official IDE extension, or use the agy CLI; sign in with a Google account or eligible Workspace account.',
    null,
    'Model tiers and quotas depend on the connected Google account/plan; mobile companion app availability varies by region. Review requested permissions per plugin before installing.',
    'active', 'Official Google Antigravity Docs (antigravity.google/docs/get-started & /plugins)', '2026-12-23T00:00:00Z'
  ),
  (
    'claude-code', 1, 'agent', 'Claude Code',
    'Anthropic agentic coding tool running in terminal, IDE, and desktop surfaces with native MCP integration, custom skills, commands, and plugin marketplaces.',
    'Terminal-first coding agent for repository refactoring, CLI automation, MCP connections, and plugin-based skill workflows.',
    'https://code.claude.com/docs/en/overview', 'https://code.claude.com/docs/en/overview', 'web', 'claude-code',
    'native',
    'not_supported', null, null,
    'native_host', 'Install using the OS-specific official installer (macOS/Linux/WSL: curl -fsSL https://claude.ai/install.sh | bash; Windows PowerShell: irm https://claude.ai/install.ps1 | iex; or winget install Anthropic.ClaudeCode), then run claude to sign in. Configure MCP servers via claude mcp add or plugins via /plugin.', null,
    array['claude_code'], array['cli', 'ide', 'mcp', 'skills', 'plugins', 'cross-platform'],
    'Install with the OS-specific official installer from code.claude.com/docs/en/overview (native script, Homebrew cask, or WinGet), then run claude in your project directory to authenticate.',
    null,
    'Free plans do not include Claude Code; requires a paid Pro/Max/Ultra/Team/Enterprise plan, Claude Console account, or supported cloud provider (e.g., Amazon Bedrock). MCP servers and plugins run with local tool permissions.',
    'active', 'Official Claude Code Docs (code.claude.com/docs/en/overview & /mcp)', '2026-12-23T00:00:00Z'
  ),
  (
    'supabase-mcp', 1, 'mcp', 'Supabase MCP Server',
    'Official hosted remote HTTP MCP server for inspecting Supabase projects, schemas, tables, logs, debugging, and development database operations with OAuth 2.1 PKCE.',
    'Project-scoped Postgres schema inspection, migration verification, and log debugging for Supabase backends.',
    'https://mcp.supabase.com/mcp', 'https://supabase.com/docs/guides/getting-started/mcp', 'web', 'supabase-mcp',
    'manual_install',
    'native_marketplace', 'Install the official Supabase partner plugin via Customizations > Marketplace (antigravity-plugins-partners/plugin/supabase) or the agy CLI command below, or register the remote HTTP endpoint in MCP settings with project_ref and read_only=true.', 'agy plugin install supabase@antigravity-plugins-partners',
    'generic_mcp', 'Register the remote HTTP server scoped to one project (template: claude mcp add --scope project --transport http supabase "https://mcp.supabase.com/mcp?project_ref=YOUR_PROJECT_REF&read_only=true"), then run claude /mcp to authenticate via browser OAuth.', null,
    array['antigravity', 'claude_code'], array['supabase', 'postgresql', 'sql', 'remote-http', 'oauth-pkce', 'read-only-mode', 'mcp'],
    'Use the Antigravity Supabase partner plugin or configure https://mcp.supabase.com/mcp with project_ref and read_only=true, then authenticate via OAuth 2.1 PKCE.',
    null,
    'Requires Supabase account OAuth sign-in; agents inherit the signed-in user''s organization permissions. Always pin project_ref and enable read_only=true unless mutations are explicitly required.',
    'active', 'Official Supabase MCP guide (supabase.com/docs/guides/getting-started/mcp) & Supabase Antigravity plugin docs', '2026-12-23T00:00:00Z'
  ),
  (
    'github-mcp-server', 1, 'mcp', 'GitHub MCP Server',
    'Official GitHub MCP server exposing repositories, issues, pull requests, and code context via GitHub hosted remote endpoint or local Docker container.',
    'Repository exploration, PR review workflows, and issue tracking directly from AI coding agents.',
    'https://github.com/github/github-mcp-server', 'https://github.com/github/github-mcp-server', 'github', 'github/github-mcp-server',
    'manual_install',
    'generic_mcp', 'Register remote HTTP endpoint https://api.githubcopilot.com/mcp/readonly (or /mcp/x/all/readonly for all toolsets read-only; /mcp/ for write access) with OAuth or PAT, or run ghcr.io/github/github-mcp-server via Docker in mcp_config.json.', null,
    'generic_mcp', 'Adds the official read-only remote endpoint (/mcp/readonly). Complete OAuth or configure an Authorization header with a scoped fine-grained PAT or X-MCP-Readonly: true if your workflow requires explicit token auth.', 'claude mcp add --transport http github https://api.githubcopilot.com/mcp/readonly',
    array['antigravity', 'claude_code'], array['github', 'git', 'pull-requests', 'issues', 'docker', 'remote-http', 'read-only-mode', 'mcp'],
    'Use the official read-only hosted endpoint (https://api.githubcopilot.com/mcp/readonly) or run ghcr.io/github/github-mcp-server locally in Docker.',
    null,
    'The default /mcp/ endpoint exposes write-capable tools (issues, PRs, comments). Prefer /mcp/readonly (or /mcp/x/all/readonly) and scoped read-only permissions unless write operations are required. Local Docker execution requires Docker Desktop.',
    'active', 'Official repository github/github-mcp-server & hosted endpoint docs', '2026-12-23T00:00:00Z'
  ),
  (
    'playwright-mcp', 1, 'mcp', 'Playwright MCP Server',
    'Official Microsoft MCP server providing browser automation via structured accessibility snapshots instead of heavy screenshot-only loops.',
    'Automated UI navigation, form interaction testing, and regression verification in live web applications.',
    'https://github.com/microsoft/playwright-mcp', 'https://github.com/microsoft/playwright-mcp', 'github', 'microsoft/playwright-mcp',
    'manual_install',
    'generic_mcp', 'Add {"command":"npx","args":["@playwright/mcp@latest"]} under mcpServers in your Antigravity MCP config.', null,
    'generic_mcp', 'Register @playwright/mcp@latest via claude mcp add.', 'claude mcp add playwright npx @playwright/mcp@latest',
    array['antigravity', 'claude_code'], array['playwright', 'testing', 'e2e', 'browser-automation', 'nodejs', 'mcp'],
    'Register @playwright/mcp@latest via claude mcp add (Claude Code) or npx JSON entry in mcpServers.',
    null,
    'Executes local headless or headed browsers via Node.js; avoid exposing authenticated personal browser sessions to untrusted websites or prompts.',
    'active', 'Official repository microsoft/playwright-mcp & playwright.dev docs', '2026-12-23T00:00:00Z'
  ),
  (
    'chrome-devtools-mcp', 1, 'mcp', 'Chrome DevTools MCP',
    'Official Google Chrome DevTools MCP server enabling coding agents to inspect, debug, and profile live Google Chrome sessions.',
    'Frontend DOM/network inspection, console debugging, accessibility checks, and Core Web Vitals investigation.',
    'https://github.com/ChromeDevTools/chrome-devtools-mcp', 'https://github.com/ChromeDevTools/chrome-devtools-mcp', 'github', 'ChromeDevTools/chrome-devtools-mcp',
    'manual_install',
    'generic_mcp', 'Add {"command":"npx","args":["-y","chrome-devtools-mcp@latest"]} to mcpServers in your Antigravity MCP config.', null,
    'native_plugin', 'Run the marketplace add command below, then install the plugin with /plugin install chrome-devtools-mcp@chrome-devtools-plugins.', '/plugin marketplace add ChromeDevTools/chrome-devtools-mcp',
    array['antigravity', 'claude_code'], array['chrome', 'devtools', 'debugging', 'performance', 'frontend', 'node>=20.19', 'mcp'],
    'Use Claude Code plugin marketplace commands or configure chrome-devtools-mcp@latest via npx in mcpServers JSON.',
    null,
    'Requires Node.js ^20.19.0 || ^22.12.0 || >=23 and current stable Google Chrome (or Chrome for Testing). Earlier Node 20.x minors (<20.19) can fail initialization.',
    'active', 'Official repository ChromeDevTools/chrome-devtools-mcp (README & package engines)', '2026-12-23T00:00:00Z'
  ),
  (
    'context7-mcp', 1, 'mcp', 'Context7 MCP (Upstash)',
    'Official Upstash MCP server and ctx7 CLI supplying version-aware, up-to-date framework and library documentation lookups for coding agents.',
    'Grounding React, TypeScript, Node.js, PostgreSQL, and library code generation in current official documentation.',
    'https://github.com/upstash/context7', 'https://github.com/upstash/context7', 'github', 'upstash/context7',
    'manual_install',
    'generic_mcp', 'Run npx ctx7 setup interactively to select MCP mode, run npx ctx7 setup --cli --antigravity for CLI + Skills mode (~/.agent/skills), or add {"command":"npx","args":["-y","@upstash/context7-mcp"]} to mcpServers.', 'npx ctx7 setup',
    'generic_mcp', 'Run the Context7 Claude setup helper (Node.js >= 22.13.0) or register https://mcp.context7.com/mcp / @upstash/context7-mcp manually in mcpServers.', 'npx ctx7 setup --claude',
    array['antigravity', 'claude_code'], array['documentation', 'react', 'typescript', 'nodejs', 'postgresql', 'node>=22.13', 'mcp'],
    'Run npx ctx7 setup (Node.js >= 22.13.0 required for ctx7 CLI) or register @upstash/context7-mcp manually in mcpServers.',
    'npx ctx7 setup',
    'ctx7 CLI requires Node.js >= 22.13.0 (earlier runtimes trigger EBADENGINE/failures); higher API quotas require OAuth sign-in or an Upstash Context7 API key.',
    'active', 'Official repository upstash/context7 (package.json engines & README)', '2026-12-23T00:00:00Z'
  ),
  (
    'mcp-filesystem-server', 1, 'mcp', 'MCP Filesystem Reference Server',
    'Actively maintained official MCP reference server inside modelcontextprotocol/servers (src/filesystem) providing local file read/write tools scoped strictly to explicit directory allow-lists.',
    'Controlled local workspace file access reference server for MCP clients requiring explicit directory sandboxing.',
    'https://github.com/modelcontextprotocol/servers', 'https://github.com/modelcontextprotocol/servers', 'github', 'modelcontextprotocol/servers',
    'manual_install',
    'generic_mcp', 'Register {"command":"npx","args":["-y","@modelcontextprotocol/server-filesystem","/real/allowed/dir"]} in mcpServers, replacing /real/allowed/dir with an explicit directory allow-list.', null,
    'generic_mcp', 'Register via claude mcp add with explicit allowed directory path(s) (template: claude mcp add filesystem -- npx -y @modelcontextprotocol/server-filesystem /real/allowed/dir).', null,
    array['antigravity', 'claude_code'], array['filesystem', 'local-files', 'reference', 'nodejs', 'mcp'],
    'Register via npx with one or more real allowed directory path arguments (no placeholder default command is provided).',
    null,
    'Still actively maintained under modelcontextprotocol/servers src/filesystem (unlike archived server-postgres/server-github/server-slack moved to modelcontextprotocol/servers-archived), with ongoing security patches for path traversal and symlink races. Strictly limit allowed directory paths.',
    'active', 'Official modelcontextprotocol/servers (active src/filesystem) vs servers-archived separation', '2026-12-23T00:00:00Z'
  ),
  (
    'supabase-agent-skills', 1, 'skill', 'Supabase Agent Skills',
    'Official Supabase Agent Skills repository containing supabase and supabase-postgres-best-practices instruction packs for schema design, indexing, RLS, Auth, and Edge Functions.',
    'Guides coding agents on Supabase conventions, Postgres optimization rules, and Row-Level Security patterns.',
    'https://github.com/supabase/agent-skills', 'https://github.com/supabase/agent-skills', 'github', 'supabase/agent-skills',
    'manual_install',
    'manual_install', 'Install via npx skills add supabase/agent-skills into your workspace/global skills directory (also bundled with the Supabase partner plugin in Marketplace).', 'npx skills add supabase/agent-skills',
    'manual_install', 'Install via npx skills add supabase/agent-skills (add --skill <name> or --global as needed).', 'npx skills add supabase/agent-skills',
    array['antigravity', 'claude_code'], array['supabase', 'postgresql', 'rls', 'migrations', 'skills'],
    'Install with npx skills add supabase/agent-skills (optional flags: --all, --global, --skill <name>).',
    'npx skills add supabase/agent-skills',
    'Markdown instruction packs only — agents must still verify DDL, RLS policies, and live query plans against a real database.',
    'active', 'Official repository supabase/agent-skills & supabase.com agent skills docs', '2026-12-23T00:00:00Z'
  ),
  (
    'anthropic-agent-skills', 1, 'skill', 'Anthropic Agent Skills Repository',
    'Official Anthropic repository hosting Agent Skills packages (document-skills, example-skills) and the open agent-skills specification for on-demand workflow loading.',
    'Reusable Claude Code skill plugins and open specification template for building or adapting custom agent skills.',
    'https://github.com/anthropics/skills', 'https://github.com/anthropics/skills', 'github', 'anthropics/skills',
    'adaptation_required',
    'adaptation_required', 'Inspect individual SKILL.md folders for Claude-specific tool assumptions before copying/adapting into Antigravity skills or plugin bundles.', null,
    'native_plugin', 'Run the marketplace add command below, then install /plugin install document-skills@anthropic-agent-skills (or browse packages via /plugin).', '/plugin marketplace add anthropics/skills',
    array['antigravity', 'claude_code'], array['skills', 'plugins', 'spec', 'workflows', 'claude-code', 'adaptation'],
    'In Claude Code register the official marketplace (/plugin marketplace add anthropics/skills) and install plugin packs; for Antigravity, review and adapt SKILL.md folders manually.',
    null,
    'Official plugin marketplace packaging targets Claude Code natively. Non-Claude hosts require manual review of tool names, permissions, and directory layout.',
    'active', 'Official repository anthropics/skills & Claude Code plugin docs', '2026-12-23T00:00:00Z'
  ),
  (
    'antigravity-sdk-python', 1, 'library', 'Google Antigravity Python SDK',
    'Public Python SDK (Python 3.10+) for programmatically spawning, configuring, and orchestrating Antigravity AI agents with async streaming thoughts/tool calls, policies, MCP, subagents, workflows, and a bundled compiled runtime binary.',
    'Programmatic Python pipelines, automation scripts, and test suites that orchestrate Google Antigravity agents.',
    'https://github.com/google-antigravity/antigravity-sdk-python', 'https://antigravity.google/docs/sdk/overview.md', 'github', 'google-antigravity/antigravity-sdk-python',
    'manual_install',
    'manual_install', 'Install via PyPI inside Python 3.10+ (pip install google-antigravity) and set GEMINI_API_KEY in your environment. Always use pip so the compiled runtime binary wheel is included.', 'pip install google-antigravity',
    'not_supported', null, null,
    array['antigravity'], array['python>=3.10', 'sdk', 'orchestration', 'async', 'antigravity'],
    'Install google-antigravity from PyPI via pip (includes required platform-specific compiled runtime binary) and export GEMINI_API_KEY.',
    'pip install google-antigravity',
    'Requires Python 3.10+ and platform-specific PyPI wheels (source-only installs omit the compiled runtime binary). Default Agent runs read-only until CapabilitiesConfig() enables write tools; not a frontend library or Claude Code plugin.',
    'active', 'Official local antigravity-guide/references/sdk.md, PyPI & antigravity.google/docs/sdk/overview.md', '2026-12-23T00:00:00Z'
  ),
  (
    'antigravity-mcp-docs', 1, 'docs', 'Antigravity MCP Documentation',
    'Official Google Antigravity documentation covering MCP server registration, local stdio and remote HTTPS connectors, and interactive MCP Apps.',
    'Authoritative reference for configuring and troubleshooting MCP servers in Antigravity.',
    'https://antigravity.google/docs/mcp', 'https://antigravity.google/docs/mcp', 'web', 'antigravity-mcp-docs',
    'reference_only',
    'reference_only', 'Read online documentation; no package installation required.', null,
    'not_supported', null, null,
    array['antigravity'], array['antigravity', 'mcp', 'docs', 'configuration'],
    'Consult official online docs; no installation required.',
    null,
    'Reference documentation only; check current config schema after Antigravity updates.',
    'reference', 'Official Google Antigravity Docs (antigravity.google/docs/mcp)', '2026-12-23T00:00:00Z'
  ),
  (
    'mcp-specification-docs', 1, 'docs', 'Model Context Protocol Specification',
    'Official MCP protocol documentation and versioned specification hub for tools, resources, prompts, transports, and security guidelines.',
    'Protocol reference when authoring custom MCP servers or verifying client/server transport compatibility.',
    'https://modelcontextprotocol.io/specification', 'https://modelcontextprotocol.io', 'web', 'mcp-specification-docs',
    'reference_only',
    'reference_only', 'Read online specification; no installation required.', null,
    'reference_only', 'Read online specification; no installation required.', null,
    array['antigravity', 'claude_code'], array['mcp', 'specification', 'protocol', 'security', 'docs'],
    'Consult official online specification; no installation required.',
    null,
    'Reference specification only; individual client support for newest extensions/transports varies by release.',
    'reference', 'Official Model Context Protocol docs (modelcontextprotocol.io/specification)', '2026-12-23T00:00:00Z'
  ),
  (
    'supabase-official-docs', 1, 'docs', 'Supabase Documentation',
    'Official documentation covering Supabase Postgres, Row-Level Security, Auth, Edge Functions, Realtime, Storage, CLI, and MCP.',
    'Authoritative reference for migrations, RLS policy design, Edge Function secrets, and Supabase SDK usage.',
    'https://supabase.com/docs', 'https://supabase.com/docs', 'web', 'supabase-official-docs',
    'reference_only',
    'reference_only', 'Read online documentation; no package installation required.', null,
    'reference_only', 'Read online documentation; no package installation required.', null,
    array['antigravity', 'claude_code'], array['supabase', 'postgresql', 'rls', 'edge-functions', 'auth', 'docs'],
    'Consult official online docs; no installation required.',
    null,
    'Reference documentation only; confirm CLI and SDK version notes when upgrading dependencies.',
    'reference', 'Official Supabase Docs (supabase.com/docs)', '2026-12-23T00:00:00Z'
  )
on conflict (slug) do nothing;

notify pgrst, 'reload schema';

commit;
