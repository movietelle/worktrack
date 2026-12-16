-- WorkTrack: forgotten clock-outs.
-- An open record from an earlier work_date previously blocked clocking in
-- on later days forever (clock_in rejected any open record). Now clock_in
-- marks such stale records 'incomplete' (no clock-out is invented; a
-- correction request can still fix the day afterwards) and proceeds.
-- A stale record with an active break is left in_progress: the break must
-- be ended first, since its end time cannot be guessed.
-- clock_out/start_break/end_break now only act on in_progress records, so
-- an incomplete record (clock_out_at still null) can never be closed or
-- broken against by accident.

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

  v_tz := private.org_timezone();
  v_work_date := (v_now at time zone v_tz)::date;

  -- Forgotten clock-outs from earlier work dates become incomplete rather
  -- than blocking every later clock-in. No clock-out time is fabricated.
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
  if v_target <> v_actor and not private.can_view_employee(v_target) then
    raise exception 'Not authorized to clock out this employee' using errcode = '42501';
  end if;
  if v_target <> v_actor and not private.is_admin() then
    -- Managers clocking out others is not part of the manual workflow.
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
