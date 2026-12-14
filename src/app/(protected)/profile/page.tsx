import type { Metadata } from "next";
import { io } from "next/cache";
import { Suspense } from "react";
import { PageHeader, Skeleton } from "@/components/shared/states";
import { RoleBadge, StatusBadge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { formatDateTimeInTimezone } from "@/lib/dates/timezone";
import { employmentStatusLabel, roleLabel } from "@/lib/permissions/roles";
import { ProfileForm } from "@/modules/auth/components/profile-form";
import { getCurrentProfile } from "@/modules/auth/queries";

export const metadata: Metadata = { title: "My Profile · WorkTrack" };

export default function ProfilePage() {
  return (
    <Suspense fallback={<Skeleton className="h-64 w-full" />}>
      <ProfilePageInner />
    </Suspense>
  );
}

async function ProfilePageInner() {
  await io();
  const current = await getCurrentProfile();
  if (!current.profile) return null;
  const profile = current.profile;

  const rows: Array<[string, string]> = [
    ["Employee number", profile.employee_number],
    ["Email", profile.email],
    [
      "Member since",
      formatDateTimeInTimezone(profile.created_at, "Asia/Manila", {
        hour: undefined,
        minute: undefined,
      }),
    ],
  ];

  return (
    <div>
      <PageHeader
        title="My Profile"
        description="Your personal details. Privileged fields are administrator-managed."
      />

      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-2">
          <CardHeader title="Account" />
          <CardBody>
            <dl className="flex flex-col gap-4 text-sm">
              {rows.map(([label, value]) => (
                <div key={label}>
                  <dt className="text-slate-500 dark:text-slate-400">
                    {label}
                  </dt>
                  <dd className="mt-0.5 font-medium text-slate-900 dark:text-slate-50">
                    {value}
                  </dd>
                </div>
              ))}
              <div>
                <dt className="text-slate-500 dark:text-slate-400">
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

        <Card className="lg:col-span-3">
          <CardHeader
            title="Personal details"
            description="Changes save immediately."
          />
          <CardBody>
            <ProfileForm profile={profile} />
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
