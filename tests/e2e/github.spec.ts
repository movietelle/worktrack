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
  // No valid signature: the endpoint itself answers (401/503), proving
  // the request reached the webhook handler rather than the login page.
  expect([400, 401, 500, 503]).toContain(response.status());
});

test.fixme("admin sees GitHub integration overview and can open install flow", async () => {});

test.fixme("manager sees read-only monitoring without configuration controls", async () => {});
