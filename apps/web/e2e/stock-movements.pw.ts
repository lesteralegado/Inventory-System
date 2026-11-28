import { expect, test } from "@playwright/test";

test("a manager previews a disposal and sees it in Approvals", async ({
  page,
}) => {
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({
      json: {
        id: "me",
        full_name: "Clinic manager",
        role: "MANAGER",
        permissions: ["view", "adjust"],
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
        counts: { OUT: 1, LOW: 0, NEAR_EXPIRY: 0, EXPIRED_WITH_STOCK: 0 },
        near_expiry_days: 90,
        alerts: [
          {
            type: "OUT",
            item_id: "item",
            name: "Gloves",
            sku: "G-1",
            on_hand: 100,
          },
        ],
        transactions: [],
      },
    }),
  );
  await page.route("**/api/v1/items/item", (route) =>
    route.fulfill({
      json: {
        id: "item",
        name: "Gloves",
        sku: "G-1",
        is_active: true,
        on_hand: 100,
        batches: [
          {
            id: "batch",
            batch_number: "MARCH",
            expiry_date: "2099-03-01",
            on_hand: 100,
            weighted_average_cost_centavos: 300,
            receipt_history: [],
          },
        ],
        transactions: [],
      },
    }),
  );
  let requests = 0;
  await page.route("**/api/v1/disposals", (route) => {
    requests++;
    expect(route.request().postDataJSON()).toMatchObject({
      batch_id: "batch",
      quantity: 25,
      reason: "damaged",
    });
    return route.fulfill({
      status: 202,
      json: { id: "own", status: "PENDING" },
    });
  });
  const approval = {
    status: "PENDING",
    requested_txn_type: "DISPOSE",
    qty_change: -25,
    reason: "damaged",
    item_name: "Gloves",
    sku: "G-1",
    batch_number: "MARCH",
    on_hand: 100,
    unit: "boxes",
  };
  await page.route("**/api/v1/approvals?status=PENDING", (route) =>
    route.fulfill({
      json: [
        {
          ...approval,
          id: "own",
          requested_by: "me",
          requester_name: "Clinic manager",
        },
        {
          ...approval,
          id: "other",
          requested_by: "other",
          requester_name: "Second manager",
        },
      ],
    }),
  );
  let decisions = 0;
  await page.route("**/api/v1/approvals/other/approve", (route) => {
    decisions++;
    expect(route.request().postDataJSON()).toEqual({ expected_on_hand: 100 });
    return route.fulfill({
      json: {
        id: "other",
        status: "APPROVED",
        transaction: { id: "movement" },
      },
    });
  });
  await page.route("**/api/v1/transactions/movement", (route) =>
    route.fulfill({
      json: {
        id: "movement",
        txn_type: "DISPOSE",
        item_name: "Gloves",
        sku: "G-1",
        batch_number: "MARCH",
        qty_change: -25,
        occurred_at: "2026-11-28T00:00:00Z",
        performed_by_name: "Clinic manager",
        unit_cost_centavos: 300,
        approval_id: "other",
        reason: "damaged",
      },
    }),
  );
  await page.route("**/api/v1/transactions/options", (route) =>
    route.fulfill({ json: { items: [], batches: [], users: [] } }),
  );
  await page.route("**/api/v1/transactions?*", (route) =>
    route.fulfill({ json: { data: [], meta: { total: 0 } } }),
  );
  await page.goto("/");
  await page.getByRole("button", { name: "Gloves", exact: true }).click();
  await page
    .getByRole("button", { name: "Adjust or dispose", exact: true })
    .click();
  await page
    .getByRole("combobox", { name: "Movement" })
    .selectOption("DISPOSE");
  await page.getByLabel("Quantity").fill("25");
  await page.getByLabel("Reason").selectOption("damaged");
  await expect(page.getByText("Resulting on hand: 75")).toBeVisible();
  await page.getByRole("button", { name: "Review movement" }).click();
  expect(requests).toBe(0);
  await page.getByRole("button", { name: "Confirm movement" }).click();
  await expect(
    page.getByText(
      "This needs approval from a manager or admin. Request sent.",
    ),
  ).toBeVisible();
  await page.getByRole("button", { name: "Approvals", exact: true }).click();
  const review = page.getByRole("button", { name: "Review approval" });
  await expect(review).toHaveCount(1);
  await review.click();
  const impact = page.getByRole("region", { name: "Stock impact" });
  await expect(
    impact.getByRole("heading", { name: "Review batch MARCH" }),
  ).toBeFocused();
  await expect(impact).toContainText("100 boxes");
  await expect(impact).toContainText("-25 boxes");
  await expect(impact).toContainText("75 boxes");
  await impact.getByRole("button", { name: "Cancel review" }).click();
  await expect(review).toBeFocused();
  expect(decisions).toBe(0);
  await review.click();
  await impact.getByRole("button", { name: "Confirm approval" }).click();
  await expect(page.getByRole("status")).toContainText(
    "Request approved. Batch MARCH now has 75 boxes on hand.",
  );
  await page.getByRole("button", { name: "View transaction" }).click();
  const detail = page.getByRole("region", { name: "Transaction details" });
  await expect(detail).toBeFocused();
  await expect(detail).toContainText("MARCH");
  await expect(detail).toContainText("-25");
  expect(decisions).toBe(1);
});
