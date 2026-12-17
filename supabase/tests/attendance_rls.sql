-- pgTAP tests for WorkTrack attendance RLS, controlled RPCs, and the
-- correction workflow. Run with: supabase test db  (requires local stack/Docker)
-- All fixtures run inside one transaction and roll back at the end.
-- NOTE: now() is constant within the transaction, which keeps timestamps
-- deterministic for transition assertions.

begin;
select plan(63);

-- fixtures
insert into auth.users (id, email, encrypted_password, email_confirmed_at, raw_user_meta_data)
values
  ('10000000-0000-0000-0000-000000000001', 'super@worktrack.test', '', now(), '{}'::jsonb),
  ('10000000-0000-0000-0000-000000000002', 'admin@worktrack.test', '', now(), '{}'::jsonb),
  ('10000000-0000-0000-0000-000000000003', 'manager@worktrack.test', '', now(), '{}'::jsonb),
  ('10000000-0000-0000-0000-000000000004', 'employee@worktrack.test', '', now(), '{}'::jsonb),
  ('10000000-0000-0000-0000-000000000005', 'other@worktrack.test', '', now(), '{}'::jsonb),
  ('10000000-0000-0000-0000-000000000006', 'inactive@worktrack.test', '', now(), '{}'::jsonb),
  ('10000000-0000-0000-0000-000000000007', 'suspended@worktrack.test', '', now(), '{}'::jsonb),
  ('10000000-0000-0000-0000-000000000008', 'late@worktrack.test', '', now(), '{}'::jsonb),
  ('10000000-0000-0000-0000-000000000009', 'new@worktrack.test', '', now(), '{}'::jsonb)
on conflict (id) do nothing;

insert into public.profiles (id, employee_number, email, first_name, last_name, role, employment_status)
values
  ('10000000-0000-0000-0000-000000000001', 'EMP-91001', 'super@worktrack.test', 'Sue', 'Per', 'super_admin', 'active'),
  ('10000000-0000-0000-0000-000000000002', 'EMP-91002', 'admin@worktrack.test', 'Ann', 'Admin', 'admin', 'active'),
  ('10000000-0000-0000-0000-000000000003', 'EMP-91003', 'manager@worktrack.test', 'Mel', 'Mgr', 'manager', 'active'),
  ('10000000-0000-0000-0000-000000000004', 'EMP-91004', 'employee@worktrack.test', 'Eve', 'Emp', 'employee', 'active'),
  ('10000000-0000-0000-0000-000000000005', 'EMP-91005', 'other@worktrack.test', 'Oct', 'Other', 'employee', 'active'),
  ('10000000-0000-0000-0000-000000000006', 'EMP-91006', 'inactive@worktrack.test', 'Ina', 'Ctive', 'employee', 'inactive'),
  ('10000000-0000-0000-0000-000000000007', 'EMP-91007', 'suspended@worktrack.test', 'Sus', 'Pended', 'employee', 'suspended'),
  ('10000000-0000-0000-0000-000000000008', 'EMP-91008', 'late@worktrack.test', 'Lou', 'Late', 'employee', 'active'),
  ('10000000-0000-0000-0000-000000000009', 'EMP-91009', 'new@worktrack.test', '', '', 'employee', 'active')
on conflict (id) do update set role = excluded.role, employment_status = excluded.employment_status,
  first_name = excluded.first_name, last_name = excluded.last_name;

insert into public.organization_settings (id, name, timezone)
values (1, 'WorkTrack Test Org', 'Asia/Manila')
on conflict (id) do nothing;

create or replace function pg_temp.act_as(uid uuid) returns void
language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
end
$$;

-- employee clock workflow
select pg_temp.act_as('10000000-0000-0000-0000-000000000004');
select lives_ok($$ select public.clock_in() $$, 'employee can clock in');
select throws_ok($$ select public.clock_in() $$, '23514', null, 'duplicate clock-in rejected');
select lives_ok($$ select public.start_break('lunch') $$, 'employee can start a break');
select throws_ok($$ select public.start_break('break') $$, '23514', null, 'second concurrent break rejected');
select throws_ok($$ select public.clock_out() $$, '23514', null, 'clock-out during active break rejected');
select lives_ok($$ select public.end_break() $$, 'employee can end the break');
select throws_ok($$ select public.end_break() $$, '23514', null, 'ending a non-active break rejected');
select lives_ok($$ select public.clock_out() $$, 'employee can clock out');
select throws_ok($$ select public.clock_out() $$, '23514', null, 'duplicate clock-out rejected');

