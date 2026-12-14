import { z } from "zod";

/** GitHub usernames: 1-39 chars, alphanumerics and single hyphens. */
export const GITHUB_USERNAME_RE =
  /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?$/;

export const linkGitHubIdentitySchema = z.object({
  employee_id: z.string().uuid("Select an employee."),
  github_user_id: z.coerce
    .number({ error: "Enter the GitHub user ID." })
    .int()
    .positive("Enter a valid GitHub user ID."),
  github_username: z
    .string()
    .trim()
    .regex(GITHUB_USERNAME_RE, "Enter a valid GitHub username."),
});

export const unlinkGitHubIdentitySchema = z.object({
  employee_id: z.string().uuid(),
});

export const repositorySyncToggleSchema = z.object({
  repository_id: z.string().uuid(),
  sync_enabled: z.enum(["true", "false"]).transform((v) => v === "true"),
});

export const retryDeliverySchema = z.object({
  delivery_uuid: z.string().uuid(),
});
