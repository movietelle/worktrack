"use client";

import { useActionState } from "react";
import {
  setEmploymentStatusAction,
  updateEmployeeAction,
  type EmployeeAdminState,
} from "@/modules/employees/actions";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/field";
import type { AppRole, DepartmentRow, EmploymentStatus, ProfileRow } from "@/types/database";

const initialState: EmployeeAdminState = {};

const ROLES: Array<{ value: AppRole; label: string }> = [
  { value: "employee", label: "Employee" },
  { value: "manager", label: "Manager" },
  { value: "admin", label: "Admin" },
  { value: "super_admin", label: "Super Admin" },
];

const STATUSES: Array<{ value: EmploymentStatus; label: string }> = [
  { value: "active", label: "Active" },
  { value: "inactive", label: "Inactive" },
  { value: "suspended", label: "Suspended" },
];

export function EmployeeAdminForm({
  employee,
  departments,
  actorIsSuperAdmin,
}: {
  employee: ProfileRow;
  departments: DepartmentRow[];
  actorIsSuperAdmin: boolean;
}) {
  const [state, updateAction, updating] = useActionState(updateEmployeeAction, initialState);
  const [statusState, statusAction, statusPending] = useActionState(setEmploymentStatusAction, initialState);

  return (
    <div className="flex flex-col gap-4">
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      {state.success ? <Alert tone="success">{state.success}</Alert> : null}
      {statusState.error ? <Alert tone="error">{statusState.error}</Alert> : null}

      <form action={updateAction} className="grid gap-3 sm:grid-cols-2">
        <input type="hidden" name="profile_id" value={employee.id} />
        <div>
          <Label htmlFor={`role-${employee.id}`}>Role</Label>
          <Select id={`role-${employee.id}`} name="role" defaultValue={employee.role}>
            {ROLES.map((r) => (
              <option key={r.value} value={r.value} disabled={r.value === "super_admin" && !actorIsSuperAdmin}>
                {r.label}
                {r.value === "super_admin" && !actorIsSuperAdmin ? " (super admin only)" : ""}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <Label htmlFor={`dept-${employee.id}`}>Department</Label>
          <Select id={`dept-${employee.id}`} name="department_id" defaultValue={employee.department_id ?? ""}>
            <option value="">Not assigned</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} ({d.code})
              </option>
            ))}
          </Select>
        </div>
        <div>
          <Label htmlFor={`status-${employee.id}`}>Employment status</Label>
          <Select id={`status-${employee.id}`} name="employment_status" defaultValue={employee.employment_status}>
            {STATUSES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <Label htmlFor={`job-${employee.id}`}>Job title</Label>
          <Input id={`job-${employee.id}`} name="job_title" defaultValue={employee.job_title ?? ""} />
        </div>
        <div className="sm:col-span-2">
          <Button type="submit" size="sm" disabled={updating}>
            {updating ? "Saving…" : "Save changes"}
          </Button>
        </div>
      </form>

      <form action={statusAction} className="flex flex-wrap items-end gap-2 border-t border-slate-200 pt-3 dark:border-slate-700">
        <input type="hidden" name="profile_id" value={employee.id} />
        <div>
          <Label htmlFor={`quick-status-${employee.id}`}>Quick status change</Label>
          <Select id={`quick-status-${employee.id}`} name="employment_status" defaultValue={employee.employment_status}>
            {STATUSES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </Select>
        </div>
        <Button type="submit" variant="secondary" size="sm" disabled={statusPending}>
          {statusPending ? "Applying…" : "Apply status"}
        </Button>
      </form>
    </div>
  );
}
