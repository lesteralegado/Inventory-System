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
  await page
    .getByLabel("CSV file")
    .filter({ visible: true })
    .setInputFiles({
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

test("a manager reviews opening stock and can open the recorded receipt", async ({
  page,
}) => {
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({
      json: {
        full_name: "Clinic manager",
        role: "MANAGER",
        permissions: ["view", "catalog", "import", "move"],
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
  await page.route("**/api/v1/import/opening-stock/preview", (route) =>
    route.fulfill({
      json: {
        import_id: "preview",
        valid_rows: [
          {
            row: 2,
            sku: "G-1",
            name: "Gloves",
            batch_number: "OLD",
            expiry_date: "2020-01-01",
            quantity: 5,
            unit_cost_centavos: 200,
          },
        ],
        errors: [],
      },
    }),
  );
  await page.route("**/api/v1/import/opening-stock/preview/commit", (route) => {
    expect(route.request().postDataJSON()).toEqual({ exclude_invalid: false });
    return route.fulfill({
      json: { imported: 1, receipt_ids: ["receipt-one"] },
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Import items", exact: true }).click();
  await page
    .getByRole("button", { name: "Opening stock", exact: true })
    .click({ timeout: 1500 });
  await page
    .getByLabel("CSV file")
    .filter({ visible: true })
    .setInputFiles({
      name: "opening.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        "sku,batch_number,expiry_date,quantity,unit_cost_centavos\nG-1,OLD,2020-01-01,5,200",
      ),
    });
  await page.getByRole("button", { name: "Preview CSV" }).click();
  await expect(
    page.getByRole("cell", { name: "OLD", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("cell", { name: "Jan 1, 2020", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Import 1 opening balance" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Imported 1 opening balance.",
  );
  await expect(
    page.getByRole("link", { name: "View receipt" }),
  ).toHaveAttribute("href", "/?receipt=receipt-one");
});
