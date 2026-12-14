import { z } from "zod";

export const appRoleSchema = z.enum([
  "super_admin",
  "admin",
  "manager",
  "employee",
]);
export const employmentStatusSchema = z.enum([
  "active",
  "inactive",
  "suspended",
]);

/** Admin-only employee administration payload (role/status). */
export const adminProfileUpdateSchema = z
  .object({
    profile_id: z.string().uuid("Invalid employee"),
    role: appRoleSchema,
    employment_status: employmentStatusSchema,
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
