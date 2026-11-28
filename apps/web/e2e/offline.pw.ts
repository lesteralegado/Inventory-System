import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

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
    if (path.endsWith("/auth/me") && !state.signedIn)
      return route.fulfill({ status: 401, json: {} });
    if (path.endsWith("/auth/me"))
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
      return route.fulfill({
        json: {
          data: [
            {
              item_id: "g",
              name: "Gloves",
              sku: "G-1",
              on_hand: state.quantity,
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
        },
      });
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
  await expect(
    page.getByText("You are offline. Connect to save changes."),
  ).toBeVisible();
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
  await expect(
    page.getByText("You are offline. Connect to save changes."),
  ).toBeHidden();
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
