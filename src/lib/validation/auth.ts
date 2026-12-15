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

export const ownProfileUpdateSchema = z
  .object({
    first_name: z.string().trim().min(1, "First name is required").max(100),
    last_name: z.string().trim().min(1, "Last name is required").max(100),
    phone: z.string().trim().max(30).optional().or(z.literal("")),
  })
  .strict();

export type OwnProfileUpdateInput = z.infer<typeof ownProfileUpdateSchema>;
