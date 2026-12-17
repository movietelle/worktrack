import type { Metadata } from "next";
import { io } from "next/cache";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { PageFallback, PageHeader } from "@/components/shared/states";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { formatWorkdayTime } from "@/lib/dates/work-hours";
import { canAccessManagement } from "@/lib/permissions/roles";
import { WorkHoursForm } from "@/modules/attendance/components/work-hours-form";
import { getOrganizationSettings } from "@/modules/attendance/queries";
import { requireActiveProfileOrRedirect } from "@/modules/auth/queries";

export const metadata: Metadata = { title: "Work hours" };

export const instant = false;

export default function WorkHoursPage() {
  return (
    <Suspense fallback={<PageFallback />}>
      <WorkHoursPageInner />
    </Suspense>
  );
}

async function WorkHoursPageInner() {
  await io();
  const profile = await requireActiveProfileOrRedirect();
  if (!canAccessManagement(profile)) redirect("/attendance");

  const settings = await getOrganizationSettings();
  if (!settings) redirect("/login");

  const timezone = settings.timezone;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Work hours"
        description={`Organization schedule in ${timezone}`}
      >
        <Link
          href="/attendance"
          className="text-sm font-medium text-accent underline-offset-4 hover:underline"
        >
          Back to attendance
        </Link>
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
