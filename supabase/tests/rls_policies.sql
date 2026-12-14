-- pgTAP tests for WorkTrack M1 RLS policies.
-- Run with: supabase test db   (requires the local Supabase stack / Docker)
--
-- Fixture users are created as auth.users rows with matching profiles.
-- Each test switches role and sets the `request.jwt.claims` GUC the way
-- PostgREST does, then asserts what the policy layer allows.

begin;
select plan(36);

-- ---------------------------------------------------------------- fixtures
insert into auth.users (id, email, encrypted_password, email_confirmed_at, raw_user_meta_data)
values
  ('10000000-0000-0000-0000-000000000001', 'super@worktrack.test', '', now(), '{}'::jsonb),
  ('10000000-0000-0000-0000-000000000002', 'admin@worktrack.test', '', now(), '{}'::jsonb),
  ('10000000-0000-0000-0000-000000000003', 'manager@worktrack.test', '', now(), '{}'::jsonb),
  ('10000000-0000-0000-0000-000000000004', 'employee@worktrack.test', '', now(), '{}'::jsonb),
  ('10000000-0000-0000-0000-000000000005', 'other@worktrack.test', '', now(), '{}'::jsonb),
  ('10000000-0000-0000-0000-000000000006', 'inactive@worktrack.test', '', now(), '{}'::jsonb),
  ('10000000-0000-0000-0000-000000000007', 'suspended@worktrack.test', '', now(), '{}'::jsonb)
on conflict (id) do nothing;

-- NOTE: the on_auth_user_created trigger creates profiles with role 'employee';
-- fixtures then set roles directly (this section runs as postgres, bypassing RLS).

insert into public.profiles (id, employee_number, email, first_name, last_name, role, employment_status)
values
  ('10000000-0000-0000-0000-000000000001', 'EMP-90001', 'super@worktrack.test', 'Sue', 'Per', 'super_admin', 'active'),
  ('10000000-0000-0000-0000-000000000002', 'EMP-90002', 'admin@worktrack.test', 'Ann', 'Admin', 'admin', 'active'),
  ('10000000-0000-0000-0000-000000000003', 'EMP-90003', 'manager@worktrack.test', 'Mel', 'Mgr', 'manager', 'active'),
  ('10000000-0000-0000-0000-000000000004', 'EMP-90004', 'employee@worktrack.test', 'Eve', 'Emp', 'employee', 'active'),
  ('10000000-0000-0000-0000-000000000005', 'EMP-90005', 'other@worktrack.test', 'Oct', 'Other', 'employee', 'active'),
  ('10000000-0000-0000-0000-000000000006', 'EMP-90006', 'inactive@worktrack.test', 'Ina', 'Ctive', 'employee', 'inactive'),
  ('10000000-0000-0000-0000-000000000007', 'EMP-90007', 'suspended@worktrack.test', 'Sus', 'Pended', 'employee', 'suspended')
on conflict (id) do update set role = excluded.role, employment_status = excluded.employment_status;

insert into public.organization_settings (id, name, timezone)
values (1, 'WorkTrack Test Org', 'Asia/Manila')
on conflict (id) do nothing;

-- ---------------------------------------------------------------- helpers
-- Switch the acting user the way PostgREST does.
create or replace function pg_temp.act_as(uid uuid) returns void
language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
end
$$;

-- ------------------------------------------------------------- employee
select pg_temp.act_as('10000000-0000-0000-0000-000000000004');
select results_eq(
  $$ select count(*)::int from public.profiles where id = '10000000-0000-0000-0000-000000000004' $$,
  $$ values (1) $$, 'employee can read own profile');
select results_eq(
  $$ select count(*)::int from public.profiles where id = '10000000-0000-0000-0000-000000000005' $$,
  $$ values (0) $$, 'employee cannot read another employee profile');
select throws_ok(
  $$ update public.profiles set role = 'admin' where id = '10000000-0000-0000-0000-000000000004' $$,
  '42501', null, 'employee cannot escalate own role');
select throws_ok(
  $$ update public.profiles set employee_number = 'HACKED' where id = '10000000-0000-0000-0000-000000000004' $$,
  '42501', null, 'employee cannot change own employee_number');
select throws_ok(
  $$ update public.profiles set employment_status = 'active' where id = '10000000-0000-0000-0000-000000000004' $$,
  '42501', null, 'employee cannot change own employment status');
-- An UPDATE filtered out by RLS is a silent no-op (0 rows), not an error.
select lives_ok(
  $$ update public.organization_settings set name = 'Pwned' where id = 1 $$,
  'employee organization-settings update matches no rows');
select is(
  (select name from public.organization_settings where id = 1),
  'WorkTrack Test Org', 'organization name unchanged after employee update attempt');

-- Allowed self-service update must succeed.
select lives_ok(
  $$ update public.profiles set first_name = 'Evelyn' where id = '10000000-0000-0000-0000-000000000004' $$,
  'employee can update own first_name');
select results_eq(
  $$ select count(*)::int from public.employee_directory where id = '10000000-0000-0000-0000-000000000004' $$,
  $$ values (1) $$, 'employee sees own row in directory view');
select results_eq(
  $$ select count(*)::int from public.employee_directory where id = '10000000-0000-0000-0000-000000000005' $$,
  $$ values (0) $$, 'employee cannot see others in directory view');

