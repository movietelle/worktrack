-- WorkTrack: manager/admin acknowledgement of reported attendance hours.
--
-- A completed day's record can be acknowledged by an active manager/admin
-- (never the record's owner). Acknowledging records who acknowledged the
-- reported hours and when; it does not change the hours themselves.
-- Approving a correction that changes a record's hours clears any prior
-- acknowledgement (see the approve_attendance_adjustment replacement
-- below), so changed hours must be acknowledged again. Rejected
-- corrections leave hours — and acknowledgement — untouched.
--
-- Writes go through the acknowledge_attendance RPC only (authenticated
-- users hold SELECT-only grants on attendance_records, unchanged here).

alter table public.attendance_records
  add column if not exists acknowledged_by uuid
    references public.profiles (id) on delete set null,
  add column if not exists acknowledged_at timestamptz,
  add constraint attendance_records_acknowledgement_consistency check (
    (acknowledged_by is null and acknowledged_at is null)
    or (acknowledged_by is not null and acknowledged_at is not null)
  );

create or replace function public.acknowledge_attendance(p_attendance_id uuid)
returns public.attendance_records
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_record public.attendance_records;
begin
  if v_actor is null or not private.is_active_authenticated() then
    raise exception 'Only an active signed-in manager or admin can acknowledge attendance' using errcode = '42501';
  end if;
  if not private.is_admin() and not private.is_manager() then
    raise exception 'Only managers and administrators can acknowledge attendance' using errcode = '42501';
  end if;

  select * into v_record from public.attendance_records where id = p_attendance_id for update;
  if not found then
    raise exception 'Attendance record not found' using errcode = '23514';
  end if;
  if v_record.employee_id = v_actor then
    raise exception 'Employees cannot acknowledge their own hours' using errcode = '42501';
  end if;
  if v_record.status not in ('completed', 'corrected') then
    raise exception 'Only completed attendance can be acknowledged' using errcode = '23514';
  end if;

  -- Idempotent: a concurrent/duplicate acknowledgement keeps the first.
  if v_record.acknowledged_at is not null then
    return v_record;
  end if;

  update public.attendance_records
  set acknowledged_by = v_actor,
      acknowledged_at = pg_catalog.now()
  where id = v_record.id
  returning * into v_record;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (v_actor, 'attendance.acknowledged', 'attendance_records', v_record.id::text,
    jsonb_build_object('attendance_id', v_record.id, 'employee_id', v_record.employee_id,
      'work_date', v_record.work_date));

  return v_record;
end
$$;

revoke all on function public.acknowledge_attendance(uuid) from public;
grant execute on function public.acknowledge_attendance(uuid) to authenticated, service_role;

-- Approval now clears acknowledgement: the hours it referred to changed.
-- (Identical to the 20261214050000 definition except the attendance update
-- also nulls acknowledged_by/acknowledged_at.)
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
      end,
      acknowledged_by = null,
      acknowledged_at = null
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
