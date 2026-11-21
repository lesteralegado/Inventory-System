import { expect, test } from "@playwright/test";

test("staff confirm the exact FEFO split before issuing stock", async ({
  page,
}) => {
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({
      json: {
        full_name: "Clinic staff",
        role: "STAFF",
        permissions: ["view", "move"],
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
  const item = {
    id: "gloves",
    sku: "G-1",
    name: "Gloves",
    unit: "box",
    is_controlled: true,
  };
  await page.route("**/api/v1/items/lookup?code=G-1", (route) =>
    route.fulfill({ json: item }),
  );
  await page.route("**/api/v1/items/gloves/batches", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route(
    "**/api/v1/items/gloves/issue-suggestion?quantity=5",
    (route) =>
      route.fulfill({
        json: [
          {
            batch_id: "first",
            batch_number: "MAR",
            expiry_date: "2099-03-01",
            available: 3,
            take: 3,
          },
          {
            batch_id: "second",
            batch_number: "JUL",
            expiry_date: "2099-07-01",
            available: 8,
            take: 2,
          },
        ],
      }),
  );
  let writes = 0;
  await page.route("**/api/v1/issues", (route) => {
    writes++;
    expect(route.request().postDataJSON()).toMatchObject({
      destination: "Treatment room",
      expected_allocation: [
        { batch_id: "first", take: 3 },
        { batch_id: "second", take: 2 },
      ],
      lines: [
        { item_id: "gloves", quantity: 5, authorized_receiver: "Clinic Nurse" },
      ],
    });
    return route.fulfill({
      status: 201,
      json: [{ id: "txn-1" }, { id: "txn-2" }],
    });
  });
  await page.goto("/");
  await page
    .getByRole("button", { name: "Issue", exact: true })
    .click({ timeout: 1500 });
  await page.getByLabel("Search by item, SKU or barcode").fill("G-1");
  await page.getByRole("button", { name: "Find item" }).click();
  await page.getByLabel("Destination or purpose").fill("Treatment room");
  await page.getByLabel("Quantity").fill("5");
  await page.getByLabel("Authorized receiver name").fill("Clinic Nurse");
  await expect(
    page.getByText("Earliest expiry first: MAR (3), JUL (2)"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Review issue" }).click();
  await expect(
    page.getByRole("cell", { name: "MAR", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("cell", { name: "JUL", exact: true }),
  ).toBeVisible();
  expect(writes).toBe(0);
  await page.getByRole("button", { name: "Confirm issue" }).click();
  await expect(page.getByRole("status")).toContainText("Issued 5 box");
  expect(writes).toBe(1);
});
