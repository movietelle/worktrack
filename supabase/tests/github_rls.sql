-- pgTAP tests for WorkTrack M3 GitHub integration RLS + RPC authorization.
-- Run with: supabase test db   (requires the local Supabase stack / Docker)

begin;
select plan(33);

-- ------------------------------------------------------------------ fixtures
insert into auth.users (id, email, encrypted_password, email_confirmed_at, raw_user_meta_data)
values
  ('20000000-0000-0000-0000-000000000001', 'gh-admin@worktrack.test', '', now(), '{}'::jsonb),
  ('20000000-0000-0000-0000-000000000002', 'gh-manager@worktrack.test', '', now(), '{}'::jsonb),
  ('20000000-0000-0000-0000-000000000003', 'gh-eve@worktrack.test', '', now(), '{}'::jsonb),
  ('20000000-0000-0000-0000-000000000004', 'gh-otto@worktrack.test', '', now(), '{}'::jsonb),
  ('20000000-0000-0000-0000-000000000005', 'gh-inactive@worktrack.test', '', now(), '{}'::jsonb)
on conflict (id) do nothing;

insert into public.profiles (id, employee_number, email, first_name, last_name, role, employment_status)
values
  ('20000000-0000-0000-0000-000000000001', 'EMP-91001', 'gh-admin@worktrack.test', 'Ann', 'Admin', 'admin', 'active'),
  ('20000000-0000-0000-0000-000000000002', 'EMP-91002', 'gh-manager@worktrack.test', 'Mel', 'Mgr', 'manager', 'active'),
  ('20000000-0000-0000-0000-000000000003', 'EMP-91003', 'gh-eve@worktrack.test', 'Eve', 'Emp', 'employee', 'active'),
  ('20000000-0000-0000-0000-000000000004', 'EMP-91004', 'gh-otto@worktrack.test', 'Otto', 'Other', 'employee', 'active'),
  ('20000000-0000-0000-0000-000000000005', 'EMP-91005', 'gh-inactive@worktrack.test', 'Ina', 'Ctive', 'employee', 'inactive')
on conflict (id) do update set role = excluded.role, employment_status = excluded.employment_status;

insert into public.organization_settings (id, name, timezone)
values (1, 'WorkTrack Test Org', 'Asia/Manila')
on conflict (id) do nothing;

insert into public.github_installations (id, github_installation_id, account_id, account_login, account_type)
values ('30000000-0000-0000-0000-000000000001', 555001, 9001, 'acme', 'Organization');

insert into public.github_repositories (id, github_repository_id, installation_id, name, full_name, owner_login, visibility)
values ('30000000-0000-0000-0000-000000000001', 1001, '30000000-0000-0000-0000-000000000001', 'api', 'acme/api', 'acme', 'private');

insert into public.github_identities (github_user_id, username)
values (1001, 'eve-gh'), (777, 'otto-gh');

insert into public.employee_github_identities (employee_id, github_user_id, github_username)
values ('20000000-0000-0000-0000-000000000003', 1001, 'eve-gh');

insert into public.github_webhook_deliveries (id, delivery_id, event_type, payload, payload_hash, status)
values
  ('30000000-0000-0000-0000-000000000001', 'delivery-ok-1', 'push', '{"zen":"test"}'::jsonb, 'abc', 'processed'),
  ('30000000-0000-0000-0000-000000000002', 'delivery-failed-1', 'pull_request', '{"zen":"test"}'::jsonb, 'def', 'failed');

insert into public.github_activities (
  dedupe_key, activity_type, repository_id, github_repository_id, github_actor_id, github_username,
  employee_id, occurred_at, source
)
values
  ('commit:aaa111', 'commit', '30000000-0000-0000-0000-000000000001', 1001, 1001, 'eve-gh',
    '20000000-0000-0000-0000-000000000003', now(), 'webhook'),
  ('commit:bbb222', 'commit', '30000000-0000-0000-0000-000000000001', 1001, 777, 'otto-gh',
    null, now(), 'webhook');

insert into public.github_sync_runs (installation_id, kind, status)
values ('30000000-0000-0000-0000-000000000001', 'repositories', 'succeeded');

create or replace function pg_temp.act_as(uid uuid) returns void
language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
end
$$;

-- ------------------------------------------------------------------- admin
select pg_temp.act_as('20000000-0000-0000-0000-000000000001');
select results_eq(
  $$ select count(*)::int from public.github_installations $$, $$ values (1) $$,
  'admin can read installations');
select results_eq(
  $$ select count(*)::int from public.github_webhook_deliveries $$, $$ values (2) $$,
  'admin can read webhook deliveries');
select results_eq(
  $$ select count(*)::int from public.github_activities $$, $$ values (2) $$,
  'admin can read all activities including unattributed');
select results_eq(
  $$ select count(*)::int from public.employee_github_identities $$, $$ values (1) $$,
  'admin can read identity mappings');
select results_eq(
  $$ select count(*)::int from public.github_sync_runs $$, $$ values (1) $$,
  'admin can read sync runs');

