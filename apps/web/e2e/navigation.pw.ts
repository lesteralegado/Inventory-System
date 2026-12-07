import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test.beforeEach(async ({ page }) => {
  await page.route("**/api/v1/settings", (route) =>
    route.fulfill({ json: { clinic_name: "Clinic Inventory" } }),
  );
  await page.route("**/api/v1/dashboard", (route) =>
    route.fulfill({
      json: {
        near_expiry_days: 90,
        counts: { OUT: 0, LOW: 0, NEAR_EXPIRY: 0, EXPIRED_WITH_STOCK: 0 },
        alerts: [],
        transactions: [],
      },
    }),
  );
});

test("reloading with an active session never shows the sign-in form", async ({
  page,
}) => {
  const account = {
    full_name: "Stock clerk",
    role: "STAFF",
    permissions: ["view", "move"],
    privacy_acknowledged_at: "2026-01-01",
  };
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({ json: account }),
  );
  await page.goto("/");
  const navigation = page.getByRole("navigation", { name: "Inventory" });
  await expect(navigation).toBeVisible();

  let finishCheck = () => {};
  const pendingCheck = new Promise<void>((resolve) => {
    finishCheck = resolve;
  });
  await page.route("**/api/v1/auth/me", async (route) => {
    await pendingCheck;
    await route.fulfill({ json: account });
  });

  try {
    const checkingSession = page.waitForRequest("**/api/v1/auth/me");
    await page.reload();
    await checkingSession;
    await expect(page.getByRole("heading", { name: "Sign in" })).toHaveCount(0);
    await expect(
      page.getByText("Checking session…", { exact: true }),
    ).toBeVisible();
  } finally {
    finishCheck();
  }
  await expect(navigation).toBeVisible();
});

