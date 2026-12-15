-- WorkTrack: remove profiles.display_name completely.
--
-- Employees are now identified everywhere by first_name + last_name
-- (falling back to employee_number/email where previously needed), and the
-- editable "Display name" field is gone from the profile form.
--
-- Dependency ordering: public.employee_directory selects p.display_name, so
-- the column cannot be dropped while the view still references it, and
-- CREATE OR REPLACE VIEW cannot remove a column. The view is therefore
-- dropped and recreated without display_name first (preserving the
-- active-self / admin / manager WHERE clause from
-- 20261214120000_employee_directory_active_self_access.sql and its grants),
-- then the column is dropped. Historical migrations are left untouched;
-- a fresh reset replays them before this migration.
-- No CASCADE is used.

drop view public.employee_directory;

create view public.employee_directory
  with (security_barrier = true) as
select
  p.id,
  p.employee_number,
  p.first_name,
  p.last_name,
  p.job_title,
  p.role,
  p.employment_status
from public.profiles p
where (
    private.is_active_authenticated()
    and p.id = (select auth.uid())
  )
   or private.is_admin()
   or private.is_manager();

revoke all on public.employee_directory from public, anon;
grant select on public.employee_directory to authenticated, service_role;

alter table public.profiles drop column if exists display_name;
