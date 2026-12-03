import { expect, test } from "@playwright/test";

const databaseUrl = process.env.TEST_DATABASE_URL;
test.skip(
  !databaseUrl,
  "TEST_DATABASE_URL is required for real receipt confirmation",
);

for (const delivered of [true, false]) {
  test(
    delivered
      ? "recovers a committed receipt after losing the confirmation response"
      : "saves a receipt when the initial confirmation never reaches the server",
    async ({ page }) => {
      const { withReceiptBrowserFixture } =
        await import("../../api/test/receipt-browser-fixture.js");
      await withReceiptBrowserFixture(
        databaseUrl!,
        async ({ origin, email, password }) => {
          await page.goto(origin);
          await page.getByLabel("Email", { exact: true }).fill(email);
          await page.getByLabel("Password", { exact: true }).fill(password);
          await page
            .getByRole("button", { name: "Sign in", exact: true })
            .click();
          const receive = page.getByRole("button", {
            name: "Receive",
            exact: true,
          });
          await receive.click();
          await page.getByLabel("Search for item").fill("GZ");
          await page.getByLabel("Search for item").press("Enter");
          await page.getByText("Gauze (GZ)", { exact: true }).waitFor();
          await page.getByLabel("Delivery reference").fill("DR-42");
          await page.getByLabel("Batch number").fill("GA");
          await page.getByLabel("Quantity").fill("4");
          await page.getByLabel("Unit cost (PHP)").fill("12.50");
          await page.getByRole("button", { name: "Review receipt" }).click();

          let attempt: unknown;
          let committed:
            { id: string; lines: { transaction_id: string }[] } | undefined;
          await page.route(
            "**/api/v1/receipts",
            async (route) => {
              attempt = route.request().postDataJSON();
              if (delivered) {
                const response = await route.fetch();
                expect(response.status()).toBe(201);
                committed = await response.json();
              }
              await route.abort();
            },
            { times: 1 },
          );

          await page.getByRole("button", { name: "Confirm receipt" }).click();
          await expect(
            page.getByText("You are offline. Connect to save changes."),
          ).toBeVisible();
          await receive.click({ timeout: 12_000 });
          const retry = page.getByRole("button", {
            name: "Retry confirmation",
          });
          await expect(retry).toBeVisible();
          const retried = page.waitForResponse(
            (response) =>
              response.url().endsWith("/api/v1/receipts") &&
              response.request().method() === "POST",
          );
          await retry.click();
          const response = await retried;
          expect(response.status()).toBe(201);
          expect(response.request().postDataJSON()).toEqual(attempt);
          const saved = await response.json();
          if (delivered) {
            expect(saved.id).toBe(committed?.id);
            expect(saved.lines[0].transaction_id).toBe(
              committed?.lines[0]?.transaction_id,
            );
          }
          await expect(
            page.getByRole("heading", { name: "Receipt DR-42" }),
          ).toBeVisible();
          await expect(
            page.getByRole("link", { name: "Open saved receipt" }),
          ).toHaveAttribute("href", "?receipt=" + saved.id);
          await expect(
            page.getByRole("button", { name: "Print receipt" }),
          ).toBeVisible();
          await page
            .getByRole("button", { name: "Stock", exact: true })
            .click();
          await expect(
            page
              .getByRole("row", { name: /Gauze/ })
              .getByRole("cell", { name: "4 piece", exact: true }),
          ).toBeVisible();
        },
      );
    },
  );
}
