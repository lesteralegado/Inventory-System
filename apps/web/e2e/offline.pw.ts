import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("the installed shell shows read-only stock offline and refreshes on reconnect", async ({
  page,
  context,
}) => {
  let quantity = 8;
  const mockApi = () =>
    page.route("**/api/v1/**", (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith("/auth/me"))
        return route.fulfill({
          json: {
            id: "staff",
            full_name: "Staff",
            role: "ADMIN",
            permissions: ["view", "move", "adjust", "import"],
            privacy_acknowledged_at: "2026-01-01",
          },
        });
      if (path.endsWith("/stock"))
        return route.fulfill({
          json: {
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
  await mockApi();
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/");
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
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const session = await context.newCDPSession(page);
  const { installabilityErrors } = await session.send(
    "Page.getInstallabilityErrors",
  );
  expect(installabilityErrors).toEqual([]);
  await session.detach();
  await page.getByRole("button", { name: "Stock", exact: true }).click();
  await expect(
    page.getByText("Gloves", { exact: false }).first(),
  ).toBeVisible();
  await page.unrouteAll({ behavior: "wait" });
  await context.setOffline(true);
  await page.reload();
  await expect(
    page.getByText("You are offline. Connect to save changes."),
  ).toBeVisible();
  await expect(page.getByText(/Last updated/)).toBeVisible();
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
  quantity = 12;
  await mockApi();
  await context.setOffline(false);
  await expect(page.getByText("12 boxes")).toBeVisible();
  await expect(
    page.getByText("You are offline. Connect to save changes."),
  ).toBeHidden();
  const navigation = page.getByRole("navigation", { name: "Inventory" });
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
  ]) {
    const button = navigation.getByRole("button", { name: label, exact: true });
    if (!(await button.isVisible()))
      await navigation
        .getByRole("button", { name: "More", exact: true })
        .click();
    await button.click();
    await expect(
      page.getByRole("heading", { name: heading, exact: true }),
    ).toBeVisible();
    const width = await page
      .locator("body")
      .evaluate((body) => body.scrollWidth);
    expect(width, label + " at phone width").toBeLessThanOrEqual(360);
    const result = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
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
});
