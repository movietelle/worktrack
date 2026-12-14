-- WorkTrack M1 seed data (local development and first deployment).
-- Idempotent: safe to re-run. Profiles are NOT seeded here because they depend
-- on Supabase Auth users; see "Bootstrap" in README.md for provisioning the
-- first super_admin.

insert into public.organization_settings (id, name, timezone)
values (1, 'WorkTrack Organization', 'Asia/Manila')
on conflict (id) do nothing;

insert into public.departments (code, name, description) values
  ('OPS', 'Operations', 'Core operations and administration'),
  ('ENG', 'Engineering', 'Software development'),
  ('HR', 'People & Culture', 'Human resources')
on conflict do nothing;
