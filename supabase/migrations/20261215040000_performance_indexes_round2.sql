-- Round 2 query-performance indexes (see 20261215030000 for round 1):
--  * attachBreaks() filters breaks by attendance_id IN (...) and orders by
--    break_start_at — a composite serves both without a sort.
--  * listEnabledRepositories() filters (installation, sync_enabled,
--    is_archived=false, removed_at null) ordered by full_name — a partial
--    composite over just the sync-enabled rows serves it in index order.
--  * The GitHub activity feeds read the unattributed partition as
--    (employee_id is null) ordered by occurred_at desc — the existing
--    unmapped partial index also requires github_actor_id is not null, so
--    actor-less commits fell back to scanning the occurred_at index.

create index if not exists attendance_breaks_attendance_start_idx
  on public.attendance_breaks (attendance_id, break_start_at);

create index if not exists github_repositories_enabled_name_idx
  on public.github_repositories (installation_id, full_name)
  where sync_enabled and not is_archived and removed_at is null;

create index if not exists github_activities_unattributed_occurred_idx
  on public.github_activities (occurred_at desc)
  where employee_id is null;
