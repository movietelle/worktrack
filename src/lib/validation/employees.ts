import { z } from "zod";

export const appRoleSchema = z.enum(["super_admin", "admin", "manager", "employee"]);
export const employmentStatusSchema = z.enum(["active", "inactive", "suspended"]);

const uuidOrEmpty = z.string().uuid("Invalid department").optional().or(z.literal(""));

/** Admin-only employee administration payload (role/department/status). */
export const adminProfileUpdateSchema = z
  .object({
    profile_id: z.string().uuid("Invalid employee"),
    role: appRoleSchema,
    employment_status: employmentStatusSchema,
    department_id: uuidOrEmpty,
    job_title: z.string().trim().max(100).optional().or(z.literal("")),
  })
  .strict();

export type AdminProfileUpdateInput = z.infer<typeof adminProfileUpdateSchema>;

export const setEmploymentStatusSchema = z
  .object({
    profile_id: z.string().uuid("Invalid employee"),
    employment_status: employmentStatusSchema,
  })
  .strict();
