import type { Metadata } from "next";
import { io } from "next/cache";
import { Suspense } from "react";
import { PageHeader, Skeleton } from "@/components/shared/states";
import { Badge, RoleBadge, StatusBadge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { formatDateTimeInTimezone } from "@/lib/dates/timezone";
import {
  canAccessManagement,
  employmentStatusLabel,
  isAdmin,
  roleLabel,
} from "@/lib/permissions/roles";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/modules/auth/queries";

export const metadata: Metadata = { title: "Dashboard · WorkTrack" };

export default function DashboardPage() {
  return (
    <Suspense fallback={<Skeleton className="h-64 w-full" />}>
      <DashboardPageInner />
    </Suspense>
  );
}

async function DashboardPageInner() {
  // Cache Components: cookies() resolving during runtime prerender does not
  // by itself defer later synchronous reads (incl. inside auth helpers), so
  // gate the whole request-data path behind io() inside this Suspense.
  await io();
  const current = await getCurrentProfile();
  if (!current.profile) return null;
  const profile = current.profile;

  const supabase = await createClient();
  let orgName = "WorkTrack Organization";
  let timezone = "Asia/Manila";
  let activeEmployees: number | null = null;

  if (supabase) {
    // Org settings and the active-employee count are independent.
    const empCountQuery = canAccessManagement(profile)
      ? // Managers cannot read the profiles table organization-wide; count
        // active staff through the restricted directory view instead.
        supabase
          .from(isAdmin(profile) ? "profiles" : "employee_directory")
          .select("id", { count: "exact", head: true })
          .eq("employment_status", "active")
      : null;
    const [{ data: org }, empCount] = await Promise.all([
      supabase
        .from("organization_settings")
        .select("name, timezone")
        .eq("id", 1)
        .maybeSingle(),
      empCountQuery,
    ]);
    if (org) {
      orgName = org.name;
      timezone = org.timezone;
    }
    activeEmployees = empCount?.count ?? null;
  }

  const displayName =
    [profile.first_name, profile.last_name].filter(Boolean).join(" ").trim() ||
    profile.email;

  return (
    <div>
      <PageHeader
        title={`Welcome, ${displayName.split(" ")[0]}`}
        description={`${orgName} · times shown in ${timezone}`}
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {activeEmployees !== null ? (
          <Card>
            <CardBody>
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Active employees
              </p>
              <p className="mt-1 text-2xl font-semibold text-slate-900 dark:text-slate-50">
                {activeEmployees}
              </p>
            </CardBody>
          </Card>
        ) : null}
        <Card>
          <CardBody>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Your role
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <RoleBadge role={profile.role} label={roleLabel(profile.role)} />
              <StatusBadge
                status={profile.employment_status}
                label={employmentStatusLabel(profile.employment_status)}
              />
            </div>
          </CardBody>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader
          title="Manual attendance is live (M2)"
          description="Authentication, profiles, attendance, and DTR are live."
        />
        <CardBody>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Manual clock-in/out, breaks, and your Daily Time Record are
            available under Attendance. GitHub activity, AI accomplishment
            reports, and approvals arrive in later milestones. Your account and
            role are managed by administrators.
          </p>
          <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-slate-500 dark:text-slate-400">
                Employee number
              </dt>
              <dd className="font-medium text-slate-900 dark:text-slate-50">
                {profile.employee_number}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500 dark:text-slate-400">
                Member since
              </dt>
              <dd className="font-medium text-slate-900 dark:text-slate-50">
                {formatDateTimeInTimezone(profile.created_at, timezone, {
                  hour: undefined,
                  minute: undefined,
                })}
              </dd>
            </div>
          </dl>
          <div className="mt-4 flex gap-2">
            <Badge>M1 · Foundation</Badge>
          </div>
        </CardBody>
      </Card>
    </div>
  );
}
