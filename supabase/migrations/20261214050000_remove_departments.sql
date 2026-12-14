-- WorkTrack: remove departments completely.
-- Managers become organization-wide for attendance monitoring and correction
-- review; employees remain restricted to their own records. Existing
-- employees, attendance history, correction history, and audit logs are
-- preserved. Department rows/assignments are dropped with the tables.
--
-- Dependency ordering (corrected): every policy/function that depends on the
-- department helpers must be dropped or replaced BEFORE the helpers are
-- dropped, and profiles.department_id must go before the departments table.
--   * profiles_select_scoped + attendance_adjustments_select_scoped used
--     same_department_as_current -> dropped in section 1, recreated in 5.
--   * can_view_employee (SQL) referenced same_department_as_current ->
--     replaced in section 2.
--   * approve/reject_attendance_adjustment (plpgsql) referenced it ->
--     replaced in section 3.
--   * department_managers_select_scoped used manages_department -> dropped
--     in section 1 (this was missing originally and made this migration fail
--     deterministically at the drop-function step, so it never applied).
--   * prevent_profile_privilege_escalation / audit_change / handle_new_user
--     referenced department_id/department tables -> replaced in section 4.
-- No CASCADE is used; each dependency is removed explicitly above.

-- ---------------------------------------------------------------------------
-- 1. Drop policies that depend on department-scoped helpers (recreated below)
-- ---------------------------------------------------------------------------
drop policy if exists "profiles_select_scoped" on public.profiles;
drop policy if exists "attendance_adjustments_select_scoped" on public.attendance_adjustments;
-- Depends on private.manages_department(uuid); must be dropped before it.
-- Guarded: some environments may already have department_managers removed
-- (DROP POLICY IF EXISTS still errors when the table itself is absent).
do $$
declare
  v_policy text;
begin
  for v_policy in
    select policyname from pg_policies
    where schemaname = 'public' and tablename = 'department_managers'
  loop
    execute format('drop policy %I on public.department_managers', v_policy);
  end loop;
end
$$;

-- ---------------------------------------------------------------------------
-- 2. Organization-wide manager authorization helper
-- ---------------------------------------------------------------------------
create or replace function private.is_manager()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.role = 'manager'
      and p.employment_status = 'active'
  )
$$;
revoke all on function private.is_manager() from public;
grant execute on function private.is_manager() to authenticated, service_role;

-- Active actor may view an employee's attendance when they are the employee,
-- a manager (organization-wide), or an admin/super_admin.
create or replace function private.can_view_employee(target_profile_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles actor
    where actor.id = (select auth.uid())
      and actor.employment_status = 'active'
      and (
        actor.id = target_profile_id
        or actor.role in ('admin', 'super_admin', 'manager')
      )
  )
$$;

-- ---------------------------------------------------------------------------
-- 3. Correction review: managers are organization-wide, admins org-wide
-- ---------------------------------------------------------------------------
create or replace function public.approve_attendance_adjustment(
  p_adjustment_id uuid,
  p_reviewer_comments text default null
)
returns public.attendance_adjustments
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_adj public.attendance_adjustments;
  v_record public.attendance_records;
  v_new_in timestamptz;
  v_new_out timestamptz;
  v_now timestamptz := pg_catalog.now();
begin
  if v_actor is null or not private.is_active_authenticated() then
    raise exception 'Only an active signed-in reviewer can approve corrections' using errcode = '42501';
  end if;

  select * into v_adj from public.attendance_adjustments where id = p_adjustment_id for update;
  if not found then
    raise exception 'Correction request not found' using errcode = '23514';
  end if;
  if v_adj.status <> 'pending' then
    raise exception 'This correction request has already been reviewed' using errcode = '23514';
  end if;
  if v_adj.requested_by = v_actor then
    raise exception 'Employees cannot approve their own correction requests' using errcode = '42501';
  end if;

  select * into v_record from public.attendance_records where id = v_adj.attendance_id for update;
  if not found then
    raise exception 'Attendance record not found' using errcode = '23514';
  end if;

  if not private.is_admin() and not private.is_manager() then
    raise exception 'Not authorized to review corrections' using errcode = '42501';
  end if;

  v_new_in := coalesce(v_adj.requested_clock_in, v_record.clock_in_at);
  v_new_out := coalesce(v_adj.requested_clock_out, v_record.clock_out_at);

  if v_new_out is not null and v_new_out < v_new_in then
    raise exception 'Corrected clock-out is before corrected clock-in' using errcode = '23514';
  end if;
  if exists (
    select 1 from public.attendance_breaks b
    where b.attendance_id = v_record.id
      and (b.break_start_at < v_new_in or (v_new_out is not null and coalesce(b.break_end_at, b.break_start_at) > v_new_out))
  ) then
    raise exception 'Corrected timestamps conflict with recorded breaks' using errcode = '23514';
  end if;

  update public.attendance_records
  set clock_in_at = v_new_in,
      clock_out_at = v_new_out,
      clock_out_method = case when v_new_out is not null then coalesce(clock_out_method, 'manual') else null end,
      status = case
        when v_new_out is not null then 'corrected'
        else status
      end
  where id = v_record.id;

  update public.attendance_adjustments
  set status = 'approved', reviewed_by = v_actor, reviewed_at = v_now,
      reviewer_comments = nullif(btrim(coalesce(p_reviewer_comments, '')), '')
  where id = v_adj.id
  returning * into v_adj;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (v_actor, 'attendance.adjustment_approved', 'attendance_adjustments', v_adj.id::text,
    jsonb_build_object('attendance_id', v_record.id, 'employee_id', v_record.employee_id,
      'previous_clock_in', v_record.clock_in_at, 'previous_clock_out', v_record.clock_out_at,
      'new_clock_in', v_new_in, 'new_clock_out', v_new_out));

  return v_adj;