select results_eq(
  $$ select count(*)::int from public.attendance_records where employee_id = '10000000-0000-0000-0000-000000000004' $$,
  $$ values (1) $$, 'employee can read own attendance record');
select results_eq(
  $$ select count(*)::int from public.attendance_records where employee_id = '10000000-0000-0000-0000-000000000005' $$,
  $$ values (0) $$, 'employee cannot read another employee record');
select results_eq(
  $$ select count(*)::int from public.attendance_breaks b
      join public.attendance_records r on r.id = b.attendance_id
      where r.employee_id = '10000000-0000-0000-0000-000000000004' $$,
  $$ values (1) $$, 'employee can read own breaks');
select throws_ok(
  $$ update public.attendance_records set clock_in_at = clock_in_at - interval '1 hour'
     where employee_id = '10000000-0000-0000-0000-000000000004' $$,
  '42501', null, 'employee cannot directly modify attendance timestamps');

-- correction request
-- now() is transaction-constant, so correct clock-in earlier (forgotten on-time arrival).
select lives_ok(
  $$ select public.request_attendance_adjustment(
       (select id from public.attendance_records where employee_id = '10000000-0000-0000-0000-000000000004'),
       pg_catalog.now() - interval '10 minutes', null, 'Arrived earlier than recorded') $$,
  'employee can request a correction');
select throws_ok(
  $$ select public.request_attendance_adjustment(
       (select id from public.attendance_records where employee_id = '10000000-0000-0000-0000-000000000004'),
       pg_catalog.now() - interval '5 minutes', null, 'second pending request') $$,
  '23505', null, 'second pending correction for same record rejected');
select throws_ok(
  $$ select public.approve_attendance_adjustment(
       (select id from public.attendance_adjustments where status = 'pending'), 'self approve') $$,
  '42501', null, 'employee cannot approve own correction');

-- manager flow
select pg_temp.act_as('10000000-0000-0000-0000-000000000003');
select results_eq(
  $$ select count(*)::int from public.attendance_records where employee_id = '10000000-0000-0000-0000-000000000004' $$,
  $$ values (1) $$, 'manager can read organization-wide attendance');
select lives_ok(
  $$ select public.approve_attendance_adjustment(
       (select id from public.attendance_adjustments where status = 'pending'), 'Verified') $$,
  'manager can approve a correction organization-wide');
select results_eq(
  $$ select status::text from public.attendance_records where employee_id = '10000000-0000-0000-0000-000000000004' $$,
  $$ values ('corrected') $$, 'approved correction marks the record corrected');
-- other employee + manager org-wide
select pg_temp.act_as('10000000-0000-0000-0000-000000000005');
select results_eq(
  $$ select count(*)::int from public.attendance_breaks b
      join public.attendance_records r on r.id = b.attendance_id
      where r.employee_id = '10000000-0000-0000-0000-000000000004' $$,
  $$ values (0) $$, 'employee cannot read another employee breaks');
select lives_ok($$ select public.clock_in() $$, 'second employee can clock in');
select lives_ok($$ select public.clock_out() $$, 'second employee can clock out');
select lives_ok(
  $$ select public.request_attendance_adjustment(
       (select id from public.attendance_records where employee_id = '10000000-0000-0000-0000-000000000005'),
       pg_catalog.now() - interval '30 minutes', null, 'Clocked in earlier than recorded') $$,
  'second employee can request their own correction');

select pg_temp.act_as('10000000-0000-0000-0000-000000000003');
select lives_ok(
  $$ select public.approve_attendance_adjustment(
       (select id from public.attendance_adjustments where requested_by = '10000000-0000-0000-0000-000000000005'), 'x') $$,
  'manager can approve corrections organization-wide');

-- Second employee submits a fresh correction for the admin rejection flow.
select pg_temp.act_as('10000000-0000-0000-0000-000000000005');
select lives_ok(
  $$ select public.request_attendance_adjustment(
       (select id from public.attendance_records where employee_id = '10000000-0000-0000-0000-000000000005'),
       pg_catalog.now() - interval '15 minutes', null, 'Second correction request') $$,
  'second employee can request another correction after approval');

select pg_temp.act_as('10000000-0000-0000-0000-000000000002');
-- audit_logs are admin-readable only, so verify the approval audit trail here.
select results_eq(
  $$ select count(*)::int from public.audit_logs where action = 'attendance.adjustment_approved' $$,
  $$ values (2) $$, 'approvals are preserved in audit history');
