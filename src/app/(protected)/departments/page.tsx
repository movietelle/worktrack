import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/modules/auth/queries";
import {
  listDepartmentManagers,
  listDepartments,
  listManagedDepartmentIds,
} from "@/modules/departments/queries";
import { listEmployeesForCaller } from "@/modules/employees/queries";
import { canAccessManagement, isAdmin } from "@/lib/permissions/roles";
import { PageHeader, EmptyState } from "@/components/shared/states";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  AssignManagerForm,
  CreateDepartmentForm,
  RemoveManagerButton,
} from "@/modules/departments/components/department-forms";

export const metadata: Metadata = { title: "Departments · WorkTrack" };

export default async function DepartmentsPage() {
  const current = await getCurrentProfile();
  if (!current.profile) return null;
  const actor = current.profile;

  if (!canAccessManagement(actor)) {
    redirect("/dashboard");
  }

  const actorIsAdmin = isAdmin(actor);
  const [departments, managers, managedIds, employees] = await Promise.all([
    listDepartments(),
    listDepartmentManagers(),
    listManagedDepartmentIds(),
    actorIsAdmin ? listEmployeesForCaller() : Promise.resolve([]),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Departments"
        description={
          actorIsAdmin
            ? "Create departments and assign managers. Manager assignments control department-scoped access."
            : "Departments you manage are marked below."
        }
      />

      <Card>
        <CardHeader title="All departments" />
        {departments.length === 0 ? (
          <EmptyState title="No departments yet" description="Departments appear here after they are created." />
        ) : (
          <ul className="divide-y divide-slate-200 dark:divide-slate-700">
            {departments.map((dept) => {
              const deptManagers = managers.filter((m) => m.department_id === dept.id);
              return (
                <li key={dept.id} className="px-5 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-50">
                        {dept.name}{" "}
                        <Badge>{dept.code}</Badge>{" "}
                        {managedIds.includes(dept.id) ? <Badge>You manage this</Badge> : null}
                        {!dept.is_active ? <Badge>Inactive</Badge> : null}
                      </p>
                      {dept.description ? (
                        <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">{dept.description}</p>
                      ) : null}
                    </div>
                  </div>
                  <div className="mt-2 text-sm text-slate-600 dark:text-slate-300">
                    <span className="text-slate-500 dark:text-slate-400">Managers: </span>
                    {deptManagers.length === 0 ? (
                      <span>none assigned</span>
                    ) : (
                      <ul className="mt-1 flex flex-col gap-1">
                        {deptManagers.map((m) => {
                          const label = m.profile
                            ? [m.profile.first_name, m.profile.last_name].filter(Boolean).join(" ") || m.profile.email
                            : m.profile_id;
                          return (
                            <li key={m.id} className="flex items-center justify-between gap-3">
                              <span>
                                {label}
                                {m.profile ? <span className="text-slate-500 dark:text-slate-400"> · {m.profile.email}</span> : null}
                              </span>
                              {actorIsAdmin ? <RemoveManagerButton departmentManagerId={m.id} label={label} /> : null}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {actorIsAdmin ? (
        <>
          <Card>
            <CardHeader title="Create department" description="Codes are unique and stored uppercase." />
            <CardBody>
              <CreateDepartmentForm />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Assign department manager" description="Managers can view employees in their department only." />
            <CardBody>
              <AssignManagerForm departments={departments} employees={employees} />
            </CardBody>
          </Card>
        </>
      ) : null}
    </div>
  );
}
