-- Composite indexes for the hot page queries (history, DTR, today's open
-- record, organization attendance monitoring, corrections lists, directory
-- ordering, and the GitHub commits feed). Existing single-column indexes
-- stay in place; these let Postgres satisfy filter + ordering + limit in
-- one index scan instead of sorting after filtering.

create index if not exists attendance_records_employee_work_date_idx
  on public.attendance_records (employee_id, work_date desc);
create index if not exists attendance_records_open_idx
  on public.attendance_records (employee_id, clock_in_at desc)
  where clock_out_at is null;
create index if not exists attendance_records_work_date_clock_in_idx
  on public.attendance_records (work_date desc, clock_in_at desc);
create index if not exists attendance_adjustments_requested_created_idx
  on public.attendance_adjustments (requested_by, created_at desc);
create index if not exists attendance_adjustments_created_idx
  on public.attendance_adjustments (created_at desc);
create index if not exists profiles_name_order_idx
  on public.profiles (last_name, first_name);
create index if not exists github_activities_type_occurred_idx
  on public.github_activities (activity_type, occurred_at desc);
