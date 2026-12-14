-- WorkTrack M2: manual attendance and Daily Time Record (DTR).
-- MVP limitation: exactly one attendance record per employee per workday
-- (unique employee_id + work_date). Multiple shifts per day arrive later.
-- All mutations happen through SECURITY DEFINER RPCs in the public schema;
-- authenticated users receive SELECT-only table grants and EXECUTE on the RPCs.

create type public.attendance_method as enum ('manual');
create type public.attendance_status as enum ('in_progress', 'completed', 'incomplete', 'corrected');
create type public.attendance_adjustment_status as enum ('pending', 'approved', 'rejected');

create table if not exists public.attendance_records (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  employee_id uuid not null references public.profiles (id) on delete restrict,
  work_date date not null,
  clock_in_at timestamptz not null,
  clock_out_at timestamptz,
  clock_in_method public.attendance_method not null default 'manual',
  clock_out_method public.attendance_method,
  status public.attendance_status not null default 'in_progress',
  notes text,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  -- One record per employee per workday (MVP restriction).
  constraint attendance_records_employee_day_unique unique (employee_id, work_date),
  constraint attendance_records_clock_order check (
    clock_out_at is null or clock_out_at >= clock_in_at
  ),
  constraint attendance_records_status_consistency check (
    (status = 'in_progress' and clock_out_at is null)
    or (status = 'incomplete' and clock_out_at is null)
    or (status in ('completed', 'corrected') and clock_out_at is not null)
  ),
  constraint attendance_records_clock_out_method_consistency check (
    (clock_out_at is null and clock_out_method is null)
    or (clock_out_at is not null and clock_out_method is not null)
  )
);
create index if not exists attendance_records_employee_id_idx on public.attendance_records (employee_id);
create index if not exists attendance_records_work_date_idx on public.attendance_records (work_date);
create index if not exists attendance_records_status_idx on public.attendance_records (status);

create table if not exists public.attendance_breaks (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  attendance_id uuid not null references public.attendance_records (id) on delete restrict,
  break_type text not null default 'break'
    check (break_type in ('break', 'lunch', 'personal')),
  break_start_at timestamptz not null,
  break_end_at timestamptz,
  created_at timestamptz not null default pg_catalog.now(),
  constraint attendance_breaks_time_order check (
    break_end_at is null or break_end_at >= break_start_at
  )
);
create index if not exists attendance_breaks_attendance_id_idx on public.attendance_breaks (attendance_id);
-- At most one active (open-ended) break per attendance record, enforced by the database.
create unique index if not exists attendance_breaks_one_active_idx
  on public.attendance_breaks (attendance_id) where break_end_at is null;

create table if not exists public.attendance_adjustments (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  attendance_id uuid not null references public.attendance_records (id) on delete restrict,
  requested_by uuid not null references public.profiles (id) on delete restrict,
  reviewed_by uuid references public.profiles (id) on delete set null,
  requested_clock_in timestamptz,
  requested_clock_out timestamptz,
  -- Snapshot of the values at request time: originals stay auditable even
  -- after an approved correction changes the attendance record.
  original_clock_in timestamptz,
  original_clock_out timestamptz,
  reason text not null check (char_length(btrim(reason)) > 0),
  status public.attendance_adjustment_status not null default 'pending',
  reviewer_comments text,
  reviewed_at timestamptz,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  constraint attendance_adjustments_request_order check (
    requested_clock_out is null or requested_clock_in is null
    or requested_clock_out >= requested_clock_in
  ),
  constraint attendance_adjustments_something_requested check (
    requested_clock_in is not null or requested_clock_out is not null
  ),
  constraint attendance_adjustments_review_consistency check (
    (status = 'pending' and reviewed_by is null and reviewed_at is null)
    or (status in ('approved', 'rejected') and reviewed_by is not null and reviewed_at is not null)
  )
);
create index if not exists attendance_adjustments_attendance_id_idx on public.attendance_adjustments (attendance_id);
create index if not exists attendance_adjustments_requested_by_idx on public.attendance_adjustments (requested_by);
create index if not exists attendance_adjustments_status_idx on public.attendance_adjustments (status);
-- At most one pending correction per attendance record.
create unique index if not exists attendance_adjustments_one_pending_idx
  on public.attendance_adjustments (attendance_id) where status = 'pending';

