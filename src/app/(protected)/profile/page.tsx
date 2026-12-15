import type { Metadata } from "next";
import { io } from "next/cache";
import { Suspense } from "react";
import { PageFallback, PageHeader } from "@/components/shared/states";
import { RoleBadge, StatusBadge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { formatDateTimeInTimezone } from "@/lib/dates/timezone";
import { employmentStatusLabel, roleLabel } from "@/lib/permissions/roles";
import { ProfileForm } from "@/modules/auth/components/profile-form";
import { getCurrentProfile } from "@/modules/auth/queries";

export const metadata: Metadata = { title: "My Profile" };

// Auth-gated by the (protected) layout; see layout.tsx.
export const instant = false;

export default function ProfilePage() {
  return (
    <Suspense fallback={<PageFallback />}>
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
      <PageHeader title="My Profile" />

      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-2">
          <CardHeader
            title="Account"
            action={
              <div className="flex items-center gap-1.5">
                <RoleBadge
                  role={profile.role}
                  label={roleLabel(profile.role)}
                />
                <StatusBadge
                  status={profile.employment_status}
                  label={employmentStatusLabel(profile.employment_status)}
                />
              </div>
            }
          />
          <CardBody>
            <dl className="flex flex-col gap-3 text-sm">
              {rows.map(([label, value]) => (
                <div
                  key={label}
                  className="rounded-input bg-paper-2 px-3.5 py-2.5"
                >
                  <dt className="text-xs text-muted">{label}</dt>
                  <dd className="mt-0.5 font-medium text-ink">{value}</dd>
                </div>
              ))}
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
