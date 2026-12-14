import { z } from "zod";

export const departmentCreateSchema = z
  .object({
    name: z.string().trim().min(1, "Department name is required").max(100),
    code: z
      .string()
      .trim()
      .min(1, "Code is required")
      .max(20)
      .regex(/^[A-Za-z0-9_-]+$/, "Code may only contain letters, numbers, dashes, and underscores")
      .transform((v) => v.toUpperCase()),
    description: z.string().trim().max(500).optional().or(z.literal("")),
  })
  .strict();

export type DepartmentCreateInput = z.infer<typeof departmentCreateSchema>;

export const assignManagerSchema = z
  .object({
    department_id: z.string().uuid("Invalid department"),
    profile_id: z.string().uuid("Invalid employee"),
  })
  .strict();

export const removeManagerSchema = z
  .object({
    department_manager_id: z.string().uuid("Invalid assignment"),
  })
  .strict();