select results_eq(
  $$ select count(*)::int from public.attendance_records $$,
  $$ values (2) $$, 'admin can read organization-wide attendance');
select lives_ok(
  $$ select public.reject_attendance_adjustment(
       (select id from public.attendance_adjustments where requested_by = '10000000-0000-0000-0000-000000000005'), 'Not verified') $$,
  'admin can reject a correction');
select results_eq(
  $$ select status::text from public.attendance_records where employee_id = '10000000-0000-0000-0000-000000000005' $$,
  $$ values ('corrected') $$, 'rejected correction leaves the record unchanged');

-- acknowledgement
select pg_temp.act_as('10000000-0000-0000-0000-000000000005');
select throws_ok(
  $$ select public.acknowledge_attendance(
       (select id from public.attendance_records where employee_id = '10000000-0000-0000-0000-000000000004')) $$,
  '42501', null, 'employee cannot acknowledge attendance');
select pg_temp.act_as('10000000-0000-0000-0000-000000000003');
select lives_ok(
  $$ select public.acknowledge_attendance(
       (select id from public.attendance_records where employee_id = '10000000-0000-0000-0000-000000000004')) $$,
  'manager can acknowledge completed hours');
select results_eq(
  $$ select acknowledged_by::text from public.attendance_records where employee_id = '10000000-0000-0000-0000-000000000004' $$,
  $$ values ('10000000-0000-0000-0000-000000000003') $$, 'acknowledgement records the manager');
select pg_temp.act_as('10000000-0000-0000-0000-000000000002');
select lives_ok(
  $$ select public.acknowledge_attendance(
       (select id from public.attendance_records where employee_id = '10000000-0000-0000-0000-000000000004')) $$,
  'duplicate acknowledgement is idempotent');
select results_eq(
  $$ select acknowledged_by::text from public.attendance_records where employee_id = '10000000-0000-0000-0000-000000000004' $$,
  $$ values ('10000000-0000-0000-0000-000000000003') $$, 'first acknowledgement is kept');
-- Managers cannot acknowledge their own hours.
select pg_temp.act_as('10000000-0000-0000-0000-000000000003');
select lives_ok($$ select public.clock_in() $$, 'manager can clock in');
select lives_ok($$ select public.clock_out() $$, 'manager can clock out');
select throws_ok(
  $$ select public.acknowledge_attendance(
       (select id from public.attendance_records where employee_id = '10000000-0000-0000-0000-000000000003')) $$,
  '42501', null, 'manager cannot acknowledge own hours');
-- Incomplete (still clocked in) records cannot be acknowledged.
select pg_temp.act_as('10000000-0000-0000-0000-000000000001');
select lives_ok($$ select public.clock_in() $$, 'super admin can clock in');
select pg_temp.act_as('10000000-0000-0000-0000-000000000003');
select throws_ok(
  $$ select public.acknowledge_attendance(
       (select id from public.attendance_records where employee_id = '10000000-0000-0000-0000-000000000001')) $$,
  '23514', null, 'incomplete attendance cannot be acknowledged');
-- An approved correction changes the hours, so acknowledgement resets.
select pg_temp.act_as('10000000-0000-0000-0000-000000000004');
select lives_ok(
  $$ select public.request_attendance_adjustment(
       (select id from public.attendance_records where employee_id = '10000000-0000-0000-0000-000000000004'),
       pg_catalog.now() - interval '10 minutes', null, 'Hours changed after acknowledgement') $$,
  'employee can request a correction after acknowledgement');
select pg_temp.act_as('10000000-0000-0000-0000-000000000003');
select lives_ok(
  $$ select public.approve_attendance_adjustment(
       (select id from public.attendance_adjustments where requested_by = '10000000-0000-0000-0000-000000000004' and status = 'pending'), 'Verified') $$,
  'manager can approve the correction');
select results_eq(
  $$ select acknowledged_by is null and acknowledged_at is null from public.attendance_records where employee_id = '10000000-0000-0000-0000-000000000004' $$,
  $$ values (true) $$, 'approved correction clears acknowledgement');

-- forgotten clock-out: the super admin record from line ~179 is still open.
-- Backdate it to yesterday (as the postgres fixture user), then clock in
-- again: yesterday is marked incomplete and today opens normally.
reset role;
update public.attendance_records
set work_date = ((pg_catalog.now() at time zone 'Asia/Manila')::date - 1),
    clock_in_at = clock_in_at - interval '1 day'
