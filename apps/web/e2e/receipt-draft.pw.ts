import { expect, test, type Page } from "@playwright/test";

async function mockReceiving(page: Page) {
  const item = {
    id: "item-1",
    name: "Gauze",
    sku: "GZ",
    has_expiry: true,
    is_active: true,
  };
  const empty = { data: [], meta: { total: 0, page: 1, page_size: 25 } };
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({
      json: {
        id: "staff",
        role: "STAFF",
        full_name: "Clerk",
        privacy_acknowledged_at: "2026-01-01",
        permissions: ["view", "move"],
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
  await page.route(
    /\/api\/v1\/(?:categories|storage-locations|stock|suppliers)\?/,
    (route) => route.fulfill({ json: empty }),
  );
  await page.route("**/api/v1/items/lookup?code=GZ", (route) =>
    route.fulfill({ json: item }),
  );
  await page.route("**/api/v1/items/item-1", (route) =>
    route.fulfill({ json: item }),
  );
  let expiry = "2098-01-01";
  await page.route("**/api/v1/items/item-1/batches?*", (route) =>
    route.fulfill({ json: [{ batch_number: "GA", expiry_date: expiry }] }),
  );
  return (value: string) => {
    expiry = value;
  };
}

async function reviewReceipt(page: Page) {
  await page.goto("/");
  const receive = page.getByRole("button", { name: "Receive", exact: true });
  await receive.click();
  await page.getByLabel("Delivery reference").fill("DR-42");
  await page.getByLabel("Search for item").fill("GZ");
  const batches = page.waitForResponse("**/api/v1/items/item-1/batches?*");
  await page.getByLabel("Search for item").press("Enter");
  await batches;
  await page.getByLabel("Batch number").fill("GA");
  await page.getByLabel("Quantity").fill("4");
  await page.getByLabel("Unit cost (PHP)").fill("12.50");
  await page.getByRole("button", { name: "Review receipt" }).click();
  await expect(
    page.getByRole("region", { name: "Review receipt" }),
  ).toBeVisible();
}

test("a receiving draft survives a connection loss and rechecks batch expiry before review", async ({
  page,
  context,
}) => {
  const changeExpiry = await mockReceiving(page);
  const receive = page.getByRole("button", { name: "Receive", exact: true });
  let writes = 0;
  page.on("request", (request) => {
    if (request.method() === "POST") writes++;
  });
  await reviewReceipt(page);
  await context.setOffline(true);
  await expect(
    page.getByText("You are offline. Connect to save changes."),
  ).toBeVisible();
  const expiry = "2099-02-02";
  changeExpiry(expiry);
  await context.setOffline(false);
  await receive.click();
  await page.getByRole("button", { name: "Resume draft" }).click();
  await expect(page.getByLabel("Delivery reference")).toHaveValue("DR-42");
  await expect(page.getByLabel("Expiry date")).toHaveValue(expiry);
  await expect(page.getByLabel("Quantity")).toHaveValue("4");
  await expect(
    page.getByRole("button", { name: "Confirm receipt" }),
  ).toBeHidden();
  await page.getByRole("button", { name: "Dashboard", exact: true }).click();
  await receive.click();
  await page.getByRole("button", { name: "Discard draft" }).click();
  await expect(page.getByLabel("Delivery reference")).toHaveValue("");
  await expect(page.getByLabel("Search for item")).toBeVisible();
  expect(writes).toBe(0);
});

test("a first receipt confirmation rejected by the server allows editing", async ({
  page,
}) => {
  await mockReceiving(page);
  await reviewReceipt(page);
  await page.route(
    "**/api/v1/receipts",
    (route) =>
      route.fulfill({
        status: 429,
        json: { error: { message: "Too many requests. Try again shortly." } },
      }),
    { times: 1 },
  );
  await page.getByRole("button", { name: "Confirm receipt" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Too many requests. Try again shortly.",
  );
  await page.getByRole("button", { name: "Back to editing" }).click();
  await expect(page.getByLabel("Delivery reference")).toHaveValue("DR-42");
  await expect(page.getByLabel("Quantity")).toHaveValue("4");
  await page.getByLabel("Quantity").fill("5");
  await page.getByRole("button", { name: "Review receipt" }).click();
  await expect(
    page.getByRole("button", { name: "Confirm receipt" }),
  ).toBeVisible();
  await expect(page.getByRole("alert")).toBeHidden();
});

test("a rejected retry keeps the original unresolved receipt confirmation", async ({
  page,
}) => {
  await mockReceiving(page);
  await reviewReceipt(page);
  const pattern = "**/api/v1/receipts";
  await page.route(pattern, (route) => route.fulfill({ status: 503 }), {
    times: 1,
  });
  const initial = page.waitForResponse(pattern);
  await page.getByRole("button", { name: "Confirm receipt" }).click();
  const original = (await initial).request().postDataJSON();

  await page.route(
    pattern,
    (route) =>
      route.fulfill({
        status: 409,
        json: {
          error: {
            message: "Batch expiry conflicts.",
            details: [
              { path: "lines.0.expiry_date", message: "Expiry differs." },
            ],
          },
        },
      }),
    { times: 1 },
  );
  const retry = page.getByRole("button", { name: "Retry confirmation" });
  const repeated = page.waitForResponse(pattern);
  await retry.click();
  expect((await repeated).request().postDataJSON()).toEqual(original);
  await expect(page.getByRole("alert")).toContainText("Expiry differs.");
  await expect(page.getByRole("alert")).toContainText(
    "confirmation is pending",
  );
  await expect(retry).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "Back to editing" }),
  ).toBeHidden();
});
