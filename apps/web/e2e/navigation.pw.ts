import { expect, test } from "@playwright/test";

test("a viewer signs in and reaches the dashboard without stock actions", async ({
  page,
}) => {
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({ status: 401 }),
  );
  await page.route("**/api/v1/auth/login", (route) =>
    route.fulfill({
      json: {
        full_name: "Clinic viewer",
        email: "viewer@example.test",
        privacy_acknowledged_at: "2026-01-01T00:00:00Z",
        permissions: ["view", "export"],
      },
    }),
  );
  await page.goto("/");
  await page.getByLabel("Email").fill("viewer@example.test");
  await page.getByLabel("Password").fill("fixture-password-only");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  for (const action of ["Receive", "Issue", "Adjust"]) {
    await expect(page.getByText(action, { exact: true })).toHaveCount(0);
  }
});

test("a temporary password must change before the first-login privacy notice", async ({
  page,
}) => {
  const user = {
    full_name: "Clinic viewer",
    email: "viewer@example.test",
    permissions: ["view", "export"],
    privacy_acknowledged_at: null,
  };
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({ status: 401 }),
  );
  await page.route("**/api/v1/auth/login", (route) =>
    route.fulfill({
      json: {
        ...user,
        must_change_password:
          route.request().postDataJSON().password === "temporary-password",
      },
    }),
  );
  await page.route("**/api/v1/auth/change-password", (route) => {
    expect(route.request().postDataJSON()).toEqual({
      current_password: "temporary-password",
      new_password: "replacement-password",
    });
    return route.fulfill({ status: 204 });
  });
  await page.route("**/api/v1/auth/privacy-notice", (route) =>
    route.fulfill({
      json: { dpo_name: "Clinic DPO", dpo_email: "dpo@example.test" },
    }),
  );
  await page.route("**/api/v1/auth/privacy-notice/acknowledge", (route) =>
    route.fulfill({
      json: { ...user, privacy_acknowledged_at: "2026-01-01T00:00:00Z" },
    }),
  );
  await page.goto("/");
  async function signIn(password: string) {
    await page.getByLabel("Email", { exact: true }).fill(user.email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
  }
  await signIn("temporary-password");
  await expect(page.getByRole("heading", { name: "Dashboard" })).toHaveCount(0);
  await page.getByLabel("Current password").fill("temporary-password");
  await page.getByLabel("New password").fill("replacement-password");
  await page.getByRole("button", { name: "Change password" }).click();
  await signIn("replacement-password");
  await expect(
    page.getByRole("heading", { name: "Privacy notice" }),
  ).toBeVisible();
  await expect(page.getByText(/Clinic DPO/)).toBeVisible();
  await expect(
    page.getByRole("link", { name: "dpo@example.test" }),
  ).toHaveAttribute("href", "mailto:dpo@example.test");
  await page
    .getByRole("button", { name: "Acknowledge privacy notice" })
    .click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
});