test("an expired session removes the workspace and its cached stock", async ({
  page,
}) => {
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({
      json: {
        id: "clerk",
        role: "STAFF",
        permissions: ["view", "move"],
        privacy_acknowledged_at: "2026-01-01",
      },
    }),
  );
  await page.route("**/api/v1/stock?*", (route) =>
    route.fulfill({
      json: { data: [], meta: { page: 1, page_size: 25, total: 0 } },
    }),
  );
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await page.waitForFunction(() =>
    sessionStorage.getItem("clinic-stock-snapshot"),
  );
  await page.route("**/api/v1/stock?*", (route) =>
    route.fulfill({
      status: 401,
      json: { error: { code: "UNAUTHENTICATED" } },
    }),
  );
  await page.getByRole("button", { name: "Stock", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(
    page.getByText("Your session expired. Sign in again to continue."),
  ).toBeVisible();
  await expect(
    page.getByRole("navigation", { name: "Inventory" }),
  ).toBeHidden();
  expect(
    await page.evaluate(() => sessionStorage.getItem("clinic-stock-snapshot")),
  ).toBeNull();
});

test("a failed session check can recover without asking staff to sign in again", async ({
  page,
}) => {
  let available = false;
  await page.route("**/api/v1/auth/me", (route) =>
    available
      ? route.fulfill({
          json: {
            id: "test-viewer",
            role: "VIEWER",
            full_name: "Viewer",
            permissions: ["view"],
            privacy_acknowledged_at: "2026-01-01",
          },
        })
      : route.fulfill({ status: 503 }),
  );
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Unable to check your session" }),
  ).toBeVisible();
  await expect(page.getByLabel("Password", { exact: true })).toHaveCount(0);
  available = true;
  await page.getByRole("button", { name: "Retry connection" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
});

test("an admin can open Users directly and retry a failed account list", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({
      json: {
        id: "admin",
        role: "ADMIN",
        full_name: "Administrator",
        permissions: ["users", "view"],
        privacy_acknowledged_at: "2026-01-01",
      },
    }),
  );
  let loaded = false;
  await page.route("**/api/v1/users", (route) =>
    loaded
      ? route.fulfill({
          json: [
            {
              id: "staff",
              role: "STAFF",
              full_name: "Test Clerk",
              email: "clerk@example.test",
              is_active: true,
            },
          ],
        })
      : route.fulfill({ status: 503 }),
  );
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Inventory" });
  await nav.getByRole("button", { name: "More" }).click();
  await nav.getByRole("button", { name: "Users", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Unable to load user accounts.",
  );
  loaded = true;
  await page.getByRole("button", { name: "Retry loading users" }).click();
  await expect(page.getByText("Test Clerk")).toBeVisible();
  await page.getByRole("button", { name: /My profile/ }).click();
  await expect(page.getByRole("heading", { name: "My profile" })).toBeVisible();
  await expect(page.getByText("Test Clerk")).toHaveCount(0);
});

test("staff open stock alerts and open an exact item from global search on a phone", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const alert = {
    type: "LOW",
    item_id: "gloves",
    name: "Gloves",
    sku: "G-1",
    on_hand: 8,
    batch_id: null,
    batch_number: null,
    expiry_date: null,
  };
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({
      json: {
        full_name: "Stock clerk",
        role: "STAFF",
        permissions: ["view", "move"],
        privacy_acknowledged_at: "2026-01-01",
      },
    }),
  );
  await page.route("**/api/v1/dashboard", (route) =>
    route.fulfill({
      json: {
        clinic_name: "Demo Clinic",
        near_expiry_days: 90,
        counts: { OUT: 0, LOW: 1, NEAR_EXPIRY: 0, EXPIRED_WITH_STOCK: 0 },
        alerts: [alert],
        transactions: [],
      },
    }),
  );
  await page.route("**/api/v1/settings", (route) =>
    route.fulfill({ json: { clinic_name: "Demo Clinic" } }),
  );
  await page.route("**/api/v1/alerts?*", (route) => {
    const type = new URL(route.request().url()).searchParams.get("type");
    const data =
      type === "NEAR_EXPIRY"
        ? [
            {
              ...alert,
              type: "NEAR_EXPIRY",
              batch_id: "batch",
              batch_number: "G-2027",
              expiry_date: "2027-01-15",
            },
          ]
        : [alert];
    return route.fulfill({
      json: { data, meta: { page: 1, page_size: 25, total: data.length } },
    });
  });
  await page.route("**/api/v1/categories?*", (route) =>
    route.fulfill({
      json: {
        data: [{ id: "supplies", name: "Supplies" }],
        meta: { page: 1, page_size: 100, total: 1 },
      },
    }),
  );
  await page.route("**/api/v1/storage-locations?*", (route) =>
    route.fulfill({
      json: {
        data: [{ id: "storeroom", name: "Main storeroom" }],
        meta: { page: 1, page_size: 100, total: 1 },
      },
    }),
  );
  await page.route("**/api/v1/stock?*", (route) =>
    route.fulfill({
      json: {
        data: [
          {
            item_id: "gloves",
            name: "Gloves",
            sku: "G-1",
            category_name: "Supplies",
            on_hand: 8,
            unit: "boxes",
            batch_count: 1,
            reorder_level: 10,
            status: "LOW",
            nearest_expiry: "2027-01-15",
            location_name: "Main storeroom",
          },
        ],
        meta: { page: 1, page_size: 25, total: 1 },
      },
    }),
  );
  await page.route("**/api/v1/items/lookup?code=G-1", (route) =>
    route.fulfill({ json: { id: "gloves", name: "Gloves", sku: "G-1" } }),
  );
  await page.route("**/api/v1/items/gloves", (route) =>
    route.fulfill({
      json: {
        id: "gloves",
        name: "Gloves",
        sku: "G-1",
        is_active: true,
        on_hand: 8,
        batch_count: 1,
        nearest_expiry: "2027-01-15",
        reorder_level: 10,
        status: "LOW",
        batches: [
          {
            id: "batch",
            batch_number: "G-2027",
            on_hand: 8,
            expiry_date: "2027-01-15",
            weighted_average_cost_centavos: 1200,
            receipt_history: [],
          },
        ],
        transactions: [],
      },
    }),
  );
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Demo Clinic" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Low stock 1" })).toBeVisible();
  await page.screenshot({ path: info.outputPath("dashboard-phone.png") });
  for (const width of [641, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const search = await page
      .getByRole("searchbox", {
        name: "Search inventory by name, SKU or barcode",
      })
      .boundingBox();
    const heading = await page
      .getByRole("heading", { name: "Dashboard" })
      .boundingBox();
    expect(search).not.toBeNull();
    expect(heading).not.toBeNull();
    expect(Math.abs(search!.x - heading!.x)).toBeLessThan(1);
  }
  await page.screenshot({ path: info.outputPath("dashboard-desktop.png") });
  await page.setViewportSize({ width: 360, height: 800 });
  const navigation = page.getByRole("navigation", { name: "Inventory" });
  await navigation.getByRole("button", { name: "Stock", exact: true }).click();
  const stockTable = page.getByRole("table", { name: "Stock" });
  await expect(
    stockTable.getByRole("rowheader", { name: /Gloves/ }),
  ).toBeVisible();
  const location = stockTable.getByText("Main storeroom");
  await location.scrollIntoViewIfNeeded();
  await expect(location).toBeInViewport();
  await expect(
    stockTable.getByText("Nearest expiry", { exact: true }).last(),
  ).toBeVisible();
  expect(
    await stockTable.evaluate((table) => table.scrollWidth),
  ).toBeLessThanOrEqual(328);
  await page.screenshot({ path: info.outputPath("stock-phone.png") });
  await navigation.getByRole("button", { name: "Dashboard" }).click();
  await page.getByRole("button", { name: "Low stock 1" }).click();
  const type = page.getByLabel("Alert type");
  await expect(type).toHaveValue("LOW");
  await expect(
    page.getByRole("status").filter({ hasText: "1 matching stock alert" }),
  ).toBeVisible();
  await expect(
    page.getByRole("listitem").filter({ hasText: "Gloves" }),
  ).toContainText("Low stock");
  await type.selectOption("NEAR_EXPIRY");
  const batchAlert = page.getByRole("button", {
    name: "Gloves, batch G-2027, Near expiry",
  });
  await batchAlert.press("Enter");
  const detail = page.getByRole("region", { name: "Stock item details" });
  await expect(detail.getByText(/G-2027.*8 on hand/)).toBeFocused();
  await detail.getByRole("button", { name: "Close item" }).press("Enter");
  await expect(batchAlert).toBeFocused();
  const globalSearch = page.getByRole("searchbox", {
    name: "Search inventory by name, SKU or barcode",
  });
  await globalSearch.fill("G-1");
  await globalSearch.press("Enter");
  await expect(detail.getByText(/G-2027.*8 on hand/)).toBeVisible();
  expect(
    await page.locator("body").evaluate((body) => body.scrollWidth),
  ).toBeLessThanOrEqual(360);
  await page.route("**/api/v1/suppliers?*", (route) =>
    route.fulfill({
      json: { data: [], meta: { page: 1, page_size: 100, total: 0 } },
    }),
  );
  await page.getByRole("button", { name: "Receive this item" }).click();
  await expect(page.getByText("Gloves (G-1)")).toBeVisible();
});

