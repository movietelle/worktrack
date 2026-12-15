-- WorkTrack: GitHub App integration and activity synchronization.
-- Single-organization GitHub App: one installation is expected in practice,
-- but installations are keyed by GitHub's stable installation ID so a
-- reconnect/removal never collides with employee/profile data.
--
-- Security model (mirrors attendance):
-- * Browser clients (authenticated) receive SELECT-only grants; RLS decides
--   which rows each role may read. Raw webhook payloads and install states
--   are admin/service-role only.
-- * Every authenticated write goes through a SECURITY DEFINER RPC that
--   re-checks that the actor is an *active* admin and writes an audit row.
-- * Privileged GitHub operations (token minting, API calls, webhook
--   ingestion, reconciliation) run server-side with the service role.

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type public.github_installation_status as enum ('active', 'suspended', 'removed');
create type public.github_delivery_status as enum ('received', 'processing', 'processed', 'failed', 'ignored');
create type public.github_sync_status as enum ('never', 'running', 'succeeded', 'failed', 'partial');
create type public.github_sync_kind as enum ('repositories', 'reconciliation', 'manual');
create type public.github_activity_type as enum (
  'commit', 'pull_request', 'pull_request_review', 'issue', 'issue_comment', 'release'
);
create type public.github_activity_source as enum ('webhook', 'reconciliation');

-- ---------------------------------------------------------------------------
-- Installation
-- ---------------------------------------------------------------------------
create table if not exists public.github_installations (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  github_installation_id bigint not null unique check (github_installation_id > 0),
  github_app_id bigint check (github_app_id is null or github_app_id > 0),
  account_id bigint not null check (account_id > 0),
  account_login text not null check (char_length(btrim(account_login)) > 0),
  account_type text not null check (account_type in ('Organization', 'User')),
  status public.github_installation_status not null default 'active',
  app_slug text,
  suspended_at timestamptz,
  removed_at timestamptz,
  last_synced_at timestamptz,
  last_sync_error text,
  last_sync_status public.github_sync_status not null default 'never',
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);
create index if not exists github_installations_status_idx
  on public.github_installations (status);

-- ---------------------------------------------------------------------------
-- Repositories (keyed by GitHub's immutable repository ID; renames update
-- the same row instead of creating duplicates)
-- ---------------------------------------------------------------------------
create table if not exists public.github_repositories (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  github_repository_id bigint not null unique check (github_repository_id > 0),
  installation_id uuid not null references public.github_installations (id) on delete cascade,
  name text not null check (char_length(btrim(name)) > 0),
  full_name text not null check (char_length(btrim(full_name)) > 0),
  owner_login text not null check (char_length(btrim(owner_login)) > 0),
  owner_github_id bigint check (owner_github_id is null or owner_github_id > 0),
  default_branch text,
  visibility text check (visibility is null or visibility in ('public', 'private', 'internal')),
  is_archived boolean not null default false,
  sync_enabled boolean not null default true,
  removed_at timestamptz,
  last_synced_at timestamptz,
  last_activity_at timestamptz,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);
create index if not exists github_repositories_installation_idx
  on public.github_repositories (installation_id);
create index if not exists github_repositories_sync_enabled_idx
  on public.github_repositories (sync_enabled) where removed_at is null;
create index if not exists github_repositories_full_name_idx
  on public.github_repositories (lower(full_name));

