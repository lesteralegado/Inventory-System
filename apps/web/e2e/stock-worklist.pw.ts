import { expect, test } from "@playwright/test";

for (const canExport of [false, true]) {
  test(`on a phone stock filters and expiry focus work for a ${canExport ? "manager" : "viewer"}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    const alert = {
      type: "EXPIRED_WITH_STOCK",
      item_id: "item",
      name: "Test strips",
      sku: "T-01",
      batch_id: "expired",
      batch_number: "LOT-2",
      expiry_date: "2024-03-01",
      on_hand: 2,
    };
    const empty = { data: [], meta: { page: 1, page_size: 25, total: 0 } };
    await page.route("**/api/v1/**", (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith("/auth/me"))
        return route.fulfill({
          json: {
            id: "viewer",
            full_name: "Inventory viewer",
            role: canExport ? "MANAGER" : "VIEWER",
            permissions: canExport ? ["view", "export"] : ["view"],
            privacy_acknowledged_at: "2024-01-01",
          },
        });
      if (path.endsWith("/settings"))
        return route.fulfill({ json: { clinic_name: "Clinic" } });
      if (path.endsWith("/dashboard"))
        return route.fulfill({
          json: {
            alerts: [alert],
            transactions: [],
            near_expiry_days: 90,
            counts: { OUT: 0, LOW: 0, NEAR_EXPIRY: 0, EXPIRED_WITH_STOCK: 1 },
          },
        });
      if (path.endsWith("/items/item"))
        return route.fulfill({
          json: {
            id: "item",
            name: alert.name,
            sku: alert.sku,
            unit: "strips",
            on_hand: 5,
            is_active: true,
            status: "OK",
            batches: ["LOT-1", "LOT-2"].map((batch_number, index) => ({
              id: index ? "expired" : "other",
              batch_number,
              on_hand: index ? 2 : 3,
              expiry_date: index ? alert.expiry_date : null,
              weighted_average_cost_centavos: 100,
              receipt_history: [],
            })),
            transactions: [],
          },
        });
      return route.fulfill({ json: empty });
    });
    await page.goto("/");
    await page
      .getByRole("button", { name: /Test strips, batch LOT-2/ })
      .click();
    await expect(
      page.getByRole("listitem").filter({ hasText: "LOT-2" }),
    ).toBeFocused();
    await page.getByRole("button", { name: "Close item" }).click();
    await page.getByRole("button", { name: "Stock", exact: true }).click();
    await expect(page.getByLabel("Stock status")).toBeHidden();
    await page.getByRole("button", { name: "Filters", exact: true }).click();
    await page.getByLabel("Stock status").selectOption("LOW");
    await page.getByRole("button", { name: "Apply filters" }).click();
    await expect(
      page.getByRole("button", { name: "Filters (1)", exact: true }),
    ).toBeVisible();
    await expect(page.getByText(/No items match these filters/)).toBeVisible();
    const exportLink = page.getByRole("link", { name: "Export stock CSV" });
    if (canExport) {
      await expect(exportLink).toHaveAttribute(
        "href",
        "/api/v1/export/stock.csv?status=LOW",
      );
    } else {
      await expect(exportLink).toHaveCount(0);
    }
    await page.getByRole("button", { name: "Clear filters" }).click();
    await expect(page.getByLabel("Stock status")).toHaveValue("");
    await expect(page.getByText("No active stock items yet.")).toBeVisible();
  });
}
