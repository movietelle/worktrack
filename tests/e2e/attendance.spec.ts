import { expect, test } from "@playwright/test";

/**
 * M2 attendance E2E coverage.
 * Unauthenticated redirect cases run anywhere. Signed-in interactive flows
 * require a running Supabase instance with seeded employees/managers
 * (see README) and are marked fixme until that infrastructure is wired in CI.
 */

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

test.fixme("employee can clock in, start/end a break, and clock out", async () => {
  // Requires: supabase start (or linked project) + seeded active employee.
});

test.fixme("employee can submit a correction request from history", async () => {
  // Requires a signed-in employee with an existing attendance record.
});

test.fixme("manager can review a pending correction in their department", async () => {
  // Requires manager + employee accounts and a pending adjustment fixture.
});

test.fixme("DTR month navigation renders only recorded days honestly", async () => {
  // Requires a signed-in employee with attendance in the selected month.
});
