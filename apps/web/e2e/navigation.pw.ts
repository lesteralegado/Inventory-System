import { expect, test } from "@playwright/test";

test("a viewer signs in and reaches the dashboard without stock actions", async ({
  page,
}) => {
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({ status: 401 }),
  );
  await page.route("**/api/v1/auth/login", (route) =>
    route.fulfill({
      json: { full_name: "Clinic viewer", permissions: ["view", "export"] },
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