-- ------------------------------------------------------------------ manager
select pg_temp.act_as('20000000-0000-0000-0000-000000000002');
select results_eq(
  $$ select count(*)::int from public.github_installations $$, $$ values (0) $$,
  'manager cannot read privileged installation records');
select results_eq(
  $$ select count(*)::int from public.github_webhook_deliveries $$, $$ values (0) $$,
  'manager cannot read raw webhook deliveries');
select results_eq(
  $$ select count(*)::int from public.employee_github_identities $$, $$ values (0) $$,
  'manager cannot read identity mappings');
select results_eq(
  $$ select count(*)::int from public.github_repositories $$, $$ values (1) $$,
  'manager can read repositories for org-wide monitoring');
select results_eq(
  $$ select count(*)::int from public.github_activities $$, $$ values (2) $$,
  'manager can read org-wide activity for monitoring');
select throws_ok(
  $$ select public.set_employee_github_identity('20000000-0000-0000-0000-000000000004', 777, 'otto-gh') $$,
  '42501', null, 'manager cannot link identities');
select throws_ok(
  $$ select public.set_github_repository_sync_enabled('30000000-0000-0000-0000-000000000001', false) $$,
  '42501', null, 'manager cannot toggle repository sync');
select throws_ok(
  $$ select public.retry_github_webhook_delivery('30000000-0000-0000-0000-000000000002') $$,
  '42501', null, 'manager cannot retry deliveries');

-- ----------------------------------------------------------------- employee
select pg_temp.act_as('20000000-0000-0000-0000-000000000003');
select results_eq(
  $$ select count(*)::int from public.github_activities $$, $$ values (1) $$,
  'employee sees only own attributed activity');
select results_eq(
  $$ select count(*)::int from public.github_repositories $$, $$ values (0) $$,
  'employee cannot read repositories');
select results_eq(
  $$ select count(*)::int from public.github_installations $$, $$ values (0) $$,
  'employee cannot read installations');
select results_eq(
  $$ select count(*)::int from public.employee_github_identities $$, $$ values (1) $$,
  'employee sees own identity mapping');
select throws_ok(
  $$ select public.set_employee_github_identity('20000000-0000-0000-0000-000000000003', 4242, 'eve2-gh') $$,
  '42501', null, 'employee cannot link identities');

select pg_temp.act_as('20000000-0000-0000-0000-000000000004');
select results_eq(
  $$ select count(*)::int from public.github_activities $$, $$ values (0) $$,
  'unmapped employee sees no activity (unattributed rows stay private)');
select results_eq(
  $$ select count(*)::int from public.employee_github_identities $$, $$ values (0) $$,
  'employee cannot see another employee mapping');

-- ----------------------------------------------------------------- inactive
select pg_temp.act_as('20000000-0000-0000-0000-000000000005');
select results_eq(
  $$ select count(*)::int from public.github_activities $$, $$ values (0) $$,
  'inactive employee sees no GitHub activity');
select results_eq(
  $$ select count(*)::int from public.github_repositories $$, $$ values (0) $$,
  'inactive employee sees no repositories');
select throws_ok(
  $$ select public.set_employee_github_identity('20000000-0000-0000-0000-000000000005', 4242, 'ina-gh') $$,
  '42501', null, 'inactive account cannot link identities');

-- --------------------------------------------------------------------- anon
select set_config('role', 'anon', true);
select set_config('request.jwt.claims', '', true);
select throws_ok(
  $$ select count(*)::int from public.github_activities $$,
  '42501', null, 'anon cannot read GitHub activity');

-- ------------------------------------------------------- admin RPC behavior
select pg_temp.act_as('20000000-0000-0000-0000-000000000001');
select lives_ok(
  $$ select public.set_employee_github_identity('20000000-0000-0000-0000-000000000004', 777, 'otto-gh') $$,
  'admin links Otto to GitHub 777');
select results_eq(
  $$ select count(*)::int from public.github_activities
     where employee_id = '20000000-0000-0000-0000-000000000004' $$,
  $$ values (1) $$, 'linking backfills attribution for existing activity');
select throws_ok(
  $$ select public.set_employee_github_identity('20000000-0000-0000-0000-000000000003', 777, 'otto-gh') $$,
  '23505', null, 'duplicate GitHub identity mapping is rejected');
select lives_ok(
  $$ select public.clear_employee_github_identity('20000000-0000-0000-0000-000000000004') $$,
  'admin unlinks Otto');
select results_eq(
  $$ select count(*)::int from public.github_activities
     where github_actor_id = 777 and employee_id is null $$,
  $$ values (1) $$, 'unlinking returns activity to unattributed');
select lives_ok(
  $$ select public.set_github_repository_sync_enabled('30000000-0000-0000-0000-000000000001', false) $$,
  'admin disables repository sync');
select lives_ok(
  $$ select public.retry_github_webhook_delivery('30000000-0000-0000-0000-000000000002') $$,
  'admin retries a failed delivery');
select is(
  (select status::text from public.github_webhook_deliveries where id = '30000000-0000-0000-0000-000000000002'),
  'received', 'retried delivery is queued again');

select * from finish();
rollback;
