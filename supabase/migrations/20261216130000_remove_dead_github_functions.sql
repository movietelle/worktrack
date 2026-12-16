-- WorkTrack: drop GitHub helper functions superseded by the app store.
--
-- private.consume_github_install_state, private.purge_github_webhook_payloads,
-- and private.set_github_installation_status were defined alongside the
-- GitHub integration tables, but every caller now goes through
-- SupabaseGitHubStore in src/modules/github/store.ts (consumeInstallState,
-- purgeOldPayloads, and direct installation status updates). Nothing in
-- the app, tests, seed, or later migrations calls these functions; the
-- only remaining references are their own grants to service_role in
-- 20261215000000_github_integration.sql.

drop function if exists private.consume_github_install_state(text);
drop function if exists private.purge_github_webhook_payloads(integer);
drop function if exists private.set_github_installation_status(
  bigint,
  public.github_installation_status
);
