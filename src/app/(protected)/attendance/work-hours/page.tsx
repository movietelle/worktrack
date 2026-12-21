import type { Metadata } from "next";
import { io } from "next/cache";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import {
  EmptyState,
  PageFallback,
  PageHeader,
} from "@/components/shared/states";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { formatWorkdayTime } from "@/lib/dates/work-hours";
import { canAccessManagement } from "@/lib/permissions/roles";
import { WorkHoursForm } from "@/modules/attendance/components/work-hours-form";
import { loadOrganizationSettings } from "@/modules/attendance/queries";
import { getCurrentProfile } from "@/modules/auth/queries";

export const metadata: Metadata = { title: "Work hours" };

export const instant = false;

function settingsLoadDescription(
  code: "unconfigured" | "query_failed" | "missing_row",
  detail?: string,
): string {
  if (code === "unconfigured") {
    return "Supabase is not configured. Check NEXT_PUBLIC_SUPABASE_URL and keys in .env.local.";
  }
  if (code === "missing_row") {
    return "Organization settings are missing. Seed or create the organization_settings row (id = 1).";
  }
  const needsMigration =
    detail != null &&
    (/work_hours_enforced|clock_in_early_minutes/.test(detail) ||
      detail.includes("column"));
  const migrationHint = needsMigration
    ? " Run npm run db:reset locally, or npx supabase db push on your hosted project."
    : "";
  return `${detail ?? "Could not load organization settings."}${migrationHint}`;
}

export default function WorkHoursPage() {
  return (
    <Suspense fallback={<PageFallback />}>
      <WorkHoursPageInner />
    </Suspense>
  );
}

async function WorkHoursPageInner() {
  await io();
  const auth = await getCurrentProfile();
  if (auth.status === "configured" || auth.status === "unauthenticated") {
    redirect("/login?next=/attendance/work-hours");
  }
  if (auth.status === "incomplete") {
    redirect("/onboarding");
  }
  if (auth.status !== "active" || !auth.profile) {
    const backLinkEarly = (
      <Link
        href="/attendance"
        className="inline-flex min-h-9 items-center text-sm font-medium text-accent underline decoration-accent/40 underline-offset-4 hover:decoration-accent sm:min-h-0 sm:no-underline sm:hover:underline"
      >
        ← Back to attendance
      </Link>
    );
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Work hours" description="Organization schedule">
          {backLinkEarly}
        </PageHeader>
        <Card>
          <EmptyState
            title="Could not verify your account"
            description={
              auth.status === "inactive"
                ? "Your account is not active. Contact an administrator."
                : "Your employee profile could not be loaded. Refresh the page or sign in again."
            }
          />
        </Card>
      </div>
    );
  }
  const profile = auth.profile;

  const backLink = (
    <Link
      href="/attendance"
      className="inline-flex min-h-9 items-center text-sm font-medium text-accent underline decoration-accent/40 underline-offset-4 hover:decoration-accent sm:min-h-0 sm:no-underline sm:hover:underline"
    >
      ← Back to attendance
    </Link>
  );

  if (!canAccessManagement(profile)) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader
          title="Work hours"
          description="Organization schedule and clock-in window"
        >
          {backLink}
        </PageHeader>
        <Card>
          <EmptyState
            title="Managers and administrators only"
            description="Work hours are configured by people with manager access or higher."
          />
        </Card>
      </div>
    );
  }

  const settingsResult = await loadOrganizationSettings();
  if (!settingsResult.ok) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Work hours" description="Organization schedule">
          {backLink}
        </PageHeader>
        <Card>
          <EmptyState
            title="Could not load work hours"
            description={settingsLoadDescription(
              settingsResult.code,
              settingsResult.detail,
            )}
          />
        </Card>
      </div>
    );
  }

  const settings = settingsResult.settings;
  const timezone = settings.timezone;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Work hours"
        description={`Organization schedule in ${timezone}`}
      >
        {backLink}
      </PageHeader>

      <Card>
        <CardHeader
          title="Schedule"
          description={
            settings.work_hours_enforced
              ? `Clock-in from ${formatWorkdayTime(
                  settings.workday_start_time,
                  timezone,
                )} (${settings.clock_in_early_minutes} minutes early allowed). Early clock-out shows a warning.`
              : "Enforcement is off. Turn it on to limit early clock-in and warn on early clock-out."
          }
        />
        <CardBody>
          <WorkHoursForm
            initial={{
              workday_start_time: settings.workday_start_time,
              workday_end_time: settings.workday_end_time,
              work_hours_enforced: settings.work_hours_enforced,
              clock_in_early_minutes: settings.clock_in_early_minutes,
            }}
          />
        </CardBody>
      </Card>
    </div>
  );
}
