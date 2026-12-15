import type { Metadata } from "next";
import { io } from "next/cache";
import { Suspense } from "react";
import {
  EmptyState,
  PageFallback,
  PageHeader,
} from "@/components/shared/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Label, Select } from "@/components/ui/field";
import { getCurrentProfile } from "@/modules/auth/queries";
import { ActivityList } from "@/modules/github/components/activity-list";
import { canMonitorGitHub } from "@/modules/github/permissions";
import {
  getMyGitHubIdentity,
  listGitHubEmployeeDirectory,
  listRecentGitHubCommits,
} from "@/modules/github/queries";
import { RECENT_COMMIT_LIMIT } from "@/modules/github/types";

export const metadata: Metadata = { title: "GitHub activity · WorkTrack" };

type GitHubActivityPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default function GitHubActivityPage(props: GitHubActivityPageProps) {
  return (
    <Suspense fallback={<PageFallback />}>
      <GitHubActivityPageInner {...props} />
    </Suspense>
  );
}

async function GitHubActivityPageInner({
  searchParams,
}: GitHubActivityPageProps) {
  await io();
  const params = await searchParams;
  const employeeParam = params.employee;
  const employeeIdParam = Array.isArray(employeeParam)
    ? employeeParam[0]
    : employeeParam;

  const current = await getCurrentProfile();
  if (!current.profile) return null;
  const actor = current.profile;
  const seesAll = canMonitorGitHub(actor);

  // One directory fetch provides both the filter options and the labels.
  const directory = seesAll ? await listGitHubEmployeeDirectory() : [];
  const labels = new Map(directory.map((e) => [e.id, e.label]));
  const employeeIds = directory.map((e) => e.id);
  const employeeIdSet = new Set(employeeIds);
  // Only managers/admins may filter, and only by a role=employee profile
  // (managers/admins do no GitHub work, so they are not filter options).
  const selectedEmployeeId =
    seesAll && employeeIdParam && employeeIdSet.has(employeeIdParam)
      ? employeeIdParam
      : null;
  const selectedEmployeeName = selectedEmployeeId
    ? labels.get(selectedEmployeeId)
    : null;
  const employeeOptions = employeeIds
    .map((id) => [id, labels.get(id) ?? id] as const)
    .toSorted((a, b) => a[1].localeCompare(b[1]));

  const [identity, activities] = await Promise.all([
    getMyGitHubIdentity(),
    listRecentGitHubCommits(
      RECENT_COMMIT_LIMIT,
      selectedEmployeeId ?? undefined,
    ),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="GitHub activity"
        description={
          seesAll
            ? "The 10 most recent synchronized commits across the organization."
            : "Your 10 most recent synchronized commits."
        }
      />

      <Card>
        <CardHeader
          title="Linked GitHub identity"
          description="Attribution uses your immutable GitHub user ID, managed by administrators."
        />
        <CardBody>
          {identity ? (
            <p className="text-sm text-stone-800 dark:text-stone-100">
              <Badge className="border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
                @{identity.github_username} · ID {identity.github_user_id}
              </Badge>{" "}
              <span className="ml-2 text-stone-500 dark:text-stone-400">
                Activity under this identity is attributed to you.
              </span>
            </p>
          ) : (
            <p className="text-sm text-stone-600 dark:text-stone-300">
              No GitHub identity is linked to your account yet. Ask an
              administrator to link one from{" "}
              <span className="font-medium">Admin → GitHub integration</span>.
              Unlinked activity is still recorded, just not attributed.
            </p>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title={seesAll ? "Recent commits" : "Your recent commits"}
          description={
            selectedEmployeeName
              ? `The 10 most recent commits by ${selectedEmployeeName}, newest first.`
              : "The 10 most recent commits, newest first."
          }
        />
        {seesAll ? (
          <form
            method="get"
            action="/github/activity"
            className="flex flex-wrap items-end gap-3 border-b border-stone-200 px-5 py-4 dark:border-stone-700"
          >
            <div>
              <Label htmlFor="employee">Employee</Label>
              <Select
                id="employee"
                name="employee"
                defaultValue={selectedEmployeeId ?? ""}
              >
                <option value="">All employees</option>
                {employeeOptions.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </Select>
            </div>
            <Button type="submit" variant="secondary">
              Filter
            </Button>
          </form>
        ) : null}
        {activities.length === 0 ? (
          <EmptyState
            title="No commits yet"
            description={
              selectedEmployeeName
                ? `No attributed commits for ${selectedEmployeeName} yet. They appear once events are received or reconciled under their linked GitHub identity.`
                : seesAll
                  ? "Commits appear after the GitHub App is installed and events are received or reconciled."
                  : "Your attributed commits will appear here once events are synchronized."
            }
          />
        ) : (
          <ActivityList activities={activities} employeeLabels={labels} />
        )}
      </Card>
    </div>
  );
}
