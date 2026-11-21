import { expect, test } from "@playwright/test";

test("a manager filters valuation and exports the displayed report", async ({
  page,
}) => {
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/auth/me"))
      return route.fulfill({
        json: {
          id: "manager",
          full_name: "Clinic manager",
          role: "MANAGER",
          privacy_acknowledged_at: "2025-01-01",
          permissions: ["view", "export"],
        },
      });
    if (url.pathname.endsWith("/reports/categories"))
      return route.fulfill({
        json: { data: [{ id: "medicine", name: "Medicines" }] },
      });
    if (url.pathname.endsWith("/reports/valuation"))
      return route.fulfill({
        json: {
          data: [
            {
              item_id: "stock",
              sku: "C-01",
              item_name: "Cotton",
              category_name: "Medicines",
              on_hand: "20",
              value_centavos: "4000",
            },
          ],
          categories: [
            {
              category_id: "medicine",
              category_name: "Medicines",
              on_hand: "20",
              value_centavos: "4000",
            },
          ],
          total_value_centavos: "4000",
        },
      });
    if (url.pathname.endsWith("/export/reports/valuation.csv"))
      return route.fulfill({
        headers: {
          "content-disposition": "attachment; filename=valuation.csv",
        },
        contentType: "text/csv",
        body: "sku,value\r\nC-01,4000\r\n",
      });
    return route.fulfill({ status: 404, json: {} });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Reports", exact: true }).click();
  await page.getByLabel("As of").fill("2025-01-03");
  await page.getByLabel("Category", { exact: true }).selectOption("medicine");
  await page.getByRole("button", { name: "Run report" }).click();
  await expect(page.getByRole("cell", { name: "Cotton" })).toBeVisible();
  const link = page.getByRole("link", { name: "Export CSV" });
  await expect(link).toHaveAttribute(
    "href",
    /as_of=2025-01-03&category_id=medicine/,
  );
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    link.click(),
  ]);
  expect(download.suggestedFilename()).toBe("valuation.csv");
});
