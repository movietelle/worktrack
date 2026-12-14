import type { Metadata } from "next";
import { getCurrentProfile } from "@/modules/auth/queries";
import { listDepartments } from "@/modules/departments/queries";
import { formatDateTimeInTimezone } from "@/lib/dates/timezone";
import { roleLabel, employmentStatusLabel } from "@/lib/permissions/roles";
import { PageHeader } from "@/components/shared/states";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { RoleBadge, StatusBadge } from "@/components/ui/badge";
import { ProfileForm } from "@/modules/auth/components/profile-form";

export const metadata: Metadata = { title: "My Profile · WorkTrack" };

export default async function ProfilePage() {
  const current = await getCurrentProfile();
  if (!current.profile) return null;
  const profile = current.profile;

  const departments = await listDepartments();
  const departmentName = departments.find((d) => d.id === profile.department_id)?.name ?? "Not assigned";

  const rows: Array<[string, string]> = [
    ["Employee number", profile.employee_number],
    ["Email", profile.email],
    ["Department", departmentName],
    ["Member since", formatDateTimeInTimezone(profile.created_at, "Asia/Manila", { hour: undefined, minute: undefined })],
  ];

  return (
    <div>
      <PageHeader title="My Profile" description="Your personal details. Privileged fields are administrator-managed." />

      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-2">
          <CardHeader title="Account" />
          <CardBody>
            <dl className="flex flex-col gap-4 text-sm">
              {rows.map(([label, value]) => (
                <div key={label}>
                  <dt className="text-slate-500 dark:text-slate-400">{label}</dt>
                  <dd className="mt-0.5 font-medium text-slate-900 dark:text-slate-50">{value}</dd>
                </div>
              ))}
              <div>
                <dt className="text-slate-500 dark:text-slate-400">Role &amp; status</dt>
                <dd className="mt-1.5 flex flex-wrap gap-2">
                  <RoleBadge role={profile.role} label={roleLabel(profile.role)} />
                  <StatusBadge status={profile.employment_status} label={employmentStatusLabel(profile.employment_status)} />
                </dd>
              </div>
            </dl>
          </CardBody>
        </Card>

        <Card className="lg:col-span-3">
          <CardHeader title="Personal details" description="Changes save immediately." />
          <CardBody>
            <ProfileForm profile={profile} />
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