-- -------------------------------------------------------------- manager
select pg_temp.act_as('10000000-0000-0000-0000-000000000003');
select results_eq(
  $$ select count(*)::int from public.profiles where id = '10000000-0000-0000-0000-000000000004' $$,
  $$ values (0) $$, 'manager cannot read other profiles table rows');
select results_eq(
  $$ select count(*)::int from public.profiles where id = '10000000-0000-0000-0000-000000000005' $$,
  $$ values (0) $$, 'manager cannot read any other profile organization-wide');
select results_eq(
  $$ select count(*)::int from public.employee_directory where id = '10000000-0000-0000-0000-000000000004' $$,
  $$ values (1) $$, 'manager can read employee identity in directory view');
select results_eq(
  $$ select count(*)::int from public.employee_directory where id = '10000000-0000-0000-0000-000000000005' $$,
  $$ values (1) $$, 'manager can read all identities in directory view');
select throws_ok(
  $$ select email from public.employee_directory $$,
  '42703', null, 'directory view exposes no email column to managers');
select throws_ok(
  $$ select phone from public.employee_directory $$,
  '42703', null, 'directory view exposes no phone column to managers');
select lives_ok(
  $$ update public.profiles set employment_status = 'inactive' where id = '10000000-0000-0000-0000-000000000004' $$,
  'manager update of another profile matches no rows');
select throws_ok(
  $$ update public.profiles set role = 'admin' where id = '10000000-0000-0000-0000-000000000003' $$,
  '42501', null, 'manager cannot escalate own role');

-- ---------------------------------------------------------------- admin
select pg_temp.act_as('10000000-0000-0000-0000-000000000002');
select results_eq(
  $$ select count(*)::int from public.profiles $$,
  $$ values (7) $$, 'admin can read all profiles');
select results_eq(
  $$ select count(*)::int from public.employee_directory $$,
  $$ values (7) $$, 'admin can read organization-wide employee directory');
select lives_ok(
  $$ update public.profiles set employment_status = 'inactive' where id = '10000000-0000-0000-0000-000000000005' $$,
  'admin can deactivate an employee');
select throws_ok(
  $$ update public.profiles set role = 'super_admin' where id = '10000000-0000-0000-0000-000000000002' $$,
  '42501', null, 'admin cannot grant super_admin');
select throws_ok(
  $$ update public.profiles set first_name = 'X' where id = '10000000-0000-0000-0000-000000000001' $$,
  '42501', null, 'admin cannot modify a super_admin profile');

-- ----------------------------------------------------------- super_admin
select pg_temp.act_as('10000000-0000-0000-0000-000000000001');
select lives_ok(
  $$ update public.organization_settings set name = 'WorkTrack Test Org' where id = 1 $$,
  'super_admin can update organization settings');
select throws_ok(
  $$ update public.profiles set role = 'employee' where id = '10000000-0000-0000-0000-000000000001' $$,
  '42501', null, 'last active super_admin cannot be demoted');

-- -------------------------------------------------------------- inactive
select pg_temp.act_as('10000000-0000-0000-0000-000000000006');
select results_eq(
  $$ select count(*)::int from public.organization_settings $$,
  $$ values (0) $$, 'inactive employee cannot read organization settings');
select results_eq(
  $$ select count(*)::int from public.profiles where id = '10000000-0000-0000-0000-000000000004' $$,
  $$ values (0) $$, 'inactive employee cannot read other profiles');
select results_eq(
  $$ select count(*)::int from public.employee_directory where id = '10000000-0000-0000-0000-000000000006' $$,
  $$ values (0) $$, 'inactive employee cannot read own directory row');
select results_eq(
  $$ select count(*)::int from public.employee_directory where id = '10000000-0000-0000-0000-000000000004' $$,
  $$ values (0) $$, 'inactive employee cannot see others in directory view');
select results_eq(
  $$ select count(*)::int from public.employee_directory $$,
  $$ values (0) $$, 'inactive employee has no directory access');

-- ------------------------------------------------------------- suspended
select pg_temp.act_as('10000000-0000-0000-0000-000000000007');
select results_eq(
  $$ select count(*)::int from public.employee_directory where id = '10000000-0000-0000-0000-000000000007' $$,
  $$ values (0) $$, 'suspended employee cannot read own directory row');
select results_eq(
  $$ select count(*)::int from public.employee_directory $$,
  $$ values (0) $$, 'suspended employee cannot read organization-wide directory');
select results_eq(
  $$ select count(*)::int from public.organization_settings $$,
  $$ values (0) $$, 'suspended employee cannot read organization settings');

-- ------------------------------------------------------------------ anon
select set_config('role', 'anon', true);
select set_config('request.jwt.claims', '', true);
-- anon has no table grants at all, so the query itself is rejected.
select throws_ok(
  $$ select count(*)::int from public.profiles $$,
  '42501', null, 'anon cannot read profiles');
select throws_ok(
  $$ select count(*)::int from public.employee_directory $$,
  '42501', null, 'anon cannot read employee directory');

-- ----------------------------------------------------------- super_admin directory
select pg_temp.act_as('10000000-0000-0000-0000-000000000001');
select results_eq(
  $$ select count(*)::int from public.employee_directory $$,
  $$ values (7) $$, 'super_admin can read organization-wide employee directory');

select * from finish();
rollback;
