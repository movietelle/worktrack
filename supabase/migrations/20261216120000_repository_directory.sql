-- WorkTrack: employee-safe repository names for analytics.
--
-- github_repositories is manager/admin-only under RLS, so employees cannot
-- resolve the repository behind their own activity. This view exposes only
-- (github_repository_id, full_name) to active authenticated users; like
-- employee_directory it runs with owner semantics (security_barrier) and
-- its WHERE clause is the authorization boundary.

create view public.repository_directory
  with (security_barrier = true) as
select
  r.github_repository_id,
  r.full_name
from public.github_repositories r
where private.is_active_authenticated();

revoke all on public.repository_directory from public, anon;
grant select on public.repository_directory to authenticated, service_role;