test("staff review a delivery before saving and can reopen the receipt", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const receipt = {
    id: "receipt-1",
    received_on: "2025-04-30",
    delivery_reference: "DR-1",
    receiver_name: "Receiver",
    supplier_name: null,
    lines: [
      {
        transaction_id: "tx-1",
        item_name: "Gloves",
        batch_number: "G-1",
        quantity: 3,
        unit_cost_centavos: 1250,
      },
    ],
  };
  let submitted = false;
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({
      json: {
        full_name: "Receiver",
        permissions: ["view", "move"],
        privacy_acknowledged_at: "2025-04-30T00:00:00Z",
      },
    }),
  );
  await page.route(/\/api\/v1\/items\?/, (route) =>
    route.fulfill({
      json: {
        data: [
          { id: "gloves", name: "Gloves", sku: "GLV", has_expiry: false },
          { id: "masks", name: "Masks", sku: "MSK", has_expiry: false },
        ],
      },
    }),
  );
  await page.route(/\/api\/v1\/suppliers\?/, (route) =>
    route.fulfill({ json: { data: [], meta: { total: 0, page_size: 100 } } }),
  );
  await page.route("**/api/v1/items/lookup?code=GLV", (route) =>
    route.fulfill({
      json: { id: "gloves", name: "Gloves", sku: "GLV", has_expiry: false },
    }),
  );
  await page.route("**/api/v1/items/gloves/batches?*", (route) =>
    route.fulfill({ json: [] }),
  );
  let finishMasksLookup = () => {};
  const masksLookup = new Promise<void>((resolve) => {
    finishMasksLookup = resolve;
  });
  await page.route("**/api/v1/items/masks/batches?*", async (route) => {
    await masksLookup;
    await route.fulfill({ json: [{ batch_number: "M-1", expiry_date: null }] });
  });
  await page.route("**/api/v1/receipts", (route) => {
    expect(route.request().postDataJSON()).toMatchObject({
      delivery_reference: "DR-1",
      lines: [
        {
          item_id: "gloves",
          batch_number: "G-1",
          quantity: 3,
          unit_cost_centavos: 1250,
        },
      ],
    });
    submitted = true;
    return route.fulfill({ status: 201, json: receipt });
  });
  await page.route("**/api/v1/receipts/receipt-1", (route) =>
    route.fulfill({ json: receipt }),
  );
  await page.goto("/");
  await page.getByRole("button", { name: "Receive", exact: true }).click();
  await page.getByLabel("Delivery reference").fill("DR-1");
  await page.getByLabel("Search for item").fill("Masks");
  const masksRequested = page.waitForRequest((request) =>
    request.url().includes("/items/masks/batches"),
  );
  await page.getByRole("button", { name: "Masks (MSK)" }).click();
  await masksRequested;
  await page.getByRole("button", { name: "Change item" }).click();
  await page.getByLabel("Search for item").fill("GLV");
  await page.getByLabel("Search for item").press("Enter");
  await expect(page.getByText("Gloves (GLV)")).toBeVisible();
  expect(submitted).toBe(false);
  const masksResponse = page.waitForResponse((response) =>
    response.url().includes("/items/masks/batches"),
  );
  finishMasksLookup();
  await masksResponse;
  await page.getByLabel("Batch number").fill("G-1");
  await page.getByLabel("Quantity").fill("3");
  await page.getByLabel("Unit cost (PHP)").fill("12.50");
  const review = page.getByRole("button", { name: "Review receipt" });
  await review.press("Enter");
  const reviewRegion = page.getByRole("region", { name: "Review receipt" });
  await expect(reviewRegion).toBeFocused();
  await reviewRegion
    .getByRole("button", { name: "Back to editing" })
    .press("Enter");
  await expect(review).toBeFocused();
  await review.press("Enter");
  expect(submitted).toBe(false);
  await expect(page.getByText("₱37.50", { exact: true })).toBeVisible();
  expect(
    await page.locator("body").evaluate((body) => body.scrollWidth),
  ).toBeLessThanOrEqual(360);
  await page.screenshot({
    path: info.outputPath("receipt-review-phone.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "Confirm receipt" }).press("Enter");
  await expect(
    page.getByRole("heading", { name: "Receipt DR-1" }),
  ).toBeFocused();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Receipt DR-1" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Print receipt" }),
  ).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(
    page.getByRole("heading", { name: "Receipt DR-1" }),
  ).toBeVisible();
  await expect(
    page.getByRole("navigation", { name: "Inventory" }),
  ).toBeHidden();
  await expect(
    page.getByRole("button", { name: "Print receipt" }),
  ).toBeHidden();
  await expect(page.getByRole("cell", { name: "Gloves" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "G-1" })).toBeVisible();
  const pdf = await page.pdf({
    path: info.outputPath("receipt.pdf"),
    format: "A4",
  });
  expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
});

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

