import { z } from "zod";

export const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email("Enter a valid email address")),
  password: z.string().min(1, "Password is required").max(200),
});

export type LoginInput = z.infer<typeof loginSchema>;

/**
 * Fields an employee may edit on their own profile. Deliberately excludes
 * role, department, employee_number, email, and employment_status —
 * `.strict()` rejects any attempt to smuggle them in, and RLS + the database
 * trigger enforce the same rule if this validation is ever bypassed.
 */
export const ownProfileUpdateSchema = z
  .object({
    first_name: z.string().trim().min(1, "First name is required").max(100),
    last_name: z.string().trim().min(1, "Last name is required").max(100),
    display_name: z.string().trim().max(100).optional().or(z.literal("")),
    phone: z.string().trim().max(30).optional().or(z.literal("")),
    job_title: z.string().trim().max(100).optional().or(z.literal("")),
  })
  .strict();

export type OwnProfileUpdateInput = z.infer<typeof ownProfileUpdateSchema>;
