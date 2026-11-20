import { expect, test } from "@playwright/test";

test("a manager creates an item and finds it through the catalog", async ({
  page,
}) => {
  const category = { id: "medicines", name: "Medicines" };
  const item = {
    id: "item-1",
    sku: "MED-01",
    name: "Pain relief",
    generic_name: "Paracetamol",
    category_id: category.id,
    category_name: category.name,
    unit: "tablet",
    reorder_level: 0,
    has_expiry: true,
    is_controlled: false,
    is_active: true,
    on_hand: 0,
    status: "OUT",
    batches: [],
    transactions: [],
  };
  let created = false;
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({
      json: {
        full_name: "Clinic manager",
        email: "manager@example.test",
        permissions: ["view", "catalog"],
        privacy_acknowledged_at: "2026-01-01T00:00:00Z",
      },
    }),
  );
  await page.route(
    /\/api\/v1\/(categories|storage-locations|suppliers)(\?|$)/,
    (route) =>
      route.fulfill({
        json: {
          data: route.request().url().includes("categories") ? [category] : [],
          meta: { page: 1, page_size: 100, total: 0 },
        },
      }),
  );
  await page.route(/\/api\/v1\/items(\?|$)/, (route) => {
    if (route.request().method() === "POST") {
      expect(route.request().postDataJSON()).toMatchObject({
        sku: "MED-01",
        name: "Pain relief",
        generic_name: "Paracetamol",
        category_id: category.id,
        unit: "tablet",
      });
      created = true;
      return route.fulfill({ status: 201, json: item });
    }
    const q = new URL(route.request().url()).searchParams.get("q");
    const data = created && (!q || q === "para") ? [item] : [];
    return route.fulfill({
      json: { data, meta: { page: 1, page_size: 25, total: data.length } },
    });
  });
  await page.route("**/api/v1/items/item-1", (route) =>
    route.fulfill({ json: item }),
  );
  await page.route("**/api/v1/items/identity?*", (route) =>
    route.fulfill({
      json: {
        unavailable:
          new URL(route.request().url()).searchParams.get("value") ===
          "PAIN-RELIEF",
      },
    }),
  );
  await page.goto("/");
  await page.getByRole("button", { name: "Catalog", exact: true }).click();
  await page.getByText("New item", { exact: true }).click();
  await page.getByLabel("Item name").fill("Pain relief");
  await expect(page.getByLabel("SKU", { exact: true })).toHaveValue(
    "PAIN-RELIEF",
  );
  await expect(page.getByText("SKU is already in use.")).toBeVisible();
  await page.getByLabel("SKU", { exact: true }).fill("MED-01");
  await page.getByLabel("Generic name").fill("Paracetamol");
  await page.getByLabel("Category", { exact: true }).selectOption(category.id);
  await page.getByLabel("Unit", { exact: true }).selectOption("tablet");
  await page.getByRole("button", { name: "Create item" }).click();
  await page.getByLabel("Search items").fill("para");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.getByRole("button", { name: "Pain relief" }).click();
  await expect(
    page.getByRole("heading", { name: "Pain relief" }),
  ).toBeVisible();
  await expect(page.getByText("No batches recorded.")).toBeVisible();
});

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
