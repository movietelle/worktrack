import { expect, test } from "@playwright/test";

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

  await page.goto("/analytics");
  await expect(page).toHaveURL(/\/login/);
});

test("root redirects into the protected app (and thus to /login when signed out)", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login|\/dashboard/);
});

test.fixme("valid credentials sign in and land on the dashboard", async () => {});

test.fixme("invalid credentials show a generic error", async () => {});
