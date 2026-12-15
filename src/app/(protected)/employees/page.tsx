import type { Metadata } from "next";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import {
  EmptyState,
  PageFallback,
  PageHeader,
} from "@/components/shared/states";
import { RoleBadge, StatusBadge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  canAccessManagement,
  canAdministrateProfile,
  employmentStatusLabel,
  isAdmin,
  jobTitleForRole,
  roleLabel,
} from "@/lib/permissions/roles";
import { getCurrentProfile } from "@/modules/auth/queries";
import { EmployeeAdminForm } from "@/modules/employees/components/employee-admin-form";
import { listEmployeesForCaller } from "@/modules/employees/queries";

export const metadata: Metadata = { title: "Employees · WorkTrack" };

export default function EmployeesPage() {
  return (
    <Suspense fallback={<PageFallback />}>
      <EmployeesPageInner />
    </Suspense>
  );
}

async function EmployeesPageInner() {
  await io();
  const current = await getCurrentProfile();
  if (!current.profile) return null;
  const actor = current.profile;

  if (!canAccessManagement(actor)) {
    redirect("/dashboard");
  }

  const employees = await listEmployeesForCaller();
  const actorIsAdmin = isAdmin(actor);

  return (
    <div>
      <PageHeader
        title="Employees"
        description={
          actorIsAdmin
            ? "Manage roles and employment status. Changes are audited."
            : "Organization-wide employee directory. Role and status changes require an administrator."
        }
      />

      <Card>
        {employees.length === 0 ? (
          <EmptyState
            title="No employees visible"
            description="No employee accounts have been provisioned yet."
          />
        ) : (
          <ul className="divide-y divide-stone-200 dark:divide-stone-700">
            {employees.map((employee) => {
              const fullName =
                [employee.first_name, employee.last_name]
                  .filter(Boolean)
                  .join(" ")
                  .trim() || employee.employee_number;
              const editable =
                actorIsAdmin &&
                canAdministrateProfile(actor, employee, employee.role);
              return (
                <li key={employee.id} className="px-5 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium text-stone-900 dark:text-stone-50">
                        {fullName}
                      </p>
                      <p className="text-xs text-stone-500 dark:text-stone-400">
                        {employee.employee_number}
                        {employee.email ? ` · ${employee.email}` : ""}
                        {` · ${jobTitleForRole(employee.role)}`}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <RoleBadge
                        role={employee.role}
                        label={roleLabel(employee.role)}
                      />
                      <StatusBadge
                        status={employee.employment_status}
                        label={employmentStatusLabel(
                          employee.employment_status,
                        )}
                      />
                    </div>
                  </div>

                  {editable ? (
                    <details className="mt-3">
                      <summary className="cursor-pointer text-sm font-medium text-stone-700 hover:text-stone-900 dark:text-stone-200">
                        Edit role &amp; status
                      </summary>
                      <div className="mt-3 rounded-md border border-stone-200 bg-stone-50 p-4 dark:border-stone-700 dark:bg-stone-800/50">
                        <EmployeeAdminForm
                          employee={employee}
                          actorIsSuperAdmin={actor.role === "super_admin"}
                        />
                      </div>
                    </details>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
