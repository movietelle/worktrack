-- WorkTrack: require active employment for self-access to employee_directory.
--
-- The view bypasses profiles RLS (owner semantics), so its WHERE clause is the
-- authorization boundary. Raw auth.uid() self-match let inactive/suspended
-- users read their own directory row while is_manager()/is_admin() already
-- require active employment via the SECURITY DEFINER helpers.

create or replace view public.employee_directory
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
where (
    private.is_active_authenticated()
    and p.id = (select auth.uid())
  )
   or private.is_admin()
   or private.is_manager();