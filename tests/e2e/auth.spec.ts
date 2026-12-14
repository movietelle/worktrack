import { expect, test } from "@playwright/test";

/**
 * E2E coverage for the M1 authentication surface.
 * Runs against `next dev` (webServer in playwright.config.ts).
 * Full sign-in flows additionally require a running Supabase instance with a
 * seeded user (see README) — those cases are marked fixme until a local stack
 * is available in CI.
 */

test("login page renders the sign-in form", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByLabel(/Email/)).toBeVisible();
  await expect(page.getByLabel(/Password/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
});

test("unauthenticated requests to protected routes redirect to /login", async ({
  page,
}) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login/);
});

test("root redirects into the protected app (and thus to /login when signed out)", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login|\/dashboard/);
});

test.fixme("valid credentials sign in and land on the dashboard", async () => {
  // Requires: supabase start + seeded user (E2E_EMAIL/E2E_PASSWORD).
});

test.fixme("invalid credentials show a generic error", async () => {
  // Requires a running Supabase instance; covered at unit level for the
  // generic-message behavior and by pgTAP for database authorization.
});
