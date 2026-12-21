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
import { initials } from "@/lib/utils/cn";
import { requireActiveProfileOrRedirect } from "@/modules/auth/queries";
import { EmployeeAdminForm } from "@/modules/employees/components/employee-admin-form";
import { listEmployeesForCaller } from "@/modules/employees/queries";

export const metadata: Metadata = { title: "Employees" };

export const instant = false;

export default function EmployeesPage() {
  return (
    <Suspense fallback={<PageFallback />}>
      <EmployeesPageInner />
    </Suspense>
  );
}

async function EmployeesPageInner() {
  await io();
  const actor = await requireActiveProfileOrRedirect();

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
          <ul className="divide-y divide-rule">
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
                <li
                  key={employee.id}
                  className="px-5 py-4 transition-colors hover:bg-paper-2/40"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        aria-hidden="true"
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-paper-3 text-xs font-semibold text-ink-2"
                      >
                        {initials(employee.first_name, employee.last_name)}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-ink">
                          {fullName}
                        </p>
                        <p className="truncate text-xs text-muted">
                          {employee.employee_number}
                          {employee.email ? ` · ${employee.email}` : ""}
                          {` · ${jobTitleForRole(employee.role)}`}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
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
                    <details className="mt-3 sm:pl-12">
                      <summary className="inline-flex min-h-11 cursor-pointer items-center rounded-input py-2 text-xs font-medium text-muted underline decoration-rule-2 underline-offset-4 transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus sm:min-h-0 sm:py-0 sm:no-underline">
                        Edit role &amp; status
                      </summary>
                      <div className="mt-3 rounded-card border border-rule bg-paper-2 p-4">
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
