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
