-- Work hours policy: managers/admins configure org window; clock_in enforces early window.

alter table public.organization_settings
  add column if not exists work_hours_enforced boolean not null default false,
  add column if not exists clock_in_early_minutes integer not null default 5
    check (clock_in_early_minutes >= 0 and clock_in_early_minutes <= 120);

create or replace function public.update_organization_work_hours(
  p_workday_start_time time,
  p_workday_end_time time,
  p_work_hours_enforced boolean,
  p_clock_in_early_minutes integer default 5
)
returns public.organization_settings
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_row public.organization_settings;
begin
  if v_actor is null or not private.is_active_authenticated() then
    raise exception 'Only an active signed-in user can update work hours' using errcode = '42501';
  end if;
  if not private.is_manager_or_admin() then
    raise exception 'Only managers and administrators can update work hours' using errcode = '42501';
  end if;
  if p_workday_end_time <= p_workday_start_time then
    raise exception 'Workday end must be after workday start' using errcode = '23514';
  end if;
  if p_clock_in_early_minutes < 0 or p_clock_in_early_minutes > 120 then
    raise exception 'Early clock-in minutes must be between 0 and 120' using errcode = '23514';
  end if;

  update public.organization_settings
  set
    workday_start_time = p_workday_start_time,
    workday_end_time = p_workday_end_time,
    work_hours_enforced = coalesce(p_work_hours_enforced, false),
    clock_in_early_minutes = p_clock_in_early_minutes,
    updated_by = v_actor,
    updated_at = pg_catalog.now()
  where id = 1
  returning * into v_row;

  return v_row;
end
$$;

revoke all on function public.update_organization_work_hours(time, time, boolean, integer) from public;
grant execute on function public.update_organization_work_hours(time, time, boolean, integer) to authenticated;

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
  v_enforced boolean;
  v_early_minutes integer;
  v_start time;
  v_local_time time;
  v_earliest time;
begin
  if v_actor is null or not private.is_active_authenticated() then
    raise exception 'Only an active signed-in employee can clock in' using errcode = '42501';
  end if;
  if not private.has_completed_onboarding() then
    raise exception 'Complete your profile before using attendance' using errcode = '42501';
  end if;

  v_tz := private.org_timezone();
  v_work_date := (v_now at time zone v_tz)::date;

  select
    os.work_hours_enforced,
    os.clock_in_early_minutes,
    os.workday_start_time
  into v_enforced, v_early_minutes, v_start
  from public.organization_settings os
  where os.id = 1;

  if coalesce(v_enforced, false) then
    v_local_time := (v_now at time zone v_tz)::time;
    v_earliest := v_start - (coalesce(v_early_minutes, 5) * interval '1 minute');
    if v_local_time < v_earliest then
      raise exception
        'Clock-in is allowed at % (% minutes before the workday starts at %)',
        to_char(v_earliest, 'HH24:MI'),
        coalesce(v_early_minutes, 5),
        to_char(v_start, 'HH24:MI')
        using errcode = '23514';
    end if;
  end if;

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