-- ---------------------------------------------------------------------------
-- GitHub identities seen in activity, and the admin-controlled mapping to
-- employees. Identity is keyed by GitHub's immutable user ID; usernames are
-- display snapshots that follow renames.
-- ---------------------------------------------------------------------------
create table if not exists public.github_identities (
  github_user_id bigint primary key check (github_user_id > 0),
  username text not null check (char_length(btrim(username)) > 0),
  avatar_url text,
  first_seen_at timestamptz not null default pg_catalog.now(),
  last_seen_at timestamptz not null default pg_catalog.now(),
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

create table if not exists public.employee_github_identities (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  employee_id uuid not null unique references public.profiles (id) on delete cascade,
  github_user_id bigint not null unique
    references public.github_identities (github_user_id) on delete restrict,
  github_username text not null check (char_length(btrim(github_username)) > 0),
  linked_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);
create index if not exists employee_github_identities_employee_idx
  on public.employee_github_identities (employee_id);

-- ---------------------------------------------------------------------------
-- Webhook deliveries: the durable ingestion queue. The raw payload is kept
-- only so a failed delivery can be diagnosed and replayed; a scheduled job
-- (private.purge_github_webhook_payloads) blanks payloads older than the
-- retention window. Deduplication is by GitHub's delivery ID.
-- ---------------------------------------------------------------------------
create table if not exists public.github_webhook_deliveries (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  delivery_id text not null unique check (char_length(btrim(delivery_id)) > 0),
  event_type text not null check (char_length(btrim(event_type)) > 0),
  action text,
  github_installation_id bigint,
  github_repository_id bigint,
  payload jsonb not null,
  payload_hash text not null check (char_length(payload_hash) > 0),
  status public.github_delivery_status not null default 'received',
  attempts integer not null default 0 check (attempts >= 0),
  last_error text,
  received_at timestamptz not null default pg_catalog.now(),
  processed_at timestamptz,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);
comment on table public.github_webhook_deliveries is
  'Durable webhook ingestion queue. Raw payloads are retention-limited (see private.purge_github_webhook_payloads) and only readable by admins.';
create index if not exists github_webhook_deliveries_status_received_idx
  on public.github_webhook_deliveries (status, received_at);
create index if not exists github_webhook_deliveries_received_idx
  on public.github_webhook_deliveries (received_at desc);
create index if not exists github_webhook_deliveries_installation_idx
  on public.github_webhook_deliveries (github_installation_id);

-- ---------------------------------------------------------------------------
-- Normalized activity. One row per meaningful event; dedupe_key is stable
-- across webhook redelivery and reconciliation backfill, so reprocessing
-- never creates duplicates.
-- ---------------------------------------------------------------------------
create table if not exists public.github_activities (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  dedupe_key text not null unique check (char_length(btrim(dedupe_key)) > 0),
  activity_type public.github_activity_type not null,
  action text,
  repository_id uuid references public.github_repositories (id) on delete set null,
  github_repository_id bigint,
  github_installation_id bigint,
  github_actor_id bigint,
  github_username text,
  employee_id uuid references public.profiles (id) on delete set null,
  external_ref_type text check (
    external_ref_type is null
    or external_ref_type in ('commit', 'pull_request', 'pull_request_review', 'issue', 'issue_comment', 'release')
  ),
  external_ref_id bigint,
  external_ref_number integer,
  external_ref_url text,
  title text check (title is null or char_length(title) <= 500),
  occurred_at timestamptz not null,
  source public.github_activity_source not null default 'webhook',
  webhook_delivery_id uuid references public.github_webhook_deliveries (id) on delete set null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  constraint github_activities_actor_consistency check (
    (github_actor_id is null and github_username is null)
    or (github_actor_id is not null and github_username is not null)
  )
);
create index if not exists github_activities_employee_occurred_idx
  on public.github_activities (employee_id, occurred_at desc);
create index if not exists github_activities_occurred_idx
  on public.github_activities (occurred_at desc);
create index if not exists github_activities_actor_occurred_idx
  on public.github_activities (github_actor_id, occurred_at desc);
create index if not exists github_activities_repository_occurred_idx
  on public.github_activities (repository_id, occurred_at desc);
create index if not exists github_activities_unmapped_idx
  on public.github_activities (occurred_at desc) where employee_id is null and github_actor_id is not null;

-- ---------------------------------------------------------------------------
-- Synchronization runs (repository sync + reconciliation diagnostics)
-- ---------------------------------------------------------------------------
create table if not exists public.github_sync_runs (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  installation_id uuid references public.github_installations (id) on delete set null,
  kind public.github_sync_kind not null,
  status public.github_sync_status not null default 'running'
    check (status in ('running', 'succeeded', 'failed', 'partial')),
  actor_id uuid references public.profiles (id) on delete set null,
  started_at timestamptz not null default pg_catalog.now(),
  finished_at timestamptz,
  error text,
  stats jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default pg_catalog.now()
);
create index if not exists github_sync_runs_started_idx
  on public.github_sync_runs (started_at desc);
create index if not exists github_sync_runs_installation_idx
  on public.github_sync_runs (installation_id, started_at desc);

-- ---------------------------------------------------------------------------
-- One-time installation callback states. Only the SHA-256 hash of the state
-- token issued to the initiating admin is stored; states are single-use and
-- expire quickly, which prevents forged/replayed callbacks.
-- ---------------------------------------------------------------------------
create table if not exists public.github_install_states (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  state_hash text not null unique check (char_length(state_hash) > 0),
  initiated_by uuid not null references public.profiles (id) on delete cascade,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default pg_catalog.now(),
  constraint github_install_states_unconsumed_expiry check (
    consumed_at is null or consumed_at <= expires_at + interval '1 day'
  )
);
create index if not exists github_install_states_expires_idx
  on public.github_install_states (expires_at);

-- updated_at maintenance (reuses the existing trigger function)
create trigger trg_github_installations_updated_at
  before update on public.github_installations
  for each row execute function private.set_updated_at();
create trigger trg_github_repositories_updated_at
  before update on public.github_repositories
  for each row execute function private.set_updated_at();
create trigger trg_github_identities_updated_at
  before update on public.github_identities
  for each row execute function private.set_updated_at();
create trigger trg_employee_github_identities_updated_at
  before update on public.employee_github_identities
  for each row execute function private.set_updated_at();
create trigger trg_github_webhook_deliveries_updated_at
  before update on public.github_webhook_deliveries
  for each row execute function private.set_updated_at();
create trigger trg_github_activities_updated_at
  before update on public.github_activities
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- Authorization helper: active manager-or-admin (organization-wide
-- read-only GitHub monitoring). private.is_admin() already requires active.
-- ---------------------------------------------------------------------------
create or replace function private.is_manager_or_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.role in ('manager', 'admin', 'super_admin')
      and p.employment_status = 'active'
  )
