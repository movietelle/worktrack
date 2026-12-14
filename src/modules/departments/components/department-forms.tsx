"use client";

import { useActionState } from "react";
import {
  assignManagerAction,
  createDepartmentAction,
  removeManagerAction,
  type DepartmentState,
} from "@/modules/departments/actions";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/field";
import type { DepartmentRow, ProfileRow } from "@/types/database";

const initialState: DepartmentState = {};

export function CreateDepartmentForm() {
  const [state, formAction, pending] = useActionState(createDepartmentAction, initialState);
  return (
    <form action={formAction} className="flex flex-col gap-4">
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      {state.success ? <Alert tone="success">{state.success}</Alert> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="dept-name" required>Name</Label>
          <Input id="dept-name" name="name" required maxLength={100} placeholder="e.g. Engineering" />
        </div>
        <div>
          <Label htmlFor="dept-code" required>Code</Label>
          <Input id="dept-code" name="code" required maxLength={20} placeholder="e.g. ENG" className="uppercase" />
        </div>
      </div>
      <div>
        <Label htmlFor="dept-description">Description</Label>
        <Input id="dept-description" name="description" maxLength={500} placeholder="Optional" />
      </div>
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Creating…" : "Create department"}
        </Button>
      </div>
    </form>
  );
}

export function AssignManagerForm({
  departments,
  employees,
}: {
  departments: DepartmentRow[];
  employees: ProfileRow[];
}) {
  const [state, formAction, pending] = useActionState(assignManagerAction, initialState);
  if (departments.length === 0 || employees.length === 0) return null;
  return (
    <form action={formAction} className="flex flex-col gap-4">
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      {state.success ? <Alert tone="success">{state.success}</Alert> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="assign-dept" required>Department</Label>
          <Select id="assign-dept" name="department_id" required defaultValue="">
            <option value="" disabled>Select department</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} ({d.code})
              </option>
            ))}
          </Select>
        </div>
        <div>
          <Label htmlFor="assign-profile" required>Employee</Label>
          <Select id="assign-profile" name="profile_id" required defaultValue="">
            <option value="" disabled>Select employee</option>
            {employees.map((p) => (
              <option key={p.id} value={p.id}>
                {[p.first_name, p.last_name].filter(Boolean).join(" ") || p.email} ({p.employee_number})
              </option>
            ))}
          </Select>
        </div>
      </div>
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Assigning…" : "Assign manager"}
        </Button>
      </div>
    </form>
  );
}

export function RemoveManagerButton({ departmentManagerId, label }: { departmentManagerId: string; label: string }) {
  const [state, formAction, pending] = useActionState(removeManagerAction, initialState);
  return (
    <form action={formAction} className="inline-flex flex-col items-end gap-1">
      <input type="hidden" name="department_manager_id" value={departmentManagerId} />
      <Button type="submit" variant="danger" size="sm" disabled={pending} aria-label={`Remove ${label} as manager`}>
        {pending ? "Removing…" : "Remove"}
      </Button>
      {state.error ? <span className="text-xs text-red-600 dark:text-red-400">{state.error}</span> : null}
    </form>
  );
}
