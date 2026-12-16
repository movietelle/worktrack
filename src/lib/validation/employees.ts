import { z } from "zod";

const appRoleSchema = z.enum(["super_admin", "admin", "manager", "employee"]);
const employmentStatusSchema = z.enum(["active", "inactive", "suspended"]);

export const adminProfileUpdateSchema = z
  .object({
    profile_id: z.string().uuid("Invalid employee"),
    role: appRoleSchema,
    employment_status: employmentStatusSchema,
  })
  .strict();

export const setEmploymentStatusSchema = z
  .object({
    profile_id: z.string().uuid("Invalid employee"),
    employment_status: employmentStatusSchema,
  })
  .strict();
