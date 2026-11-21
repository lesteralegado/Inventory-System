import { expect, test } from "@playwright/test";

test("a manager can confirm importing valid rows after seeing and excluding errors", async ({
  page,
}) => {
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({
      json: {
        full_name: "Clinic manager",
        role: "MANAGER",
        permissions: ["view", "catalog", "import"],
        privacy_acknowledged_at: "2026-01-01",
      },
    }),
  );
  await page.route("**/api/v1/settings", (route) =>
    route.fulfill({ json: { clinic_name: "Clinic" } }),
  );
  await page.route("**/api/v1/dashboard", (route) =>
    route.fulfill({
      json: {
        counts: { OUT: 0, LOW: 0, NEAR_EXPIRY: 0, EXPIRED_WITH_STOCK: 0 },
        alerts: [],
        transactions: [],
      },
    }),
  );
  await page.route("**/api/v1/import/items/preview", (route) =>
    route.fulfill({
      json: {
        import_id: "preview",
        valid_rows: [{ row: 2, sku: "G-1", name: "Gloves" }],
        errors: [{ row: 3, field: "unit", message: "Choose a supported unit" }],
      },
    }),
  );
  await page.route("**/api/v1/import/items/preview/commit", (route) => {
    expect(route.request().postDataJSON()).toEqual({ exclude_invalid: true });
    return route.fulfill({ json: { imported: 1 } });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Import items", exact: true }).click();
  await page.getByLabel("CSV file").setInputFiles({
    name: "items.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("sku,name\nG-1,Gloves"),
  });
  await page.getByRole("button", { name: "Preview CSV" }).click();
  await expect(page.getByText("Choose a supported unit")).toBeVisible();
  const commit = page.getByRole("button", { name: "Import 1 item" });
  await expect(commit).toBeDisabled();
  await page.getByLabel("Exclude invalid rows").check();
  await commit.click();
  await expect(page.getByRole("status")).toHaveText("Imported 1 item.");
});
