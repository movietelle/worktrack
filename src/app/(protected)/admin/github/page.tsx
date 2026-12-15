import type { Metadata } from "next";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import {
  EmptyState,
  PageFallback,
  PageHeader,
} from "@/components/shared/states";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { getCurrentProfile } from "@/modules/auth/queries";
import {
  initiateGitHubInstallAction,
  syncGitHubRepositoriesAction,
} from "@/modules/github/actions";
import { ActivityList } from "@/modules/github/components/activity-list";
import {
  LinkIdentityForm,
  RepositorySyncToggleForm,
  RetryDeliveryForm,
  UnlinkIdentityForm,
} from "@/modules/github/components/github-forms";
import { formatManilaDateTime } from "@/modules/github/format";
import {
  canConfigureGitHub,
  canMonitorGitHub,
} from "@/modules/github/permissions";
import {
  getGitHubOverview,
  listEmployeeGitHubLinks,
  listGitHubIdentityLabels,
  listGitHubRepositories,
  listGitHubSyncRuns,
  listRecentGitHubActivities,
  listRecentGitHubDeliveries,
  listUnmappedGitHubActors,
} from "@/modules/github/queries";

export const metadata: Metadata = { title: "GitHub integration · WorkTrack" };

const ERROR_MESSAGES: Record<string, string> = {
  forbidden: "Only administrators can perform that action.",
  not_configured:
    "GitHub App credentials are not configured on the server. Set GITHUB_APP_ID, GITHUB_APP_PRIVATE_KEY, and GITHUB_WEBHOOK_SECRET (see docs/github.md).",
  invalid_state:
    "The installation link was invalid, expired, or already used. Start the installation again.",
  cancelled: "GitHub installation was cancelled.",
  wrong_organization:
    "That installation belongs to a different GitHub organization than the one configured for WorkTrack.",
  verification_failed:
    "WorkTrack could not verify the installation with GitHub. Check the App credentials and try again.",
  invalid_installation:
    "GitHub returned an invalid installation. Start the installation again.",
  no_installation: "No active GitHub installation to synchronize yet.",
  sync_failed:
    "Repository synchronization failed. See the last synchronization error below.",
};

const STATUS_MESSAGES: Record<string, string> = {
  connected: "GitHub App connected successfully.",
  connected_sync_failed:
    "GitHub App connected, but the initial repository sync failed. Use “Sync repositories” after checking the error below.",
  synced: "Repositories synchronized.",
};

function healthLabel(overview: {
  appConfigured: boolean;
  installation: { status: string; last_synced_at: string | null } | null;
}): string {
  if (!overview.appConfigured) return "Not configured";
  if (!overview.installation) return "Not installed";
  if (overview.installation.status !== "active") {
    return `Installation ${overview.installation.status}`;
  }
  return overview.installation.last_synced_at
    ? "Connected"
    : "Connected — never synced";
}

export default function GitHubAdminPage(props: {
  searchParams: Promise<{ github_status?: string; github_error?: string }>;
}) {
  return (
    <Suspense fallback={<PageFallback />}>
      <GitHubAdminPageInner {...props} />
    </Suspense>
  );
}

