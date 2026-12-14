-- WorkTrack M1: core foundation
-- Single organization (no tenant_id). All exposed tables have RLS enabled.
-- Authorization helpers live in the private schema and are never exposed via PostgREST.

-- ---------------------------------------------------------------------------
-- Extensions & enums
-- ---------------------------------------------------------------------------
create extension if not exists pgcrypto;

create schema if not exists private;

do $$
begin
  if not exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
                 where n.nspname = 'public' and t.typname = 'app_role') then
    create type public.app_role as enum ('super_admin', 'admin', 'manager', 'employee');
  end if;

  if not exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
                 where n.nspname = 'public' and t.typname = 'employment_status') then
    create type public.employment_status as enum ('active', 'inactive', 'suspended');
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Sequence used to generate employee numbers for auth-created profiles
-- ---------------------------------------------------------------------------
create sequence if not exists private.employee_number_seq;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table if not exists public.organization_settings (
  id integer primary key default 1 check (id = 1), -- exactly one row, ever
  name text not null check (char_length(btrim(name)) > 0),
  timezone text not null default 'Asia/Manila' check (char_length(btrim(timezone)) > 0),
  workday_start_time time not null default time '08:00',
  workday_end_time time not null default time '17:00',
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint organization_settings_workday_window check (workday_end_time > workday_start_time)
);

create table if not exists public.departments (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) > 0),
  code text not null check (char_length(btrim(code)) > 0),
  description text,
  is_active boolean not null default true,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists departments_name_lower_unique_idx on public.departments (lower(btrim(name)));
create unique index if not exists departments_code_upper_unique_idx on public.departments (upper(btrim(code)));

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  employee_number text not null unique check (char_length(btrim(employee_number)) > 0),
  email text not null unique check (char_length(btrim(email)) > 0),
  first_name text not null default '' check (char_length(first_name) <= 100),
  last_name text not null default '' check (char_length(last_name) <= 100),
  display_name text check (display_name is null or char_length(btrim(display_name)) > 0),
  phone text,
  job_title text,
  avatar_url text,
  department_id uuid references public.departments (id) on delete restrict,
  role public.app_role not null default 'employee',
  employment_status public.employment_status not null default 'active',
  hired_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.department_managers (
  id uuid primary key default gen_random_uuid(),
  department_id uuid not null references public.departments (id) on delete restrict,
  profile_id uuid not null references public.profiles (id) on delete restrict,
  assigned_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint department_managers_pair_unique unique (department_id, profile_id)
);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles (id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- Cross references that could not be declared inline
alter table public.organization_settings
  add constraint organization_settings_updated_by_fk
  foreign key (updated_by) references public.profiles (id) on delete set null;

alter table public.departments
  add constraint departments_created_by_fk
  foreign key (created_by) references public.profiles (id) on delete set null;

create index if not exists profiles_department_id_idx on public.profiles (department_id);
create index if not exists profiles_role_idx on public.profiles (role);
create index if not exists profiles_employment_status_idx on public.profiles (employment_status);
create index if not exists department_managers_department_id_idx on public.department_managers (department_id);
create index if not exists department_managers_profile_id_idx on public.department_managers (profile_id);
create index if not exists audit_logs_actor_id_idx on public.audit_logs (actor_id);
create index if not exists audit_logs_created_at_idx on public.audit_logs (created_at desc);

-- ---------------------------------------------------------------------------
-- Private authorization helpers (SECURITY DEFINER, pinned search_path)
-- ---------------------------------------------------------------------------
revoke all on schema private from public;

create or replace function private.current_role()
returns public.app_role
language sql stable security definer set search_path = ''
as $$
  select p.role
  from public.profiles p
  where p.id = (select auth.uid())
$$;

create or replace function private.is_active_authenticated()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.employment_status = 'active'
  )
$$;

create or replace function private.is_super_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.role = 'super_admin'
      and p.employment_status = 'active'
  )
$$;

create or replace function private.is_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.role in ('super_admin', 'admin')
      and p.employment_status = 'active'
  )
$$;