end
$$;

create or replace function public.reject_attendance_adjustment(
  p_adjustment_id uuid,
  p_reviewer_comments text default null
)
returns public.attendance_adjustments
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_adj public.attendance_adjustments;
  v_employee_id uuid;
  v_now timestamptz := pg_catalog.now();
begin
  if v_actor is null or not private.is_active_authenticated() then
    raise exception 'Only an active signed-in reviewer can reject corrections' using errcode = '42501';
  end if;

  select * into v_adj from public.attendance_adjustments where id = p_adjustment_id for update;
  if not found then
    raise exception 'Correction request not found' using errcode = '23514';
  end if;
  if v_adj.status <> 'pending' then
    raise exception 'This correction request has already been reviewed' using errcode = '23514';
  end if;
  if v_adj.requested_by = v_actor then
    raise exception 'Employees cannot review their own correction requests' using errcode = '42501';
  end if;

  select employee_id into v_employee_id from public.attendance_records where id = v_adj.attendance_id;
  if not private.is_admin() and not private.is_manager() then
    raise exception 'Not authorized to review corrections' using errcode = '42501';
  end if;

  update public.attendance_adjustments
  set status = 'rejected', reviewed_by = v_actor, reviewed_at = v_now,
      reviewer_comments = nullif(btrim(coalesce(p_reviewer_comments, '')), '')
  where id = v_adj.id
  returning * into v_adj;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (v_actor, 'attendance.adjustment_rejected', 'attendance_adjustments', v_adj.id::text,
    jsonb_build_object('attendance_id', v_adj.attendance_id, 'employee_id', v_employee_id));

  return v_adj;
end
$$;

-- ---------------------------------------------------------------------------
-- 4. Profile guard + audit trigger + auth provisioning: drop department refs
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
  if v_actor_id is null then
    return new;
  end if;

  select role, employment_status into v_actor_role, v_actor_status
  from public.profiles where id = v_actor_id;

  if v_actor_role is null or v_actor_status is null or v_actor_status <> 'active' then
    raise exception 'Only active profiles may modify profiles' using errcode = '42501';
  end if;

  if new.id is distinct from old.id
     or new.created_at is distinct from old.created_at
     or new.email is distinct from old.email
     or new.employee_number is distinct from old.employee_number then
    raise exception 'Profile identity fields (id, email, employee number) are immutable' using errcode = '42501';
  end if;

  if v_actor_role in ('admin', 'super_admin') then
    if old.role = 'super_admin' and v_actor_role <> 'super_admin' then
      raise exception 'Only a super_admin may modify a super_admin profile' using errcode = '42501';
    end if;
    if new.role = 'super_admin' and v_actor_role <> 'super_admin' then
      raise exception 'Only a super_admin may grant the super_admin role' using errcode = '42501';
    end if;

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

  if v_actor_id <> old.id then
    raise exception 'Users may only modify their own profile' using errcode = '42501';
  end if;
  if new.role is distinct from old.role
     or new.employment_status is distinct from old.employment_status then
    raise exception 'Role and employment status cannot be changed by the profile owner' using errcode = '42501';
  end if;

  return new;
end
$$;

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
      'employment_status_before', case when tg_op = 'UPDATE' then old.employment_status end,
      'employment_status_after', new.employment_status
    );
  elsif tg_table_name = 'organization_settings' then
    v_metadata := jsonb_build_object('name', new.name, 'timezone', new.timezone);
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values ((select auth.uid()), tg_op, tg_table_name, v_entity_id, v_metadata);
  return new;
end
$$;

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

  v_employee_number := nullif(btrim(new.raw_user_meta_data ->> 'employee_number'), '');
  if v_employee_number is null or v_employee_number !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,49}$'
     or exists (select 1 from public.profiles p where p.employee_number = v_employee_number) then
    v_employee_number := 'EMP-' || lpad(nextval('private.employee_number_seq')::text, 5, '0');
  end if;

  insert into public.profiles (id, employee_number, email, first_name, last_name)
  values (new.id, v_employee_number, v_email, v_first, v_last)
  on conflict (id) do nothing;

  return new;
end
$$;

-- ---------------------------------------------------------------------------
-- 5. Recreate scoped policies without departments, drop dept helpers/schema
-- ---------------------------------------------------------------------------
-- profiles: self, organization-wide managers, and admins may read.
create policy "profiles_select_scoped"
  on public.profiles for select to authenticated
  using (
    id = (select auth.uid())
    or private.is_admin()
    or private.is_manager()
  );

-- adjustments: requester (own), organization-wide managers, and admins.
create policy "attendance_adjustments_select_scoped"
  on public.attendance_adjustments for select to authenticated
  using (
    private.is_active_authenticated()
    and (
      requested_by = (select auth.uid())
      or private.is_admin()
      or private.is_manager()
    )
  );

drop function if exists private.same_department_as_current(uuid);
drop function if exists private.manages_department(uuid);

alter table public.profiles drop column if exists department_id;

drop table if exists public.department_managers;
drop table if exists public.departments;