async function GitHubAdminPageInner(props: {
  searchParams: Promise<{ github_status?: string; github_error?: string }>;
}) {
  await io();
  const current = await getCurrentProfile();
  if (!current.profile) return null;
  const actor = current.profile;

  if (!canMonitorGitHub(actor)) {
    redirect("/dashboard");
  }
  const isAdminUser = canConfigureGitHub(actor);
  const params = await props.searchParams;
  const errorMessage = params.github_error
    ? (ERROR_MESSAGES[params.github_error] ?? "GitHub operation failed.")
    : null;
  const statusMessage = params.github_status
    ? (STATUS_MESSAGES[params.github_status] ?? null)
    : null;

  const [
    overview,
    repositories,
    activities,
    deliveries,
    syncRuns,
    employeeLinks,
    unmappedActors,
  ] = await Promise.all([
    getGitHubOverview(),
    listGitHubRepositories(),
    listRecentGitHubActivities(25),
    isAdminUser ? listRecentGitHubDeliveries() : Promise.resolve([]),
    isAdminUser ? listGitHubSyncRuns() : Promise.resolve([]),
    isAdminUser ? listEmployeeGitHubLinks() : Promise.resolve([]),
    isAdminUser ? listUnmappedGitHubActors() : Promise.resolve([]),
  ]);

  // Labels only need to cover the ≤25 displayed activities: admins reuse
  // the identity-mapping query above; managers fetch just those ids
  // instead of the whole directory.
  const employeeLabels = isAdminUser
    ? new Map(employeeLinks.map((l) => [l.employeeId, l.employeeLabel]))
    : await listGitHubIdentityLabels(
        activities.flatMap((a) => (a.employee_id ? [a.employee_id] : [])),
      );

  const installation = overview?.installation ?? null;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="GitHub integration"
        description={
          isAdminUser
            ? "Connect the GitHub App, synchronize repositories, and monitor activity ingestion."
            : "Organization-wide GitHub activity monitoring (read-only). Configuration requires an administrator."
        }
      />

      {errorMessage ? <Alert tone="error">{errorMessage}</Alert> : null}
      {statusMessage ? <Alert tone="success">{statusMessage}</Alert> : null}
      {!isAdminUser ? (
        <Alert tone="info">
          You can monitor synchronized activity, but installing the app,
          changing synchronization, retrying deliveries, and linking identities
          require an administrator.
        </Alert>
      ) : null}

      <Card>
        <CardHeader
          title="Connection overview"
          description="GitHub App installation and synchronization health."
        />
        <CardBody>
          {!overview ? (
            <Alert tone="error">GitHub overview is unavailable.</Alert>
          ) : (
            <div className="flex flex-col gap-4">
              <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <dt className="text-xs font-medium text-stone-500">
                    App credentials
                  </dt>
                  <dd className="mt-1">
                    {overview.appConfigured ? (
                      <Badge className="border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
                        Configured (server-side)
                      </Badge>
                    ) : (
                      <Badge className="border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
                        Not configured
                      </Badge>
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-stone-500">Health</dt>
                  <dd className="mt-1 text-stone-800 dark:text-stone-100">
                    {healthLabel(overview)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-stone-500">
                    Installation status
                  </dt>
                  <dd className="mt-1 text-stone-800 dark:text-stone-100">
                    {installation
                      ? installation.status.replaceAll("_", " ")
                      : "No installation"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-stone-500">
                    GitHub organization
                  </dt>
                  <dd className="mt-1 text-stone-800 dark:text-stone-100">
                    {installation?.account_login ?? "—"}
                    {installation?.account_type
                      ? ` (${installation.account_type})`
                      : ""}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-stone-500">
                    Last successful synchronization
                  </dt>
                  <dd className="mt-1 text-stone-800 dark:text-stone-100">
                    {formatManilaDateTime(installation?.last_synced_at)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-stone-500">
                    Repositories / activities
                  </dt>
                  <dd className="mt-1 text-stone-800 dark:text-stone-100">
                    {overview.repositoriesTotal} repositories (
                    {overview.repositoriesSyncEnabled} syncing) ·{" "}
                    {overview.activitiesTotal} activities (
                    {overview.unattributedActivities} unattributed) ·{" "}
                    {overview.failedDeliveries} failed deliveries
                  </dd>
                </div>
              </dl>
              {installation?.last_sync_error ? (
                <Alert tone="error">
                  Last synchronization error ({installation.last_sync_status}):{" "}
                  {installation.last_sync_error}
                </Alert>
              ) : null}
              {overview.lastSyncRun ? (
                <p className="text-xs text-stone-500 dark:text-stone-400">
                  Latest {overview.lastSyncRun.kind} run:{" "}
                  {overview.lastSyncRun.status} · started{" "}
                  {formatManilaDateTime(overview.lastSyncRun.started_at)}
                  {overview.lastSyncRun.error
                    ? ` · ${overview.lastSyncRun.error}`
                    : ""}
                </p>
              ) : null}
              {isAdminUser ? (
                <div className="flex flex-wrap gap-2">
                  <form action={initiateGitHubInstallAction}>
                    <Button type="submit" disabled={!overview.appConfigured}>
                      {installation
                        ? "Reconnect GitHub App"
                        : "Install GitHub App"}
                    </Button>
                  </form>
                  <form action={syncGitHubRepositoriesAction}>
                    <Button
                      type="submit"
                      variant="secondary"
                      disabled={!overview.appConfigured || !installation}
                    >
                      Sync repositories
                    </Button>
                  </form>
                </div>
              ) : null}
              {!overview.webhookConfigured ? (
                <p className="text-xs text-stone-500 dark:text-stone-400">
                  Webhook secret is not configured (GITHUB_WEBHOOK_SECRET) —
                  deliveries cannot be accepted yet.
                </p>
              ) : null}
            </div>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Repositories"
          description="Synchronized from the GitHub installation. Renames update the same repository."
        />
        {repositories.length === 0 ? (
          <EmptyState
            title="No repositories synchronized"
            description="Install the GitHub App and run a sync to populate this list."
          />
        ) : (
          <ul className="divide-y divide-stone-200 dark:divide-stone-700">
            {repositories.map((repo) => (
              <li
                key={repo.id}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"
              >
                <div>
                  <p className="text-sm font-medium text-stone-900 dark:text-stone-50">
                    {repo.full_name}
                  </p>
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    {repo.default_branch
                      ? `default: ${repo.default_branch} · `
                      : ""}
                    last synced {formatManilaDateTime(repo.last_synced_at)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {repo.visibility ? <Badge>{repo.visibility}</Badge> : null}
                  {repo.is_archived ? (
                    <Badge className="border-stone-300 bg-stone-100 text-stone-600 dark:text-stone-300">
                      Archived
                    </Badge>
                  ) : null}
                  {repo.removed_at ? (
                    <Badge className="border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
                      Removed
                    </Badge>
                  ) : repo.sync_enabled ? (
                    <Badge className="border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
                      Sync on
                    </Badge>
                  ) : (
                    <Badge className="border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
                      Sync off
                    </Badge>
                  )}
                  {isAdminUser && !repo.removed_at ? (
                    <RepositorySyncToggleForm
                      repositoryId={repo.id}
                      syncEnabled={repo.sync_enabled}
                    />
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader
          title="Recent activity"
          description="Normalized employee activity across the organization (managers/admins excluded). Unattributed rows need an identity link below."
        />
        {activities.length === 0 ? (
          <EmptyState
            title="No activity yet"
            description="Pushes, pull requests, issues, reviews, comments, and releases appear here after the first webhook or reconciliation."
          />
        ) : (
          <ActivityList
            activities={activities}
            employeeLabels={employeeLabels}
          />
        )}
      </Card>

      {isAdminUser ? (
        <>
          <Card>
            <CardHeader
              title="Webhook deliveries"
              description="Durable ingestion queue. Raw payloads are restricted to administrators and purged after the retention window."
            />
            {deliveries.length === 0 ? (
              <EmptyState
                title="No deliveries yet"
                description="GitHub webhook deliveries appear here once the app is installed."
              />
            ) : (
              <ul className="divide-y divide-stone-200 dark:divide-stone-700">
                {deliveries.map((delivery) => (
                  <li
                    key={delivery.id}
                    className="flex flex-wrap items-start justify-between gap-3 px-5 py-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-stone-900 dark:text-stone-50">
                        {delivery.event_type}
                        {delivery.action ? ` · ${delivery.action}` : ""}
                      </p>
                      <p className="text-xs text-stone-500 dark:text-stone-400">
                        {formatManilaDateTime(delivery.received_at)} · delivery{" "}
                        {delivery.delivery_id.slice(0, 8)}… · attempts{" "}
                        {delivery.attempts} · status {delivery.status}
                      </p>
                      {delivery.last_error ? (
                        <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                          {delivery.last_error}
                        </p>
                      ) : null}
                    </div>
                    {delivery.status === "failed" ||
                    delivery.status === "ignored" ? (
                      <RetryDeliveryForm deliveryUuid={delivery.id} />
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <CardHeader
              title="Employee identity mapping"
              description="Link employees to GitHub identities by immutable GitHub user ID. Linking is audited and backfills attribution."
            />
            <CardBody className="flex flex-col gap-6">
              {unmappedActors.length > 0 ? (
                <div>
                  <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-50">
                    Unmapped GitHub activity
                  </h3>
                  <ul className="mt-2 flex flex-col gap-1 text-sm text-stone-700 dark:text-stone-200">
                    {unmappedActors.map((unmapped) => (
                      <li key={unmapped.githubUserId}>
                        @{unmapped.githubUsername} (ID {unmapped.githubUserId})
                        — {unmapped.activityCount} unattributed activit
                        {unmapped.activityCount === 1 ? "y" : "ies"}, latest{" "}
                        {formatManilaDateTime(unmapped.lastSeenAt)}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {employeeLinks.length === 0 ? (
                <EmptyState
                  title="No employees"
                  description="Employee accounts appear here once provisioned."
                />
              ) : (
                <ul className="flex flex-col gap-5">
                  {employeeLinks.map((link) => (
                    <li
                      key={link.employeeId}
                      className="border-t border-stone-200 pt-4 first:border-t-0 first:pt-0 dark:border-stone-700"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-medium text-stone-900 dark:text-stone-50">
                          {link.employeeLabel}
                        </p>
                        {link.mapping ? (
                          <span className="flex items-center gap-2">
                            <Badge className="border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
                              @{link.mapping.github_username} · ID{" "}
                              {link.mapping.github_user_id}
                            </Badge>
                            <UnlinkIdentityForm employeeId={link.employeeId} />
                          </span>
                        ) : (
                          <Badge className="border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
                            Not linked
                          </Badge>
                        )}
                      </div>
                      {!link.mapping ? (
                        <div className="mt-2">
                          <LinkIdentityForm employeeId={link.employeeId} />
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>

          {syncRuns.length > 0 ? (
            <Card>
              <CardHeader
                title="Synchronization runs"
                description="Recent repository sync and reconciliation runs."
              />
              <ul className="divide-y divide-stone-200 dark:divide-stone-700">
                {syncRuns.map((run) => (
                  <li key={run.id} className="px-5 py-3 text-sm">
                    <span className="font-medium text-stone-900 dark:text-stone-50">
                      {run.kind} — {run.status}
                    </span>{" "}
                    <span className="text-stone-500 dark:text-stone-400">
                      {formatManilaDateTime(run.started_at)}
                      {run.error ? ` · ${run.error}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
