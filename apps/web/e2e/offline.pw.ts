import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Route } from "@playwright/test";

function glovesStock(quantity: number) {
  return {
    data: [
      {
        item_id: "g",
        name: "Gloves",
        sku: "G-1",
        on_hand: quantity,
        unit: "boxes",
        status: "OK",
        batch_count: 1,
        category_name: "Supplies",
        reorder_level: 0,
        nearest_expiry: null,
        location_name: null,
      },
    ],
    meta: { total: 1, page: 1, page_size: 25 },
  };
}

async function mockWorkspace(
  page: Page,
  state = { quantity: 8, signedIn: true },
) {
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/auth/logout")) {
      state.signedIn = false;
      return route.fulfill({ status: 204 });
    }
    if (path.endsWith("/auth/login")) state.signedIn = true;
    if (path.endsWith("/auth/me") && !state.signedIn)
      return route.fulfill({ status: 401, json: {} });
    if (path.endsWith("/auth/me") || path.endsWith("/auth/login"))
      return route.fulfill({
        json: {
          id: "staff",
          full_name: "Staff",
          role: "ADMIN",
          permissions: ["view", "move", "adjust", "import", "users"],
          privacy_acknowledged_at: "2026-01-01",
        },
      });
    if (path.endsWith("/users")) return route.fulfill({ json: [] });
    if (path.endsWith("/stock"))
      return route.fulfill({ json: glovesStock(state.quantity) });
    return route.fulfill({
      json: {
        clinic_name: "Clinic",
        near_expiry_days: 90,
        data: [],
        counts: { OUT: 0, LOW: 0, NEAR_EXPIRY: 0, EXPIRED_WITH_STOCK: 0 },
        meta: { total: 0, page: 1, page_size: 25 },
        alerts: [],
        transactions: [],
      },
    });
  });
}

async function openStock(page: Page) {
  await page.goto("/");
  await expect
    .poll(() =>
      page.evaluate(() => navigator.serviceWorker.controller !== null),
    )
    .toBe(true);
  await page.getByRole("button", { name: "Stock", exact: true }).click();
  await expect(
    page.getByText("Gloves", { exact: false }).first(),
  ).toBeVisible();
}

