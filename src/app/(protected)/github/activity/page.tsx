import type { Metadata } from "next";
import { io } from "next/cache";
import { Suspense } from "react";
import { EmptyState, PageHeader, Skeleton } from "@/components/shared/states";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { getCurrentProfile } from "@/modules/auth/queries";
import { ActivityList } from "@/modules/github/components/activity-list";
import { canMonitorGitHub } from "@/modules/github/permissions";
import {
  getMyGitHubIdentity,
  listGitHubIdentityLabels,
  listRecentGitHubCommits,
} from "@/modules/github/queries";
import { RECENT_COMMIT_LIMIT } from "@/modules/github/types";

export const metadata: Metadata = { title: "GitHub activity · WorkTrack" };

export default function GitHubActivityPage() {
  return (
    <Suspense fallback={<Skeleton className="h-64 w-full" />}>
      <GitHubActivityPageInner />
    </Suspense>
  );
}

async function GitHubActivityPageInner() {
  await io();
  const current = await getCurrentProfile();
  if (!current.profile) return null;
  const actor = current.profile;
  const seesAll = canMonitorGitHub(actor);

  const [identity, activities, labels] = await Promise.all([
    getMyGitHubIdentity(),
    listRecentGitHubCommits(RECENT_COMMIT_LIMIT),
    seesAll
      ? listGitHubIdentityLabels()
      : Promise.resolve(new Map<string, string>()),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="GitHub activity"
        description={
          seesAll
            ? "The 10 most recent synchronized commits across the organization."
            : "Your 10 most recent synchronized commits (linked by an administrator)."
        }
      />

      <Card>
        <CardHeader
          title="Linked GitHub identity"
          description="Attribution uses your immutable GitHub user ID, managed by administrators."
        />
        <CardBody>
          {identity ? (
            <p className="text-sm text-slate-800 dark:text-slate-100">
              <Badge className="border-emerald-200 bg-emerald-50 text-emerald-800 dark:text-emerald-200">
                @{identity.github_username} · ID {identity.github_user_id}
              </Badge>{" "}
              <span className="ml-2 text-slate-500 dark:text-slate-400">
                Activity under this identity is attributed to you.
              </span>
            </p>
          ) : (
            <p className="text-sm text-slate-600 dark:text-slate-300">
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
          description="The 10 most recent commits, newest first."
        />
        {activities.length === 0 ? (
          <EmptyState
            title="No commits yet"
            description={
              seesAll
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
