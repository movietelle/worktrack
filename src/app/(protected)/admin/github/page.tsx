import type { Metadata } from "next";
import { io } from "next/cache";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { PageFallback, PageHeader } from "@/components/shared/states";
import { Alert } from "@/components/ui/alert";
import { requireActiveProfileOrRedirect } from "@/modules/auth/queries";
import {
  GitHubDeliveriesCard,
  GitHubIdentityMappingCard,
  GitHubOverviewCard,
  GitHubRepositoriesCard,
  GitHubSyncRunsCard,
} from "@/modules/github/components/admin-sections";
import {
  canConfigureGitHub,
  canMonitorGitHub,
} from "@/modules/github/permissions";
import {
  getGitHubOverview,
  listEmployeeGitHubLinks,
  listGitHubRepositories,
  listGitHubSyncRuns,
  listRecentGitHubDeliveries,
  listUnmappedGitHubActors,
} from "@/modules/github/queries";

export const metadata: Metadata = { title: "GitHub integration" };

export const instant = false;

const ERROR_MESSAGES: Record<string, string> = {
  forbidden: "Only administrators can perform that action.",
  not_configured:
    "GitHub App credentials are not configured on the server. Set GITHUB_APP_ID, GITHUB_APP_PRIVATE_KEY, and GITHUB_WEBHOOK_SECRET (see docs/github.md).",
  invalid_state:
    "The installation link was invalid, expired, or already used. Start the installation again.",
  wrong_initiator:
    "Finish installation as the admin who started it, or start again.",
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
  audit_failed: "Could not record install in the audit log. Try again.",
};

const STATUS_MESSAGES: Record<string, string> = {
  connected: "GitHub App connected successfully.",
  connected_sync_failed:
    "GitHub App connected, but the initial repository sync failed. Use “Sync repositories” after checking the error below.",
  synced: "Repositories synchronized.",
};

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
  const actor = await requireActiveProfileOrRedirect();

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
    deliveries,
    syncRuns,
    employeeLinks,
    unmappedActors,
  ] = await Promise.all([
    getGitHubOverview(),
    listGitHubRepositories(),
    isAdminUser ? listRecentGitHubDeliveries() : Promise.resolve([]),
    isAdminUser ? listGitHubSyncRuns() : Promise.resolve([]),
    isAdminUser ? listEmployeeGitHubLinks() : Promise.resolve([]),
    isAdminUser ? listUnmappedGitHubActors() : Promise.resolve([]),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="GitHub integration"
        description={
          isAdminUser
            ? "Connect the GitHub App, synchronize repositories, and monitor ingestion."
            : "Installation and ingestion health (read-only). Configuration requires an administrator."
        }
      >
        <Link
          href="/github/activity"
          className="text-sm font-medium text-accent underline-offset-4 hover:underline"
        >
          GitHub activity
        </Link>
      </PageHeader>

      {errorMessage ? <Alert tone="error">{errorMessage}</Alert> : null}
      {statusMessage ? <Alert tone="success">{statusMessage}</Alert> : null}
      {!isAdminUser ? (
        <Alert tone="info">
          You can monitor synchronized activity, but installing the app,
          changing synchronization, retrying deliveries, and linking identities
          require an administrator.
        </Alert>
      ) : null}

      <GitHubOverviewCard overview={overview} isAdminUser={isAdminUser} />

      <GitHubRepositoriesCard
        repositories={repositories}
        isAdminUser={isAdminUser}
      />

      {isAdminUser ? (
        <>
          <GitHubDeliveriesCard deliveries={deliveries} />
          <GitHubIdentityMappingCard
            employeeLinks={employeeLinks}
            unmappedActors={unmappedActors}
          />
          <GitHubSyncRunsCard syncRuns={syncRuns} />
        </>
      ) : null}
    </div>
  );
}