async function reviewIssue(page: Page) {
  const item = { id: "g", sku: "G-1", name: "Gloves", unit: "boxes" };
  await page.route("**/api/v1/items/lookup?code=G-1", (route) =>
    route.fulfill({ json: item }),
  );
  await page.route("**/api/v1/items/g/batches", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route("**/api/v1/items/g/issue-suggestion?quantity=5", (route) =>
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
  await page.getByRole("button", { name: "Issue", exact: true }).click();
  const search = page.getByLabel("Search by item, SKU or barcode");
  await search.fill("G-1");
  await search.press("Enter");
  await page.getByLabel("Destination or purpose").fill("Treatment room");
  await page.getByLabel("Quantity").fill("5");
  await page.getByRole("button", { name: "Review issue" }).click();
  await expect(
    page.getByRole("cell", { name: "MAR", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("cell", { name: "JUL", exact: true }),
  ).toBeVisible();
}

async function mockConfirmedIssue(page: Page, state: { quantity: number }) {
  await page.route("**/api/v1/issues", (route) => {
    expect(route.request().postDataJSON()).toMatchObject({
      lines: [{ item_id: "g", quantity: 5 }],
      expected_allocation: [
        { batch_id: "first", take: 3 },
        { batch_id: "second", take: 2 },
      ],
    });
    state.quantity = 6;
    return route.fulfill({
      status: 201,
      json: [{ id: "txn-1" }, { id: "txn-2" }],
    });
  });
}

test("offline stock reflects a confirmed Issue once stock refreshes", async ({
  page,
  context,
}) => {
  const state = { quantity: 11, signedIn: true };
  await mockWorkspace(page, state);
  await mockConfirmedIssue(page, state);
  await openStock(page);
  await expect(page.getByText("11 boxes", { exact: true })).toBeVisible();
  await reviewIssue(page);

  const refresh = page.waitForResponse("**/api/v1/stock?page=1", {
    timeout: 5000,
  });
  await page.getByRole("button", { name: "Confirm issue" }).click();
  await expect(page.getByRole("status")).toContainText("Issued 5 boxes.");
  expect((await refresh).ok()).toBe(true);
  await page.unrouteAll({ behavior: "wait" });
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText("6 boxes", { exact: true })).toBeVisible();
  await expect(page.getByText(/Last updated/)).toBeVisible();
  await expect(page.getByText("11 boxes", { exact: true })).toBeHidden();
});

test("offline stock is unavailable when the connection drops before an Issue refresh", async ({
  page,
  context,
}) => {
  const state = { quantity: 11, signedIn: true };
  await mockWorkspace(page, state);
  await mockConfirmedIssue(page, state);
  await openStock(page);
  await reviewIssue(page);
  await page.route(
    "**/api/v1/stock?page=1",
    async (route) => {
      await context.setOffline(true);
      await route.abort("internetdisconnected");
    },
    { times: 1 },
  );
  const confirmed = page.waitForResponse(
    (response) =>
      response.url().endsWith("/issues") && response.status() === 201,
  );
  await page.getByRole("button", { name: "Confirm issue" }).click();
  await confirmed;

  const unavailable = page.getByText(
    "Updated stock is unavailable. Reconnect to load stock after your confirmed issue.",
  );
  await expect(unavailable).toBeVisible();
  await expect(page.getByText("11 boxes", { exact: true })).toBeHidden();
  await expect(page.getByText(/Last updated/)).toBeHidden();
  const issue = page.getByRole("button", { name: "Issue", exact: true });
  await expect(issue).toBeDisabled();
  await page.reload();
  await expect(unavailable).toBeVisible();

  const rechecked = page.waitForResponse("**/api/v1/auth/me");
  await context.setOffline(false);
  expect((await rechecked).ok()).toBe(true);
  await expect(unavailable).toBeHidden();
  await expect(page.getByText("6 boxes", { exact: true })).toBeVisible();
  await expect(issue).toBeEnabled();
});

test("a late stock response from before the Issue cannot restore stale offline stock", async ({
  page,
  context,
}) => {
  const state = { quantity: 11, signedIn: true };
  await mockWorkspace(page, state);
  await mockConfirmedIssue(page, state);
  const settings = Promise.withResolvers<Route>();
  await page.route("**/api/v1/settings", settings.resolve, { times: 1 });
  await openStock(page);
  await reviewIssue(page);

  // Let the settings response trigger a new snapshot request, then hold its
  // stock response until after the Issue and the failed refresh.
  const precedingRequest = Promise.withResolvers<Route>();
  await page.route("**/api/v1/stock?page=1", precedingRequest.resolve, {
    times: 1,
  });
  await (await settings.promise).fulfill({ json: { clinic_name: "Clinic" } });
  const preceding = await precedingRequest.promise;
  const precedingStock = glovesStock(state.quantity);
  await page.route(
    "**/api/v1/stock?page=1",
    (route) => route.fulfill({ status: 503 }),
    { times: 1 },
  );
  const refresh = page.waitForResponse("**/api/v1/stock?page=1");
  await page.getByRole("button", { name: "Confirm issue" }).click();
  await expect(page.getByRole("status")).toContainText("Issued 5 boxes.");
  expect((await refresh).status()).toBe(503);
  await preceding.fulfill({ json: precedingStock });

  await page.unrouteAll({ behavior: "wait" });
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText(/Updated stock is unavailable/)).toBeVisible();
  await expect(page.getByText("11 boxes", { exact: true })).toBeHidden();
});

test("an Issue confirmed after reconnect refreshes the offline snapshot", async ({
  page,
  context,
}) => {
  const state = { quantity: 11, signedIn: true };
  await mockWorkspace(page, state);
  await openStock(page);
  await reviewIssue(page);

  const confirmation = Promise.withResolvers<Route>();
  await page.route("**/api/v1/issues", confirmation.resolve, { times: 1 });
  await page.getByRole("button", { name: "Confirm issue" }).click();
  const issueRequest = await confirmation.promise;

  // Keep the in-flight HTTP response alive while the workspace remounts.
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await expect(
    page.getByText("You are offline. Connect to save changes."),
  ).toBeVisible();
  const earlierStock: Route[] = [];
  let issueConfirmed = false;
  await page.route("**/api/v1/stock?page=1", (route) => {
    if (issueConfirmed) return route.fallback();
    earlierStock.push(route);
  });
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(
    page.getByRole("heading", { name: "Clinic", exact: true }),
  ).toBeVisible();
  await expect.poll(() => earlierStock.length).toBeGreaterThan(0);

  issueConfirmed = true;
  state.quantity = 6;
  const refreshed = page.waitForResponse("**/api/v1/stock?page=1", {
    timeout: 5000,
  });
  await issueRequest.fulfill({ status: 201, json: [{ id: "txn-1" }] });
  expect((await refreshed).ok()).toBe(true);
  for (const route of earlierStock)
    await route.fulfill({ json: glovesStock(11) });

  await page.unrouteAll({ behavior: "wait" });
  await context.setOffline(true);
  await expect(page.getByText("6 boxes", { exact: true })).toBeVisible();
  await expect(page.getByText(/Last updated/)).toBeVisible();
  await expect(page.getByText("11 boxes", { exact: true })).toBeHidden();
});

for (const signOutInAnotherTab of [false, true]) {
  test(
    signOutInAnotherTab
      ? "an in-flight Issue cannot restore offline state after another tab signs out"
      : "an in-flight Issue cannot restore offline state after signing out",
    async ({ page, context }) => {
      const state = { quantity: 11, signedIn: true };
      await mockWorkspace(page, state);
      await openStock(page);
      const signOutPage = signOutInAnotherTab ? await context.newPage() : page;
      if (signOutInAnotherTab) {
        await mockWorkspace(signOutPage, state);
        await openStock(signOutPage);
      }
      await reviewIssue(page);

      const confirmation = Promise.withResolvers<Route>();
      await page.route("**/api/v1/issues", confirmation.resolve, { times: 1 });
      await page.getByRole("button", { name: "Confirm issue" }).click();
      const issueRequest = await confirmation.promise;

      await signOutPage.getByRole("button", { name: "Sign out" }).click();
      await expect(
        page.getByRole("heading", { name: "Sign in" }),
      ).toBeVisible();
      state.quantity = 20;
      await page
        .getByLabel("Email", { exact: true })
        .fill("staff@example.test");
      await page.getByLabel("Password", { exact: true }).fill("fixture-only");
      await page.getByRole("button", { name: "Sign in" }).click();
      await expect(
        page.getByRole("heading", { name: "Clinic", exact: true }),
      ).toBeVisible();

      await page.waitForFunction(() => {
        const snapshot = sessionStorage.getItem("clinic-stock-snapshot");
        return (
          snapshot?.startsWith("{") &&
          JSON.parse(snapshot).rows[0]?.on_hand === 20
        );
      });
      // Leave the original confirmation in flight while viewing the new
      // session's cached stock.
      await page.evaluate(() => window.dispatchEvent(new Event("offline")));
      const currentStock = page.getByText("20 boxes", { exact: true });
      await expect(currentStock).toBeVisible();

      const confirmed = page.waitForResponse("**/api/v1/issues");
      await issueRequest.fulfill({ status: 201, json: [{ id: "txn-1" }] });
      await (await confirmed).finished();
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      );
      await expect(currentStock).toBeVisible();
      await expect(page.getByText(/Updated stock is unavailable/)).toBeHidden();
    },
  );
}

test("a rejected Issue preserves the offline stock snapshot", async ({
  page,
  context,
}) => {
  await mockWorkspace(page, { quantity: 11, signedIn: true });
  await page.route("**/api/v1/issues", (route) =>
    route.fulfill({
      status: 409,
      json: {
        error: {
          code: "CONFLICT",
          message: "Batch allocation changed. Review the issue again.",
        },
      },
    }),
  );
  await openStock(page);
  await reviewIssue(page);
  await page.getByRole("button", { name: "Confirm issue" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Batch allocation changed. Review the issue again.",
  );

  await page.unrouteAll({ behavior: "wait" });
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText("11 boxes", { exact: true })).toBeVisible();
  await expect(page.getByText(/Last updated/)).toBeVisible();
});

test("the installed shell shows read-only stock offline and refreshes on reconnect", async ({
  page,
  context,
}) => {
  const state = { quantity: 8, signedIn: true };
  await mockWorkspace(page, state);
  await page.setViewportSize({ width: 360, height: 800 });
  await openStock(page);
  await expect(page.locator('link[rel="manifest"]')).toHaveCount(1);
  const manifest = await (
    await page.request.get("/manifest.webmanifest")
  ).json();
  expect(manifest).toMatchObject({
    name: "Clinic Inventory",
    display: "standalone",
  });
  for (const icon of manifest.icons)
    expect((await page.request.get(icon.src)).ok()).toBe(true);

  const session = await context.newCDPSession(page);
  const { installabilityErrors } = await session.send(
    "Page.getInstallabilityErrors",
  );
  expect(installabilityErrors).toEqual([]);
  await session.detach();
  await page.unrouteAll({ behavior: "wait" });
  await context.setOffline(true);
  await page.reload();
  const offlineStatus = page.getByRole("status").filter({
    hasText: "You are offline. Connect to save changes.",
  });
  await expect(offlineStatus).toBeVisible();
  await expect(page.getByText(/Last updated/)).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Clinic", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("In stock", { exact: true })).toBeVisible();
  await expect(page.getByText(/Gloves/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Issue", exact: true }),
  ).toBeDisabled();
  expect(
    await page.locator("body").evaluate((body) => body.scrollWidth),
  ).toBeLessThanOrEqual(360);
  for (const label of ["Receive", "Issue", "Adjust", "Dispose", "Approve"])
    await expect(
      page.getByRole("button", { name: label, exact: true }),
    ).toBeDisabled();
  const accessibility = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(accessibility.violations).toEqual([]);
  state.quantity = 12;
  await mockWorkspace(page, state);
  await context.setOffline(false);
  await expect(page.getByText("12 boxes")).toBeVisible();
  await expect(offlineStatus).toBeHidden();
});
test("the offline snapshot expires at 30 minutes, including after reload", async ({
  page,
  context,
}) => {
  const snapshotTime = new Date("2026-11-25T01:00:00Z");
  await page.clock.setFixedTime(snapshotTime);
  await mockWorkspace(page);
  await openStock(page);
  await page.clock.install({ time: snapshotTime });
  const clockOffset = 1000;
  await page.clock.pauseAt(new Date(snapshotTime.getTime() + clockOffset));
  await page.unrouteAll({ behavior: "wait" });
  await context.setOffline(true);
  await page.reload();
  const cachedStock = page.getByText("8 boxes", { exact: true });
  await expect(cachedStock).toBeVisible();
  await page.clock.runFor(30 * 60_000 - clockOffset - 1);
  await expect(cachedStock).toBeVisible();
  await page.clock.runFor(1);
  await expect(cachedStock).toBeHidden();
  await expect(
    page.getByText("Connect to load the latest stock."),
  ).toBeVisible();
  await page.reload();
  await expect(cachedStock).toBeHidden();
  await expect(
    page.getByText("Connect to load the latest stock."),
  ).toBeVisible();
});

test("sign-out in another tab clears the offline snapshot and keeps it cleared on reload", async ({
  page,
  context,
}) => {
  const state = { quantity: 8, signedIn: true };
  await mockWorkspace(page, state);
  await openStock(page);

  const secondTab = await context.newPage();
  await mockWorkspace(secondTab, state);
  await openStock(secondTab);

  // Model a failed API connection in one tab while the other can still sign out.
  await page.route("**/api/v1/**", (route) =>
    route.abort("internetdisconnected"),
  );
  await page.reload();
  await expect(page.getByText("8 boxes", { exact: true })).toBeVisible();
  await secondTab.getByRole("button", { name: "Sign out" }).click();
  await expect(
    secondTab.getByRole("heading", { name: "Sign in" }),
  ).toBeVisible();
  await expect(
    page.getByText("Connect to load the latest stock."),
  ).toBeVisible();
  await page.unrouteAll({ behavior: "wait" });
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText("8 boxes", { exact: true })).toBeHidden();
  await expect(
    page.getByText("Connect to load the latest stock."),
  ).toBeVisible();
});

for (const width of [360, 768, 1440]) {
  test(
    "authenticated workspace fits " + width + " px and passes axe checks",
    async ({ page }) => {
      await mockWorkspace(page);
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/");
      const navigation = page.getByRole("navigation", { name: "Inventory" });
      await expect(navigation).toBeVisible();
      for (const [label, heading] of [
        ["Dashboard", "Dashboard"],
        ["Stock", "Stock"],
        ["Receive", "Receive stock"],
        ["Issue", "Issue stock"],
        ["Alerts", "Stock alerts"],
        ["Transactions", "Transactions"],
        ["Reports", "Reports"],
        ["Catalog", "Catalog"],
        ["Approvals", "Approvals"],
        ["Import items", "Import items"],
        ["Settings", "Clinic settings"],
        ["Users", "Users"],
      ]) {
        const button = navigation.getByRole("button", {
          name: label,
          exact: true,
        });
        if (!(await button.isVisible()))
          await navigation
            .getByRole("button", { name: "More", exact: true })
            .click();
        const bounds = await button.boundingBox();
        expect(
          bounds?.width ?? 0,
          label + " target width",
        ).toBeGreaterThanOrEqual(44);
        expect(
          bounds?.height ?? 0,
          label + " target height",
        ).toBeGreaterThanOrEqual(44);
        await button.click();
        await expect(
          page.getByRole("heading", { name: heading, exact: true }),
        ).toBeVisible();
        const scrollWidth = await page
          .locator("body")
          .evaluate((body) => body.scrollWidth);
        expect(scrollWidth, label + " at " + width + " px").toBeLessThanOrEqual(
          width,
        );
        const result = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          .analyze();
        expect
          .soft(
            result.violations.map(({ id, nodes }) => ({
              id,
              targets: nodes.map(({ target }) => target),
            })),
            label + " accessibility",
          )
          .toEqual([]);
      }
    },
  );
}

test("keyboard users can skip navigation and dismiss the scanner dialog", async ({
  page,
}) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () =>
      Promise.reject(new DOMException("Permission denied", "NotAllowedError"));
  });
  await mockWorkspace(page);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();

  const skip = page.getByRole("link", { name: "Skip to inventory content" });
  await page.keyboard.press("Tab");
  await expect(skip).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#inventory-content")).toBeFocused();

  const search = page.getByRole("searchbox", { name: /Search inventory/ });
  const scan = page.getByRole("button", { name: "Scan with camera" });
  await search.focus();
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("button", { name: "Find", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(scan).toBeFocused();
  await page.keyboard.press("Enter");

  const dialog = page.getByRole("dialog", { name: "Scan an item" });
  const cancel = dialog.getByRole("button", { name: "Cancel" });
  await expect(dialog).toBeVisible();
  await expect(cancel).toBeFocused();
  await expect(dialog).toMatchAriaSnapshot(`
    - dialog "Scan an item":
      - banner:
        - heading "Scan an item" [level=2]
        - button "Cancel"
      - alert: /Camera access was denied/
  `);
  await page.keyboard.press("Tab");
  await expect(scan).not.toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(cancel).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(scan).toBeFocused();
});