test("sign-in distinguishes service, credential, lockout, and rate-limit failures", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({ status: 401 }),
  );
  let status = 503;
  const releaseResponse = Promise.withResolvers<void>();
  await page.route("**/api/v1/auth/login", async (route) => {
    await releaseResponse.promise;
    return route.fulfill({ status });
  });
  await page.goto("/");
  await page.getByLabel("Email", { exact: true }).fill("viewer@example.test");
  await page.getByLabel("Password", { exact: true }).fill("test-input");
  await page
    .getByRole("button", { name: "Sign in", exact: true })
    .press("Enter");
  try {
    await expect(page.getByRole("status")).toHaveText("Signing in");
    await expect(
      page.getByRole("button", { name: /Signing in/ }),
    ).toBeFocused();
  } finally {
    releaseResponse.resolve();
  }
  await expect(page.getByRole("alert")).toContainText("service is unavailable");
  await expect(
    page.getByRole("button", { name: "Retry sign-in" }),
  ).toBeFocused();
  status = 401;
  await page.getByRole("button", { name: "Retry sign-in" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Check your email and password",
  );
  await expect(page.getByLabel("Email", { exact: true })).toHaveValue(
    "viewer@example.test",
  );
  await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute(
    "type",
    "password",
  );
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(result.violations).toEqual([]);

  status = 423;
  await page.getByLabel("Password", { exact: true }).fill("test-input");
  await page
    .getByRole("button", { name: "Sign in", exact: true })
    .press("Enter");
  await expect(page.getByRole("alert")).toContainText(
    "Account temporarily locked",
  );

  status = 429;
  await page.getByLabel("Password", { exact: true }).fill("test-input");
  await page
    .getByRole("button", { name: "Sign in", exact: true })
    .press("Enter");
  await expect(page.getByRole("alert")).toContainText(
    "Too many sign-in attempts",
  );
});

