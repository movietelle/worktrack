import { expect, test } from "@playwright/test";

test("unauthenticated requests to GitHub pages redirect to /login", async ({
  page,
}) => {
  await page.goto("/admin/github");
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/github/activity");
  await expect(page).toHaveURL(/\/login/);
});

test("webhook endpoint does not redirect to /login when signed out", async ({
  request,
}) => {
  const response = await request.post("/api/github/webhook", {
    data: "{}",
    headers: { "content-type": "application/json" },
  });
  expect([400, 401, 503]).toContain(response.status());
});
