import { expect, test } from "@playwright/test";

test("a manager filters transactions and opens the linked reversal", async ({
  page,
}) => {
  const id = "11111111-1111-4111-8111-111111111111";
  const reversalId = "22222222-2222-4222-8222-222222222222";
  const original = {
    id,
    txn_type: "RECEIVE",
    item_name: "Gauze",
    sku: "GZ",
    batch_number: "G1",
    qty_change: 10,
    occurred_at: "2026-11-21T00:00:00Z",
    performed_by_name: "Clinic manager",
    unit_cost_centavos: 9007199254740991,
    unit_cost_centavos_exact: "9007199254740991",
  };
  const reversal = {
    ...original,
    id: reversalId,
    txn_type: "REVERSAL",
    qty_change: -10,
    related_txn_id: id,
    reason: "Duplicate receiving",
  };
  let reversed = false;
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.slice("/api/v1".length);
    if (path === "/auth/me")
      return route.fulfill({
        json: {
          id,
          email: "manager@example.test",
          full_name: "Clinic manager",
          role: "MANAGER",
          privacy_acknowledged_at: original.occurred_at,
          permissions: ["view", "adjust", "export"],
        },
      });
    if (path === "/transactions/options")
      return route.fulfill({ json: { items: [], batches: [], users: [] } });
    if (path === "/transactions")
      return route.fulfill({ json: { data: [original], meta: { total: 1 } } });
    if (path === "/transactions/" + id)
      return route.fulfill({
        json: { ...original, reversal_id: reversed ? reversalId : null },
      });
    if (path === "/transactions/" + reversalId)
      return route.fulfill({ json: reversal });
    if (path === "/transactions/" + id + "/reverse") {
      expect(route.request().postDataJSON()).toEqual({
        reason: "Duplicate receiving",
      });
      reversed = true;
      return route.fulfill({ status: 201, json: reversal });
    }
    return route.fulfill({ status: 404, json: {} });
  });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/");
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("button", { name: "Transactions", exact: true }).click();
  await page.getByLabel("Type", { exact: true }).selectOption("RECEIVE");
  const filtered = page.waitForRequest((request) =>
    request.url().includes("type=RECEIVE"),
  );
  await page.getByRole("button", { name: "Apply filters" }).click();
  await filtered;
  await page.getByRole("button", { name: "Gauze" }).click();
  await expect(page.getByText("\u20b190,071,992,547,409.91")).toBeVisible();
  await page.getByText("Reverse transaction", { exact: true }).click();
  await page.getByLabel("Reversal reason").fill("Duplicate receiving");
  await page.getByRole("button", { name: "Confirm reversal" }).click();
  await expect(page.getByText("Reversal recorded.")).toBeVisible();
  await page.getByRole("button", { name: "Open reversal" }).click();
  await expect(
    page.getByRole("region", { name: "Transaction details" }),
  ).toContainText("Duplicate receiving");
  await page.getByRole("button", { name: "Close details" }).click();
  await expect(page.getByRole("button", { name: "Gauze" })).toBeFocused();
});