create or replace function private.manages_department(target_department_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.department_managers dm
    join public.profiles p on p.id = dm.profile_id
    where dm.profile_id = (select auth.uid())
      and dm.department_id = target_department_id
      and p.employment_status = 'active'
  )
$$;

create or replace function private.same_department_as_current(target_profile_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles current_profile
    join public.profiles target_profile on target_profile.id = target_profile_id
    where current_profile.id = (select auth.uid())
      and current_profile.department_id is not null
      and current_profile.department_id = target_profile.department_id
      and exists (
        select 1 from public.department_managers dm
        where dm.profile_id = current_profile.id
          and dm.department_id = current_profile.department_id
      )
  )
$$;

-- Only authenticated users (and the service role) may execute helpers.
-- anon receives nothing: unauthenticated API access must not reach them.
revoke all on function private.current_role() from public;
revoke all on function private.is_active_authenticated() from public;
revoke all on function private.is_super_admin() from public;
revoke all on function private.is_admin() from public;
revoke all on function private.manages_department(uuid) from public;
revoke all on function private.same_department_as_current(uuid) from public;

grant usage on schema private to authenticated, service_role;
grant execute on function private.current_role() to authenticated, service_role;
grant execute on function private.is_active_authenticated() to authenticated, service_role;
grant execute on function private.is_super_admin() to authenticated, service_role;
grant execute on function private.is_admin() to authenticated, service_role;
grant execute on function private.manages_department(uuid) to authenticated, service_role;
grant execute on function private.same_department_as_current(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- updated_at maintenance
-- ---------------------------------------------------------------------------
create or replace function private.set_updated_at()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end
$$;
revoke all on function private.set_updated_at() from public;

create trigger trg_organization_settings_updated_at
  before update on public.organization_settings
  for each row execute function private.set_updated_at();
create trigger trg_departments_updated_at
  before update on public.departments
  for each row execute function private.set_updated_at();
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function private.set_updated_at();
create trigger trg_department_managers_updated_at
  before update on public.department_managers
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- Profile creation from Supabase Auth (never trusts role from user metadata)
-- ---------------------------------------------------------------------------
create or replace function private.handle_new_user()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_email text := pg_catalog.lower(pg_catalog.btrim(coalesce(new.email, '')));
  v_first text := '';
  v_last text := '';
  v_full text := '';
  v_employee_number text;
  v_department_id uuid;
begin
  if new.email is null then
    return new;
  end if;

  v_full := btrim(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', ''));
  if char_length(v_full) > 0 then
    v_first := split_part(v_full, ' ', 1);
    v_last := btrim(substr(v_full, char_length(v_first) + 1));
  end if;
  v_first := coalesce(nullif(btrim(new.raw_user_meta_data ->> 'first_name'), ''), v_first);
  v_last := coalesce(nullif(btrim(new.raw_user_meta_data ->> 'last_name'), ''), v_last);

  -- Employee number: accept a well-formed supplied value, otherwise generate one.
  v_employee_number := nullif(btrim(new.raw_user_meta_data ->> 'employee_number'), '');
  if v_employee_number is null or v_employee_number !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,49}$'
     or exists (select 1 from public.profiles p where p.employee_number = v_employee_number) then
    v_employee_number := 'EMP-' || lpad(nextval('private.employee_number_seq')::text, 5, '0');
  end if;

  -- Optional department lookup by code from admin-provisioned metadata.
  if new.raw_user_meta_data ->> 'department_code' is not null then
    select d.id into v_department_id
    from public.departments d
    where upper(btrim(d.code)) = upper(btrim(new.raw_user_meta_data ->> 'department_code'))
    limit 1;
  end if;

  insert into public.profiles (id, employee_number, email, first_name, last_name, department_id)
  values (new.id, v_employee_number, v_email, v_first, v_last, v_department_id)
  on conflict (id) do nothing; -- idempotent; role always defaults to 'employee'

  return new;
end
$$;
revoke all on function private.handle_new_user() from public;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- ---------------------------------------------------------------------------
-- Privilege-escalation guard on profiles
-- ---------------------------------------------------------------------------
create or replace function private.prevent_profile_privilege_escalation()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor_id uuid := (select auth.uid());
  v_actor_role public.app_role;
  v_actor_status public.employment_status;
  v_active_super_admins integer;
begin
  -- Service role / direct postgres operations (bootstrap, migrations) bypass
  -- the guard: auth.uid() is null for those actors.
  if v_actor_id is null then
    return new;
  end if;

  select role, employment_status into v_actor_role, v_actor_status
  from public.profiles where id = v_actor_id;

  if v_actor_role is null or v_actor_status is null or v_actor_status <> 'active' then
    raise exception 'Only active profiles may modify profiles' using errcode = '42501';
  end if;

  -- Immutable identity fields for everyone, admins included.
  if new.id is distinct from old.id
     or new.created_at is distinct from old.created_at
     or new.email is distinct from old.email
     or new.employee_number is distinct from old.employee_number then
    raise exception 'Profile identity fields (id, email, employee number) are immutable' using errcode = '42501';
  end if;

  if v_actor_role in ('admin', 'super_admin') then
    -- Only a super_admin may grant or revoke the super_admin role, and only
    -- a super_admin may modify a super_admin profile.
    if old.role = 'super_admin' and v_actor_role <> 'super_admin' then
      raise exception 'Only a super_admin may modify a super_admin profile' using errcode = '42501';
    end if;
    if new.role = 'super_admin' and v_actor_role <> 'super_admin' then
      raise exception 'Only a super_admin may grant the super_admin role' using errcode = '42501';
    end if;

    -- The organization must always retain at least one active super_admin.
    if old.role = 'super_admin'
       and (new.role is distinct from 'super_admin' or new.employment_status is distinct from 'active') then
      select count(*) into v_active_super_admins
      from public.profiles p
      where p.role = 'super_admin' and p.employment_status = 'active';
      if v_active_super_admins <= 1 then
        raise exception 'Cannot remove or deactivate the last active super_admin' using errcode = '42501';
      end if;
    end if;

    return new;
  end if;

  -- Managers and employees may only update their own non-privileged fields.
  if v_actor_id <> old.id then
    raise exception 'Users may only modify their own profile' using errcode = '42501';
  end if;
  if new.role is distinct from old.role
     or new.department_id is distinct from old.department_id
     or new.employment_status is distinct from old.employment_status then
    raise exception 'Role, department, and employment status cannot be changed by the profile owner' using errcode = '42501';
  end if;

  return new;
end
$$;
revoke all on function private.prevent_profile_privilege_escalation() from public;

-- Trigger fires before set_updated_at so guards run on the incoming row.
create trigger trg_profiles_prevent_privilege_escalation
  before update on public.profiles
  for each row execute function private.prevent_profile_privilege_escalation();

-- ---------------------------------------------------------------------------
-- Audit logging of administrative changes
-- ---------------------------------------------------------------------------
create or replace function private.audit_change()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_metadata jsonb := '{}'::jsonb;
  v_entity_id text;
begin
  if tg_op = 'DELETE' then
    v_entity_id := coalesce(old.id::text, '');
    if tg_table_name = 'profiles' then
      v_metadata := jsonb_build_object('email', old.email, 'role', old.role, 'employment_status', old.employment_status);
    end if;
    insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
    values ((select auth.uid()), tg_op, tg_table_name, v_entity_id, v_metadata);
    return old;
  end if;

  v_entity_id := coalesce(new.id::text, '');
  if tg_table_name = 'profiles' then
    v_metadata := jsonb_build_object(
      'email', new.email,
      'role_before', case when tg_op = 'UPDATE' then old.role end,
      'role_after', new.role,
      'department_before', case when tg_op = 'UPDATE' then old.department_id end,
      'department_after', new.department_id,
      'employment_status_before', case when tg_op = 'UPDATE' then old.employment_status end,
      'employment_status_after', new.employment_status
    );
  elsif tg_table_name = 'department_managers' then
    v_metadata := jsonb_build_object('department_id', new.department_id, 'profile_id', new.profile_id);
  elsif tg_table_name = 'departments' then
    v_metadata := jsonb_build_object('name', new.name, 'code', new.code, 'is_active', new.is_active);
  elsif tg_table_name = 'organization_settings' then
    v_metadata := jsonb_build_object('name', new.name, 'timezone', new.timezone);
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values ((select auth.uid()), tg_op, tg_table_name, v_entity_id, v_metadata);
  return new;
end
$$;
revoke all on function private.audit_change() from public;

create trigger trg_profiles_audit
  after insert or update or delete on public.profiles
  for each row execute function private.audit_change();
create trigger trg_departments_audit
  after insert or update or delete on public.departments
  for each row execute function private.audit_change();
create trigger trg_organization_settings_audit
  after insert or update or delete on public.organization_settings
  for each row execute function private.audit_change();
create trigger trg_department_managers_audit
  after insert or update or delete on public.department_managers
  for each row execute function private.audit_change();

-- ---------------------------------------------------------------------------
-- Grants: explicit, least-privilege. anon receives nothing on app tables.
-- ---------------------------------------------------------------------------
revoke all on public.organization_settings from public, anon, authenticated;
revoke all on public.departments from public, anon, authenticated;
revoke all on public.profiles from public, anon, authenticated;
revoke all on public.department_managers from public, anon, authenticated;
revoke all on public.audit_logs from public, anon, authenticated;

grant select, update on public.organization_settings to authenticated;
grant select, insert, update, delete on public.departments to authenticated;
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.department_managers to authenticated;
grant select on public.audit_logs to authenticated;

grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema private to service_role;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.organization_settings enable row level security;
alter table public.departments enable row level security;
alter table public.profiles enable row level security;
alter table public.department_managers enable row level security;
alter table public.audit_logs enable row level security;

-- organization_settings: readable by active staff; writable by super_admin only.
create policy "organization_settings_select_active"
  on public.organization_settings for select to authenticated
  using (private.is_active_authenticated());
create policy "organization_settings_update_super_admin"
  on public.organization_settings for update to authenticated
  using (private.is_super_admin())
  with check (private.is_super_admin());

-- departments: readable by active staff; writable by admin/super_admin only.
create policy "departments_select_active"
  on public.departments for select to authenticated
  using (private.is_active_authenticated());
create policy "departments_insert_admin"
  on public.departments for insert to authenticated
  with check (private.is_admin());
create policy "departments_update_admin"
  on public.departments for update to authenticated
  using (private.is_admin())
  with check (private.is_admin());
create policy "departments_delete_admin"
  on public.departments for delete to authenticated
  using (private.is_admin());

-- profiles: self, admins, and department managers (own department) may read.
-- Updates: self (guarded by trigger) or admin/super_admin.
-- No INSERT policy: rows are created by the auth trigger / service role.
-- No DELETE policy for regular users: super_admin only (usually cascade via auth.users).
create policy "profiles_select_scoped"
  on public.profiles for select to authenticated
  using (
    id = (select auth.uid())
    or private.is_admin()
    or private.same_department_as_current(id)
  );
create policy "profiles_update_self_or_admin"
  on public.profiles for update to authenticated
  using (
    id = (select auth.uid()) and private.is_active_authenticated()
    or private.is_admin()
  )
  with check (
    id = (select auth.uid()) and private.is_active_authenticated()
    or private.is_admin()
  );
create policy "profiles_delete_super_admin"
  on public.profiles for delete to authenticated
  using (private.is_super_admin());

-- department_managers: visible to the manager, admins, and co-managers of
-- the same department; writable by admin/super_admin only.
create policy "department_managers_select_scoped"
  on public.department_managers for select to authenticated
  using (
    profile_id = (select auth.uid())
    or private.is_admin()
    or private.manages_department(department_id)
  );
create policy "department_managers_insert_admin"
  on public.department_managers for insert to authenticated
  with check (private.is_admin());
create policy "department_managers_update_admin"
  on public.department_managers for update to authenticated
  using (private.is_admin())
  with check (private.is_admin());
create policy "department_managers_delete_admin"
  on public.department_managers for delete to authenticated
  using (private.is_admin());

-- audit_logs: admins/super_admins may read; all writes happen via triggers.
create policy "audit_logs_select_admin"
  on public.audit_logs for select to authenticated
  using (private.is_admin());