$$;
revoke all on function private.is_manager_or_admin() from public;
grant execute on function private.is_manager_or_admin() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Admin RPCs (authenticated writes). Authorization is re-checked inside;
-- each mutation writes an audit_logs row.
-- ---------------------------------------------------------------------------
create or replace function public.set_employee_github_identity(
  p_employee_id uuid,
  p_github_user_id bigint,
  p_github_username text
)
returns public.employee_github_identities
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_username text := pg_catalog.btrim(coalesce(p_github_username, ''));
  v_mapping public.employee_github_identities;
begin
  if v_actor is null or not private.is_admin() then
    raise exception 'Only an active administrator can link GitHub identities' using errcode = '42501';
  end if;
  if p_employee_id is null or not exists (select 1 from public.profiles where id = p_employee_id) then
    raise exception 'Employee not found' using errcode = '23514';
  end if;
  if p_github_user_id is null or p_github_user_id <= 0 then
    raise exception 'A valid GitHub user ID is required' using errcode = '23514';
  end if;
  if char_length(v_username) = 0 or char_length(v_username) > 100 or v_username ~ '\s' then
    raise exception 'A valid GitHub username is required' using errcode = '23514';
  end if;
  if exists (
    select 1 from public.employee_github_identities m
    where m.github_user_id = p_github_user_id and m.employee_id <> p_employee_id
  ) then
    raise exception 'This GitHub identity is already linked to another employee' using errcode = '23505';
  end if;

  insert into public.github_identities (github_user_id, username, last_seen_at)
  values (p_github_user_id, v_username, pg_catalog.now())
  on conflict (github_user_id) do update
    set username = excluded.username, last_seen_at = excluded.last_seen_at;

  insert into public.employee_github_identities (employee_id, github_user_id, github_username, linked_by)
  values (p_employee_id, p_github_user_id, v_username, v_actor)
  on conflict (employee_id) do update
    set github_user_id = excluded.github_user_id,
        github_username = excluded.github_username,
        linked_by = excluded.linked_by
  returning * into v_mapping;

  -- Backfill attribution for activity already recorded under this identity.
  update public.github_activities
  set employee_id = p_employee_id
  where github_actor_id = p_github_user_id and employee_id is distinct from p_employee_id;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (v_actor, 'github.identity_linked', 'employee_github_identities', v_mapping.id::text,
    jsonb_build_object('employee_id', p_employee_id, 'github_user_id', p_github_user_id, 'github_username', v_username));

  return v_mapping;
exception
  when unique_violation then
    raise exception 'This GitHub identity is already linked to another employee' using errcode = '23505';
end
$$;

