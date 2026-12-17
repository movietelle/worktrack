-- Ensure the singleton organization row exists on hosted DBs (seed.sql is local reset only).

insert into public.organization_settings (id, name, timezone)
values (1, 'WorkTrack Organization', 'Asia/Manila')
on conflict (id) do nothing;