where employee_id = '10000000-0000-0000-0000-000000000001';
select pg_temp.act_as('10000000-0000-0000-0000-000000000001');
select lives_ok($$ select public.clock_in() $$, 'clock-in is not blocked by a forgotten clock-out');
select results_eq(
  $$ select status::text from public.attendance_records
     where employee_id = '10000000-0000-0000-0000-000000000001'
     order by work_date $$,
  $$ values ('incomplete') $$, 'stale open record is marked incomplete on next clock-in');
select throws_ok($$ select public.clock_in() $$, '23514', null, 'duplicate clock-in for today still rejected');
select lives_ok($$ select public.clock_out() $$, 'clock-out closes today, not the incomplete day');
select results_eq(
  $$ select status::text from public.attendance_records
     where employee_id = '10000000-0000-0000-0000-000000000001'
     order by work_date $$,
  $$ values ('incomplete'), ('completed') $$, 'incomplete day stays incomplete after today clock-out');

-- forgotten clock-out with an active break: the stale record cannot be
-- auto-completed (its break end cannot be guessed), so it still blocks
-- clock-in until the break is ended.
select pg_temp.act_as('10000000-0000-0000-0000-000000000008');
select lives_ok($$ select public.clock_in() $$, 'late employee can clock in');
select lives_ok($$ select public.start_break('break') $$, 'late employee can start a break');
reset role;
update public.attendance_records
set work_date = ((pg_catalog.now() at time zone 'Asia/Manila')::date - 1),
    clock_in_at = clock_in_at - interval '1 day'
where employee_id = '10000000-0000-0000-0000-000000000008';
update public.attendance_breaks
set break_start_at = break_start_at - interval '1 day'
where attendance_id = (select id from public.attendance_records
                       where employee_id = '10000000-0000-0000-0000-000000000008');
select pg_temp.act_as('10000000-0000-0000-0000-000000000008');
select throws_ok($$ select public.clock_in() $$, '23514', null, 'clock-in blocked while stale record has an active break');
select lives_ok($$ select public.end_break() $$, 'stale active break can still be ended');
select lives_ok($$ select public.clock_in() $$, 'clock-in proceeds once the stale break is ended');
select results_eq(
  $$ select status::text from public.attendance_records
     where employee_id = '10000000-0000-0000-0000-000000000008'
     order by work_date $$,
  $$ values ('incomplete'), ('in_progress') $$, 'stale break day marked incomplete, today in progress');

-- inactive
select pg_temp.act_as('10000000-0000-0000-0000-000000000006');
select throws_ok($$ select public.clock_in() $$, '42501', null, 'inactive employee cannot clock in');
select results_eq(
  $$ select count(*)::int from public.attendance_records $$,
  $$ values (0) $$, 'inactive employee cannot read attendance');
select throws_ok(
  $$ select public.request_attendance_adjustment(
       gen_random_uuid(), pg_catalog.now(), null, 'blocked') $$,
  '42501', null, 'inactive employee cannot request attendance correction');

-- suspended
select pg_temp.act_as('10000000-0000-0000-0000-000000000007');
select throws_ok($$ select public.clock_in() $$, '42501', null, 'suspended employee cannot clock in');
select results_eq(
  $$ select count(*)::int from public.attendance_records $$,
  $$ values (0) $$, 'suspended employee cannot read attendance');
select throws_ok(
  $$ select public.request_attendance_adjustment(
       gen_random_uuid(), pg_catalog.now(), null, 'blocked') $$,
  '42501', null, 'suspended employee cannot request attendance correction');

-- organization work hours (managers/admins only)
select pg_temp.act_as('10000000-0000-0000-0000-000000000003');
select lives_ok(
  $$ select public.update_organization_work_hours(time '09:00', time '18:00', true, 5) $$,
  'manager can update work hours');
select pg_temp.act_as('10000000-0000-0000-0000-000000000004');
select throws_ok(
  $$ select public.update_organization_work_hours(time '09:00', time '18:00', true, 5) $$,
  '42501', null, 'employee cannot update work hours');
-- incomplete onboarding (active but blank name)
select pg_temp.act_as('10000000-0000-0000-0000-000000000009');
select throws_ok($$ select public.clock_in() $$, '42501', null, 'incomplete profile cannot clock in');
select throws_ok(
  $$ select public.request_attendance_adjustment(
       gen_random_uuid(), pg_catalog.now(), null, 'blocked') $$,
  '42501', null, 'incomplete profile cannot request attendance correction');

select * from finish();
rollback;