create or replace function public.clear_employee_github_identity(
  p_employee_id uuid
)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_mapping public.employee_github_identities;
begin
  if v_actor is null or not private.is_admin() then
    raise exception 'Only an active administrator can unlink GitHub identities' using errcode = '42501';
  end if;

  select * into v_mapping from public.employee_github_identities where employee_id = p_employee_id;
  if not found then
    return false;
  end if;

  delete from public.employee_github_identities where employee_id = p_employee_id;

  update public.github_activities
  set employee_id = null
  where github_actor_id = v_mapping.github_user_id and employee_id = p_employee_id;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (v_actor, 'github.identity_unlinked', 'employee_github_identities', v_mapping.id::text,
    jsonb_build_object('employee_id', p_employee_id, 'github_user_id', v_mapping.github_user_id, 'github_username', v_mapping.github_username));

  return true;
end
$$;

create or replace function public.set_github_repository_sync_enabled(
  p_repository_id uuid,
  p_sync_enabled boolean
)
returns public.github_repositories
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_repo public.github_repositories;
begin
  if v_actor is null or not private.is_admin() then
    raise exception 'Only an active administrator can change repository synchronization' using errcode = '42501';
  end if;

  update public.github_repositories
  set sync_enabled = p_sync_enabled
  where id = p_repository_id
  returning * into v_repo;
  if not found then
    raise exception 'Repository not found' using errcode = '23514';
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (v_actor, 'github.repository_sync_toggled', 'github_repositories', v_repo.id::text,
    jsonb_build_object('github_repository_id', v_repo.github_repository_id, 'full_name', v_repo.full_name, 'sync_enabled', p_sync_enabled));

  return v_repo;
end
$$;

create or replace function public.retry_github_webhook_delivery(
  p_delivery_uuid uuid
)
returns public.github_webhook_deliveries
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_delivery public.github_webhook_deliveries;
begin
  if v_actor is null or not private.is_admin() then
    raise exception 'Only an active administrator can retry webhook deliveries' using errcode = '42501';
  end if;

  update public.github_webhook_deliveries
  set status = 'received', attempts = 0, last_error = null, processed_at = null
  where id = p_delivery_uuid and status in ('failed', 'ignored')
  returning * into v_delivery;
  if not found then
    raise exception 'Delivery not found or not retryable' using errcode = '23514';
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (v_actor, 'github.webhook_delivery_retried', 'github_webhook_deliveries', v_delivery.id::text,
    jsonb_build_object('delivery_id', v_delivery.delivery_id, 'event_type', v_delivery.event_type));

  return v_delivery;
end
$$;

