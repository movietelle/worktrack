import { expect, test } from "@playwright/test";

for (const path of [
  "/attendance",
  "/attendance/history",
  "/attendance/dtr",
  "/attendance/adjustments",
]) {
  test(`unauthenticated ${path} redirects to /login`, async ({ page }) => {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login/);
  });
}

test.fixme("employee can clock in, start/end a break, and clock out", async () => {});

test.fixme("employee can submit a correction request from history", async () => {});

test.fixme("manager can review a pending correction organization-wide", async () => {});

test.fixme("DTR month navigation renders only recorded days honestly", async () => {});
