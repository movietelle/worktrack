-- WorkTrack: block attendance self-service until first/last name are set.
-- The app layout redirects incomplete profiles to /onboarding; this aligns
-- PostgREST/RPC access with that rule.

create or replace function private.has_completed_onboarding()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.employment_status = 'active'
      and char_length(btrim(p.first_name)) > 0
      and char_length(btrim(p.last_name)) > 0
  )
$$;

revoke all on function private.has_completed_onboarding() from public;
grant execute on function private.has_completed_onboarding() to authenticated, service_role;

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
  v_stale public.attendance_records;
begin
  if v_actor is null or not private.is_active_authenticated() then
    raise exception 'Only an active signed-in employee can clock in' using errcode = '42501';
  end if;
  if not private.has_completed_onboarding() then
    raise exception 'Complete your profile before using attendance' using errcode = '42501';
  end if;

  v_tz := private.org_timezone();
  v_work_date := (v_now at time zone v_tz)::date;

  for v_stale in
    select * from public.attendance_records r
    where r.employee_id = v_actor
      and r.clock_out_at is null
      and r.status = 'in_progress'
      and r.work_date < v_work_date
      and not exists (
        select 1 from public.attendance_breaks b
        where b.attendance_id = r.id and b.break_end_at is null
      )
    order by r.clock_in_at
    for update
  loop
    update public.attendance_records
    set status = 'incomplete'
    where id = v_stale.id;

    insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
    values (v_actor, 'attendance.marked_incomplete', 'attendance_records', v_stale.id::text,
      jsonb_build_object('employee_id', v_actor, 'work_date', v_stale.work_date,
        'clock_in_at', v_stale.clock_in_at, 'reason', 'forgotten_clock_out'));
  end loop;

  if exists (
    select 1 from public.attendance_records
    where employee_id = v_actor and clock_out_at is null and status = 'in_progress'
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
  if v_target = v_actor and not private.has_completed_onboarding() then
    raise exception 'Complete your profile before using attendance' using errcode = '42501';
  end if;
  if v_target <> v_actor and not private.can_view_employee(v_target) then
    raise exception 'Not authorized to clock out this employee' using errcode = '42501';
  end if;
  if v_target <> v_actor and not private.is_admin() then
    raise exception 'Only administrators may clock out another employee' using errcode = '42501';
  end if;

  select * into v_record
  from public.attendance_records
  where employee_id = v_target and clock_out_at is null and status = 'in_progress'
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
  if not private.has_completed_onboarding() then
    raise exception 'Complete your profile before using attendance' using errcode = '42501';
  end if;
  if p_break_type is null or p_break_type not in ('break', 'lunch', 'personal') then
    raise exception 'Invalid break type' using errcode = '23514';
  end if;

  select id into v_record_id
  from public.attendance_records
  where employee_id = v_actor and clock_out_at is null and status = 'in_progress'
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
  if not private.has_completed_onboarding() then
    raise exception 'Complete your profile before using attendance' using errcode = '42501';
  end if;

  select b.* into v_break
  from public.attendance_breaks b
  join public.attendance_records r on r.id = b.attendance_id
  where r.employee_id = v_actor and b.break_end_at is null and r.status = 'in_progress'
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
  if not private.is_admin() and not private.has_completed_onboarding() then
    raise exception 'Complete your profile before using attendance' using errcode = '42501';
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