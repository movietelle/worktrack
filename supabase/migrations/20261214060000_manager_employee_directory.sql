-- WorkTrack: restrict manager access to employee profile information.
--
-- Managers keep organization-wide attendance monitoring and correction review,
-- but no longer get row access to the full profiles table (which includes
-- personal contact details such as email and phone). Instead, managers (and
-- admins, and employees for their own row) read identity/display fields
-- through the employee_directory view below.
--
-- Fields managers CAN read via employee_directory (and why):
--   id, employee_number        - join key for attendance rows + stable label
--   first_name, last_name,
--   display_name               - employee identity display in attendance/DTR
--   job_title                  - directory context shown next to the name
--   role, employment_status    - directory badges (work attributes, not
--                                personal contact details)
-- Fields managers CANNOT read through the view (not selected at all):
--   email, phone, avatar_url, hired_on, created_at, updated_at
--
-- Enforcement: the profiles RLS policy no longer includes managers, so
-- direct table reads by a manager return only their own row. The view is
-- owned by the table owner (RLS on the underlying table does not apply to
-- the owner), so its WHERE clause is the authorization rule and is checked
-- in the database via the SECURITY DEFINER helpers is_admin()/is_manager()
-- (both require an active profile) plus auth.uid() self-access.
-- security_barrier prevents user-supplied predicates from being evaluated
-- before the view filter. Anon receives no grant on the view.

drop policy if exists "profiles_select_scoped" on public.profiles;

create policy "profiles_select_scoped"
  on public.profiles for select to authenticated
  using (
    id = (select auth.uid())
    or private.is_admin()
  );

create view public.employee_directory
  with (security_barrier = true) as
select
  p.id,
  p.employee_number,
  p.first_name,
  p.last_name,
  p.display_name,
  p.job_title,
  p.role,
  p.employment_status
from public.profiles p
where p.id = (select auth.uid())
   or private.is_admin()
   or private.is_manager();

revoke all on public.employee_directory from public, anon;
grant select on public.employee_directory to authenticated, service_role;