-- ---------------------------------------------------------------------------
-- Private helpers for attendance authorization
-- ---------------------------------------------------------------------------
create or replace function private.org_timezone()
returns text
language sql stable security definer set search_path = ''
as $$
  select coalesce((select timezone from public.organization_settings where id = 1), 'Asia/Manila')
$$;

-- Active actor may view an employee's attendance when they are the employee,
-- an admin/super_admin, or a manager of that employee's department.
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
        or actor.role in ('admin', 'super_admin')
        or private.same_department_as_current(target_profile_id)
      )
  )
$$;

revoke all on function private.org_timezone() from public;
revoke all on function private.can_view_employee(uuid) from public;
grant execute on function private.org_timezone() to authenticated, service_role;
grant execute on function private.can_view_employee(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Break validation trigger (period containment + non-overlap)
-- ---------------------------------------------------------------------------
create or replace function private.validate_attendance_break()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_clock_in timestamptz;
  v_clock_out timestamptz;
begin
  select clock_in_at, clock_out_at into v_clock_in, v_clock_out
  from public.attendance_records where id = new.attendance_id;
  if not found then
    raise exception 'Attendance record not found' using errcode = '23514';
  end if;

  if new.break_start_at < v_clock_in then
    raise exception 'Break cannot start before clock-in' using errcode = '23514';
  end if;
  if new.break_end_at is not null and v_clock_out is not null and new.break_end_at > v_clock_out then
    raise exception 'Break cannot end after clock-out' using errcode = '23514';
  end if;
  if v_clock_out is not null and new.break_start_at > v_clock_out then
    raise exception 'Break cannot start after clock-out' using errcode = '23514';
  end if;

  if exists (
    select 1 from public.attendance_breaks other
    where other.attendance_id = new.attendance_id
      and other.id is distinct from new.id
      and new.break_start_at < coalesce(other.break_end_at, 'infinity'::timestamptz)
      and other.break_start_at < coalesce(new.break_end_at, 'infinity'::timestamptz)
  ) then
    raise exception 'Breaks cannot overlap' using errcode = '23514';
  end if;

  return new;
end
$$;
revoke all on function private.validate_attendance_break() from public;

create trigger trg_attendance_breaks_validate
  before insert or update on public.attendance_breaks
  for each row execute function private.validate_attendance_break();

create trigger trg_attendance_records_updated_at
  before update on public.attendance_records
  for each row execute function private.set_updated_at();
create trigger trg_attendance_adjustments_updated_at
  before update on public.attendance_adjustments
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- Controlled attendance operations (RPCs)
-- ---------------------------------------------------------------------------
create or replace function public.clock_in()
returns public.attendance_records
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_now timestamptz := pg_catalog.now();
  v_tz text;
  v_work_date date;
  v_record public.attendance_records;
begin
  if v_actor is null or not private.is_active_authenticated() then
    raise exception 'Only an active signed-in employee can clock in' using errcode = '42501';
  end if;

  v_tz := private.org_timezone();
  v_work_date := (v_now at time zone v_tz)::date;

  if exists (
    select 1 from public.attendance_records
    where employee_id = v_actor and clock_out_at is null
  ) then
    raise exception 'An unfinished attendance record already exists' using errcode = '23514';
  end if;

  insert into public.attendance_records (employee_id, work_date, clock_in_at, clock_in_method, status)
  values (v_actor, v_work_date, v_now, 'manual', 'in_progress')
  returning * into v_record;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (v_actor, 'attendance.clock_in', 'attendance_records', v_record.id::text,
    jsonb_build_object('employee_id', v_actor, 'work_date', v_work_date, 'clock_in_at', v_now));

  return v_record;
end
$$;

create or replace function public.clock_out(p_employee_id uuid default null)
returns public.attendance_records
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_target uuid := coalesce(p_employee_id, v_actor);
  v_now timestamptz := pg_catalog.now();
  v_record public.attendance_records;
begin
  if v_actor is null or not private.is_active_authenticated() then
    raise exception 'Only an active signed-in user can clock out' using errcode = '42501';
  end if;
  if v_target is null then
    raise exception 'No employee specified' using errcode = '23514';
  end if;
  if v_target <> v_actor and not private.can_view_employee(v_target) then
    raise exception 'Not authorized to clock out this employee' using errcode = '42501';
  end if;
  if v_target <> v_actor and not private.is_admin() then
    -- Managers clocking out others is not part of the manual workflow.
    raise exception 'Only administrators may clock out another employee' using errcode = '42501';
  end if;

  select * into v_record
  from public.attendance_records
  where employee_id = v_target and clock_out_at is null
  order by clock_in_at desc
  limit 1
  for update;

  if not found then
    raise exception 'No active attendance record to clock out' using errcode = '23514';
  end if;

  if exists (select 1 from public.attendance_breaks b
             where b.attendance_id = v_record.id and b.break_end_at is null) then
    raise exception 'Cannot clock out while a break is active' using errcode = '23514';
  end if;

  update public.attendance_records
  set clock_out_at = v_now, clock_out_method = 'manual', status = 'completed'
  where id = v_record.id
  returning * into v_record;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (v_actor, 'attendance.clock_out', 'attendance_records', v_record.id::text,
    jsonb_build_object('employee_id', v_target, 'clock_in_at', v_record.clock_in_at, 'clock_out_at', v_now));

  return v_record;
end
$$;

create or replace function public.start_break(p_break_type text default 'break')
returns public.attendance_breaks
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_now timestamptz := pg_catalog.now();
  v_record_id uuid;
  v_break public.attendance_breaks;
begin
  if v_actor is null or not private.is_active_authenticated() then
    raise exception 'Only an active signed-in employee can start a break' using errcode = '42501';
  end if;
  if p_break_type is null or p_break_type not in ('break', 'lunch', 'personal') then
    raise exception 'Invalid break type' using errcode = '23514';
  end if;

  select id into v_record_id
  from public.attendance_records
  where employee_id = v_actor and clock_out_at is null
  order by clock_in_at desc
  limit 1
  for update;

  if not found then
    raise exception 'No active attendance record to start a break' using errcode = '23514';
  end if;

  if exists (select 1 from public.attendance_breaks b
             where b.attendance_id = v_record_id and b.break_end_at is null) then
    raise exception 'A break is already active' using errcode = '23514';
  end if;

  insert into public.attendance_breaks (attendance_id, break_type, break_start_at)
  values (v_record_id, p_break_type, v_now)
  returning * into v_break;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (v_actor, 'attendance.break_start', 'attendance_breaks', v_break.id::text,
    jsonb_build_object('attendance_id', v_record_id, 'break_type', p_break_type, 'break_start_at', v_now));

  return v_break;
end
$$;

create or replace function public.end_break()
returns public.attendance_breaks
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_now timestamptz := pg_catalog.now();
  v_break public.attendance_breaks;
begin
  if v_actor is null or not private.is_active_authenticated() then
    raise exception 'Only an active signed-in employee can end a break' using errcode = '42501';
  end if;

  select b.* into v_break
  from public.attendance_breaks b
  join public.attendance_records r on r.id = b.attendance_id
  where r.employee_id = v_actor and b.break_end_at is null
  order by b.break_start_at desc
  limit 1
  for update of b;

  if not found then
    raise exception 'No active break to end' using errcode = '23514';
  end if;

  update public.attendance_breaks set break_end_at = v_now
  where id = v_break.id
  returning * into v_break;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (v_actor, 'attendance.break_end', 'attendance_breaks', v_break.id::text,
    jsonb_build_object('attendance_id', v_break.attendance_id, 'break_end_at', v_now));

  return v_break;
end
$$;

create or replace function public.request_attendance_adjustment(
  p_attendance_id uuid,
  p_requested_clock_in timestamptz default null,
  p_requested_clock_out timestamptz default null,
  p_reason text default null
)
returns public.attendance_adjustments
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_record public.attendance_records;
  v_adjustment public.attendance_adjustments;
  v_now timestamptz := pg_catalog.now();
begin
  if v_actor is null or not private.is_active_authenticated() then
    raise exception 'Only an active signed-in employee can request a correction' using errcode = '42501';
  end if;
  if p_reason is null or char_length(btrim(p_reason)) = 0 then
    raise exception 'A reason is required' using errcode = '23514';
  end if;
  if p_requested_clock_in is null and p_requested_clock_out is null then
    raise exception 'Request at least one corrected timestamp' using errcode = '23514';
  end if;
  if p_requested_clock_in is not null and p_requested_clock_in > v_now then
    raise exception 'Requested clock-in cannot be in the future' using errcode = '23514';
  end if;
  if p_requested_clock_out is not null and p_requested_clock_out > v_now then
    raise exception 'Requested clock-out cannot be in the future' using errcode = '23514';
  end if;
  if p_requested_clock_in is not null and p_requested_clock_out is not null
     and p_requested_clock_out < p_requested_clock_in then
    raise exception 'Corrected clock-out is before corrected clock-in' using errcode = '23514';
  end if;

  select * into v_record from public.attendance_records where id = p_attendance_id for update;
  if not found then
    raise exception 'Attendance record not found' using errcode = '23514';
  end if;
  if v_record.employee_id <> v_actor and not private.is_admin() then
    raise exception 'Employees can only request corrections for their own records' using errcode = '42501';
  end if;

  insert into public.attendance_adjustments (
    attendance_id, requested_by, requested_clock_in, requested_clock_out,
    original_clock_in, original_clock_out, reason
  ) values (
    p_attendance_id, v_actor, p_requested_clock_in, p_requested_clock_out,
    v_record.clock_in_at, v_record.clock_out_at, btrim(p_reason)
  ) returning * into v_adjustment;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (v_actor, 'attendance.adjustment_requested', 'attendance_adjustments', v_adjustment.id::text,
    jsonb_build_object('attendance_id', p_attendance_id, 'employee_id', v_record.employee_id,
      'original_clock_in', v_record.clock_in_at, 'original_clock_out', v_record.clock_out_at,
      'requested_clock_in', p_requested_clock_in, 'requested_clock_out', p_requested_clock_out));

  return v_adjustment;
end
$$;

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

  if not private.is_admin() and not private.same_department_as_current(v_record.employee_id) then
    raise exception 'Not authorized to review corrections for this department' using errcode = '42501';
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
  if not private.is_admin() and not private.same_department_as_current(v_employee_id) then
    raise exception 'Not authorized to review corrections for this department' using errcode = '42501';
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

-- RPC privileges: authenticated users only; authorization is re-checked inside.
revoke all on function public.clock_in() from public;
revoke all on function public.clock_out(uuid) from public;
revoke all on function public.start_break(text) from public;
revoke all on function public.end_break() from public;
revoke all on function public.request_attendance_adjustment(uuid, timestamptz, timestamptz, text) from public;
revoke all on function public.approve_attendance_adjustment(uuid, text) from public;
revoke all on function public.reject_attendance_adjustment(uuid, text) from public;

grant execute on function public.clock_in() to authenticated;
grant execute on function public.clock_out(uuid) to authenticated;
grant execute on function public.start_break(text) to authenticated;
grant execute on function public.end_break() to authenticated;
grant execute on function public.request_attendance_adjustment(uuid, timestamptz, timestamptz, text) to authenticated;
grant execute on function public.approve_attendance_adjustment(uuid, text) to authenticated;
grant execute on function public.reject_attendance_adjustment(uuid, text) to authenticated;
grant execute on all functions in schema public to service_role;

-- ---------------------------------------------------------------------------
-- Grants + RLS: authenticated users get SELECT only. Every write goes
-- through the RPCs above (which run as definer and re-check authorization).
-- ---------------------------------------------------------------------------
revoke all on public.attendance_records from public, anon, authenticated;
revoke all on public.attendance_breaks from public, anon, authenticated;
revoke all on public.attendance_adjustments from public, anon, authenticated;

grant select on public.attendance_records to authenticated;
grant select on public.attendance_breaks to authenticated;
grant select on public.attendance_adjustments to authenticated;
grant select, insert, update, delete on public.attendance_records to service_role;
grant select, insert, update, delete on public.attendance_breaks to service_role;
grant select, insert, update, delete on public.attendance_adjustments to service_role;

alter table public.attendance_records enable row level security;
alter table public.attendance_breaks enable row level security;
alter table public.attendance_adjustments enable row level security;

create policy "attendance_records_select_scoped"
  on public.attendance_records for select to authenticated
  using (private.can_view_employee(employee_id));

create policy "attendance_breaks_select_scoped"
  on public.attendance_breaks for select to authenticated
  using (exists (
    select 1 from public.attendance_records r where r.id = attendance_breaks.attendance_id
  ));

create policy "attendance_adjustments_select_scoped"
  on public.attendance_adjustments for select to authenticated
  using (
    private.is_active_authenticated()
    and (
      requested_by = (select auth.uid())
      or private.is_admin()
      or exists (
        select 1
        from public.attendance_records r
        where r.id = attendance_adjustments.attendance_id
          and private.same_department_as_current(r.employee_id)
      )
    )
  );