-- ---------------------------------------------------------------------------
-- Service-role-only helpers used by server-side GitHub processing.
-- ---------------------------------------------------------------------------
create or replace function private.consume_github_install_state(
  p_state_hash text
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_initiator uuid;
begin
  update public.github_install_states
  set consumed_at = pg_catalog.now()
  where state_hash = p_state_hash
    and consumed_at is null
    and expires_at > pg_catalog.now()
  returning initiated_by into v_initiator;
  return v_initiator;
end
$$;

create or replace function private.purge_github_webhook_payloads(
  p_retention_days integer default 30
)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_count integer;
begin
  with purged as (
    update public.github_webhook_deliveries
    set payload = '{}'::jsonb
    where status in ('processed', 'ignored')
      and received_at < pg_catalog.now() - make_interval(days => greatest(coalesce(p_retention_days, 30), 1))
      and payload <> '{}'::jsonb
    returning id
  )
  select count(*) into v_count from purged;
  return v_count;
end
$$;

create or replace function private.set_github_installation_status(
  p_github_installation_id bigint,
  p_status public.github_installation_status
)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  update public.github_installations
  set status = p_status,
      suspended_at = case when p_status = 'suspended' then pg_catalog.now() else suspended_at end,
      removed_at = case when p_status = 'removed' then pg_catalog.now() else removed_at end
  where github_installation_id = p_github_installation_id
  returning id into v_id;
  if v_id is null then
    return false;
  end if;
  if p_status = 'removed' then
    update public.github_repositories
    set removed_at = pg_catalog.now(), sync_enabled = false
    where installation_id = v_id and removed_at is null;
  end if;
  return true;
end
$$;

revoke all on function public.set_employee_github_identity(uuid, bigint, text) from public;
revoke all on function public.clear_employee_github_identity(uuid) from public;
revoke all on function public.set_github_repository_sync_enabled(uuid, boolean) from public;
revoke all on function public.retry_github_webhook_delivery(uuid) from public;
revoke all on function private.consume_github_install_state(text) from public;
revoke all on function private.purge_github_webhook_payloads(integer) from public;
revoke all on function private.set_github_installation_status(bigint, public.github_installation_status) from public;

grant execute on function public.set_employee_github_identity(uuid, bigint, text) to authenticated;
grant execute on function public.clear_employee_github_identity(uuid) to authenticated;
grant execute on function public.set_github_repository_sync_enabled(uuid, boolean) to authenticated;
grant execute on function public.retry_github_webhook_delivery(uuid) to authenticated;
grant execute on function private.consume_github_install_state(text) to service_role;
grant execute on function private.purge_github_webhook_payloads(integer) to service_role;
grant execute on function private.set_github_installation_status(bigint, public.github_installation_status) to service_role;

-- ---------------------------------------------------------------------------
-- Grants: explicit, least-privilege. anon receives nothing.
-- Authenticated users get SELECT only; writes go through the RPCs above or
-- the service role. Install states get no authenticated grant at all.
-- ---------------------------------------------------------------------------
revoke all on public.github_installations from public, anon, authenticated;
revoke all on public.github_repositories from public, anon, authenticated;
revoke all on public.github_identities from public, anon, authenticated;
revoke all on public.employee_github_identities from public, anon, authenticated;
revoke all on public.github_webhook_deliveries from public, anon, authenticated;
revoke all on public.github_activities from public, anon, authenticated;
revoke all on public.github_sync_runs from public, anon, authenticated;
revoke all on public.github_install_states from public, anon, authenticated;

grant select on public.github_installations to authenticated;
grant select on public.github_repositories to authenticated;
grant select on public.github_identities to authenticated;
grant select on public.employee_github_identities to authenticated;
grant select on public.github_webhook_deliveries to authenticated;
grant select on public.github_activities to authenticated;
grant select on public.github_sync_runs to authenticated;
grant select, insert, update, delete on public.github_installations to service_role;
grant select, insert, update, delete on public.github_repositories to service_role;
grant select, insert, update, delete on public.github_identities to service_role;
grant select, insert, update, delete on public.employee_github_identities to service_role;
grant select, insert, update, delete on public.github_webhook_deliveries to service_role;
grant select, insert, update, delete on public.github_activities to service_role;
grant select, insert, update, delete on public.github_sync_runs to service_role;
grant select, insert, update, delete on public.github_install_states to service_role;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.github_installations enable row level security;
alter table public.github_repositories enable row level security;
alter table public.github_identities enable row level security;
alter table public.employee_github_identities enable row level security;
alter table public.github_webhook_deliveries enable row level security;
alter table public.github_activities enable row level security;
alter table public.github_sync_runs enable row level security;
alter table public.github_install_states enable row level security;

-- Installations, identities, mappings, deliveries (raw payloads), sync
-- runs: active admins/super_admins only. Managers and employees never see
-- privileged integration records.
create policy "github_installations_select_admin"
  on public.github_installations for select to authenticated
  using (private.is_admin());
create policy "github_identities_select_admin"
  on public.github_identities for select to authenticated
  using (private.is_admin());
create policy "github_webhook_deliveries_select_admin"
  on public.github_webhook_deliveries for select to authenticated
  using (private.is_admin());
create policy "github_sync_runs_select_admin"
  on public.github_sync_runs for select to authenticated
  using (private.is_admin());
create policy "employee_github_identities_select_admin_or_self"
  on public.employee_github_identities for select to authenticated
  using (
    private.is_admin()
    or (employee_id = (select auth.uid()) and private.is_active_authenticated())
  );

-- Repositories: organization-wide read-only monitoring for managers and
-- above; employees have no repository access.
create policy "github_repositories_select_manager_or_admin"
  on public.github_repositories for select to authenticated
  using (private.is_manager_or_admin());

-- Activities: attributed activity is visible to managers/admins
-- (organization-wide monitoring, including unattributed rows so gaps are
-- visible) and to the employee it is attributed to. Nobody else.
create policy "github_activities_select_scoped"
  on public.github_activities for select to authenticated
  using (
    private.is_manager_or_admin()
    or (employee_id = (select auth.uid()) and private.is_active_authenticated())
  );

-- github_install_states: intentionally no policies (service role only;
-- service_role bypasses RLS).
