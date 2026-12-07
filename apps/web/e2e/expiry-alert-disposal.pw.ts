import { expect, test } from "@playwright/test";

test("disposal started from a batch expiry alert uses that lot", async ({
  page,
}) => {
  const batches = ["LOT-A", "LOT-B"].map((batch_number, index) => ({
    id: batch_number,
    batch_number,
    on_hand: 4,
    expiry_date: index ? "2025-02-01" : "2025-01-01",
    weighted_average_cost_centavos: 200,
    receipt_history: [],
  }));
  const item = {
    id: "strips",
    sku: "STRIPS",
    name: "Test strips",
    unit: "piece",
    is_active: true,
    on_hand: 8,
    batches,
    transactions: [],
  };
  const alert = {
    type: "EXPIRED_WITH_STOCK",
    item_id: item.id,
    name: item.name,
    sku: item.sku,
    batch_id: "LOT-B",
    batch_number: "LOT-B",
    expiry_date: "2025-02-01",
    on_hand: 4,
  };
  let attempts = 0;
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    switch (path) {
      case "/api/v1/auth/me":
        return route.fulfill({
          json: {
            id: "manager",
            role: "MANAGER",
            full_name: "Clinic manager",
            privacy_acknowledged_at: "2025-01-01",
            permissions: ["view", "adjust"],
          },
        });
      case "/api/v1/settings":
        return route.fulfill({ json: { clinic_name: "Test clinic" } });
      case "/api/v1/dashboard":
        return route.fulfill({
          json: {
            counts: { LOW: 0, OUT: 0, NEAR_EXPIRY: 0, EXPIRED_WITH_STOCK: 2 },
            alerts: [alert],
            near_expiry_days: 90,
            transactions: [],
          },
        });
      case "/api/v1/items/strips":
        return route.fulfill({ json: item });
      case "/api/v1/disposals":
        if (++attempts === 1) return route.fulfill({ status: 503 });
        return route.fulfill({ json: { id: "disposal" } });
      default:
        return route.fulfill({
          json: { data: [], meta: { page: 1, page_size: 25, total: 0 } },
        });
    }
  });
  await page.goto("/");
  await page.getByRole("button", { name: /Test strips, batch LOT-B/ }).click();
  await expect(
    page.getByRole("listitem").filter({ hasText: "LOT-B" }),
  ).toBeFocused();
  await page.getByRole("button", { name: "Adjust or dispose" }).click();
  await page
    .getByRole("combobox", { name: /^Movement/ })
    .selectOption("DISPOSE");
  await page.getByLabel("Quantity").fill("1");
  await page.getByRole("combobox", { name: /^Reason/ }).selectOption("expired");
  await page.getByRole("button", { name: "Review movement" }).click();
  const submission = page.waitForRequest(
    (request) =>
      request.method() === "POST" && request.url().endsWith("/disposals"),
  );
  await page.getByRole("button", { name: "Confirm movement" }).click();
  const payload = (await submission).postDataJSON();
  expect(payload).toMatchObject({
    batch_id: alert.batch_id,
    quantity: 1,
    reason: "expired",
  });
  expect(payload.confirmation_id).toMatch(/^[a-f0-9-]{36}$/i);
  const retry = page.waitForRequest("**/api/v1/disposals");
  await page.getByRole("button", { name: "Retry confirmation" }).click();
  expect((await retry).postDataJSON()).toEqual(payload);
});