test("sign-in explains an address mismatch and keeps the email editable", async ({
  page,
}) => {
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({ status: 401 }),
  );
  let code = "ORIGIN_MISMATCH";
  await page.route("**/api/v1/auth/login", (route) =>
    route.fulfill({ status: 403, json: { error: { code } } }),
  );
  await page.goto("/");
  const email = page.getByLabel("Email", { exact: true });
  const signIn = page.getByRole("button", { name: "Sign in", exact: true });
  await email.fill("viewer@example.test");
  await page.getByLabel("Password", { exact: true }).fill("test-input");
  await signIn.click();
  await expect(page.getByRole("alert")).toContainText(
    "Open the app using the link provided by your clinic",
  );
  await expect(email).toHaveValue("viewer@example.test");
  await email.fill("clerk@example.test");
  await expect(email).toHaveValue("clerk@example.test");

  code = "FORBIDDEN";
  await signIn.click();
  await expect(page.getByRole("alert")).toContainText(
    "Check your email and password",
  );
});

test("a viewer signs in and reaches the dashboard without stock actions", async ({
  page,
}, info) => {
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
  for (const width of [360, 768, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Sign in", exact: true }),
    ).toBeInViewport();
    expect(
      await page.locator("body").evaluate((body) => body.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.screenshot({
      path: info.outputPath("sign-in-" + width + ".png"),
    });
  }
  await page.keyboard.press("Tab");
  const email = page.getByLabel("Email");
  await expect(email).toBeFocused();
  await email.fill("viewer@example.test");
  await page.keyboard.press("Tab");
  const password = page.getByLabel("Password", { exact: true });
  await expect(password).toBeFocused();
  await password.fill("fixture-password-only");
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("button", { name: "Show password" }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Sign in" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await expect(
    page.getByRole("main", { name: "Inventory workspace" }),
  ).toBeFocused();
  for (const action of ["Receive", "Issue", "Adjust", "Users"]) {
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
