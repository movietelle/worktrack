import type { Metadata } from "next";
import { io } from "next/cache";
import Link from "next/link";
import { Suspense } from "react";
import { PageFallback, PageHeader } from "@/components/shared/states";
import { RoleBadge, StatusBadge } from "@/components/ui/badge";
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
    <Suspense fallback={<PageFallback />}>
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
  let orgName: string | null = null;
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

  const headerDescription = [orgName, timezone].filter(Boolean).join(" · ");

  const accountRows: Array<[string, string]> = [
    ["Employee number", profile.employee_number],
    [
      "Member since",
      formatDateTimeInTimezone(profile.created_at, timezone, {
        hour: undefined,
        minute: undefined,
      }),
    ],
    ...(activeEmployees !== null
      ? ([["Active employees", String(activeEmployees)]] as Array<
          [string, string]
        >)
      : []),
  ];

  const attendanceLinks = [
    {
      href: "/attendance",
      label: "Clock in / out",
      detail: "Today's attendance",
    },
    {
      href: "/attendance/dtr",
      label: "Daily Time Record",
      detail: "Monthly record for printing",
    },
    {
      href: "/attendance/adjustments",
      label: "Request a correction",
      detail: "Fix incorrect times",
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={displayName} description={headerDescription} />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Account" />
          <CardBody>
            <dl className="flex flex-col gap-4 text-sm">
              {accountRows.map(([label, value]) => (
                <div key={label}>
                  <dt className="text-stone-500 dark:text-stone-400">
                    {label}
                  </dt>
                  <dd className="mt-0.5 font-medium text-stone-900 dark:text-stone-50">
                    {value}
                  </dd>
                </div>
              ))}
              <div>
                <dt className="text-stone-500 dark:text-stone-400">
                  Role &amp; status
                </dt>
                <dd className="mt-1.5 flex flex-wrap gap-2">
                  <RoleBadge
                    role={profile.role}
                    label={roleLabel(profile.role)}
                  />
                  <StatusBadge
                    status={profile.employment_status}
                    label={employmentStatusLabel(profile.employment_status)}
                  />
                </dd>
              </div>
            </dl>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Attendance" />
          <ul className="divide-y divide-stone-200 dark:divide-stone-700">
            {attendanceLinks.map((link) => (
              <li key={link.href}>
                <Link
                  href={link.href}
                  className="flex items-center justify-between gap-3 px-5 py-3.5 hover:bg-stone-50 dark:hover:bg-stone-800"
                >
                  <span>
                    <span className="block text-sm font-medium text-stone-900 dark:text-stone-50">
                      {link.label}
                    </span>
                    <span className="block text-xs text-stone-500 dark:text-stone-400">
                      {link.detail}
                    </span>
                  </span>
                  <span
                    aria-hidden="true"
                    className="text-stone-400 dark:text-stone-500"
                  >
                    →
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
