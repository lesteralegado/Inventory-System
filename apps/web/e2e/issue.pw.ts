import { expect, test } from "@playwright/test";

for (const scanner of ["USB", "camera"]) {
  test(`staff select with ${scanner} and confirm the exact FEFO split`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.route("**/api/v1/auth/me", (route) =>
      route.fulfill({
        json: {
          id: "clerk",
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
    await page.route("**/api/v1/items/gloves", (route) =>
      route.fulfill({ json: { ...item, is_active: true, batches: [] } }),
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
    const confirmationIds: string[] = [];
    let writes = 0;
    await page.route("**/api/v1/issues", (route) => {
      writes++;
      confirmationIds.push(route.request().postDataJSON().confirmation_id);
      expect(route.request().postDataJSON()).toMatchObject({
        destination: "Treatment room",
        expected_allocation: [
          { batch_id: "first", take: 3 },
          { batch_id: "second", take: 2 },
        ],
        lines: [
          {
            item_id: "gloves",
            quantity: 5,
            authorized_receiver: "Clinic Nurse",
          },
        ],
      });
      if (scanner === "camera" && writes === 1)
        return route.fulfill({ status: 503 });
      if (scanner === "USB" && writes === 1) {
        return route.fulfill({
          status: 409,
          json: {
            error: {
              code: "CONFLICT",
              message: "Stock changed. Review again.",
            },
          },
        });
      }
      return route.fulfill({
        status: 201,
        json: [{ id: "txn-1" }, { id: "txn-2" }],
      });
    });
    await page.goto("/");
    await page.getByRole("button", { name: "Issue", exact: true }).click();
    if (scanner === "camera") {
      await page.evaluate(
        (qr) => {
          const canvas = document.createElement("canvas");
          const scale = 12;
          canvas.width = canvas.height = qr.length * scale;
          const context = canvas.getContext("2d")!;
          function draw() {
            context.fillStyle = "white";
            context.fillRect(0, 0, canvas.width, canvas.height);
            context.fillStyle = "black";
            qr.forEach((row, y) =>
              [...row].forEach((pixel, x) => {
                if (pixel === "1")
                  context.fillRect(x * scale, y * scale, scale, scale);
              }),
            );
            requestAnimationFrame(draw);
          }
          draw();
          Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
            value: async () => canvas.captureStream(10),
          });
        },
        [
          "00000000000000000000000000000",
          "00000000000000000000000000000",
          "00000000000000000000000000000",
          "00000000000000000000000000000",
          "00001111111001011011111110000",
          "00001000001011010010000010000",
          "00001011101011001010111010000",
          "00001011101001010010111010000",
          "00001011101010001010111010000",
          "00001000001010011010000010000",
          "00001111111010101011111110000",
          "00000000000011111000000000000",
          "00001101001101100011101100000",
          "00001001010011000010010000000",
          "00001100011100001100001100000",
          "00001101100100110000010000000",
          "00000011011101101010101100000",
          "00000000000010110001110010000",
          "00001111111011100101011010000",
          "00001000001001011101110000000",
          "00001011101001010011101110000",
          "00001011101010110000011110000",
          "00001011101001001000100010000",
          "00001000001011000110101010000",
          "00001111111011011000111000000",
          "00000000000000000000000000000",
          "00000000000000000000000000000",
          "00000000000000000000000000000",
          "00000000000000000000000000000",
        ],
      );
      await page
        .locator("#inventory-content")
        .getByRole("button", { name: "Scan with camera" })
        .click();
      await expect(page.getByRole("dialog")).toBeHidden();
    } else {
      await page.getByLabel("Search by item, SKU or barcode").fill("G-1");
      await page.getByLabel("Search by item, SKU or barcode").press("Enter");
    }
    await expect(page.getByLabel("Destination or purpose")).toBeFocused();
    await page.getByLabel("Destination or purpose").fill("Treatment room");
    await page.getByLabel("Quantity").fill("5");
    await page.getByLabel("Authorized receiver name").fill("Clinic Nurse");
    if (scanner === "USB") {
      await page
        .getByRole("button", { name: "Dashboard", exact: true })
        .click();
      await page.getByRole("button", { name: "Issue", exact: true }).click();
      const checked = page.waitForRequest("**/api/v1/items/gloves");
      await page.getByRole("button", { name: "Resume draft" }).click();
      await checked;
      await expect(page.getByLabel("Destination or purpose")).toHaveValue(
        "Treatment room",
      );
      await expect(page.getByLabel("Authorized receiver name")).toHaveValue(
        "Clinic Nurse",
      );
    }
    await expect(
      page.getByText("Earliest expiry first: MAR (3), JUL (2)"),
    ).toBeVisible();
    const review = page.getByRole("button", { name: "Review issue" });
    await review.press("Enter");
    const reviewRegion = page.getByRole("region", { name: "Review issue" });
    await expect(reviewRegion).toBeFocused();
    await reviewRegion
      .getByRole("button", { name: "Back to issue" })
      .press("Enter");
    await expect(review).toBeFocused();
    await review.press("Enter");
    await expect(
      page.getByRole("cell", { name: "MAR", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("cell", { name: "JUL", exact: true }),
    ).toBeVisible();
    expect(writes).toBe(0);
    await expect(page.getByText("Total to issue")).toContainText("5 box");
    const confirm = page.getByRole("button", { name: "Confirm issue" });
    await confirm.press("Enter");
    if (scanner === "USB") {
      await expect(page.getByRole("alert")).toContainText("Stock changed.");
      await expect(review).toBeFocused();
      await review.press("Enter");
      await expect(reviewRegion).toBeFocused();
      await confirm.press("Enter");
    } else {
      await page.getByRole("button", { name: "Retry confirmation" }).click();
    }
    await expect(page.getByRole("status")).toContainText("Issued 5 box");
    await expect(
      page.getByRole("group", { name: "Issued 5 box." }),
    ).toBeFocused();
    await expect(
      page.getByRole("button", { name: "View transaction 1" }),
    ).toBeVisible();
    expect(writes).toBe(2);
    expect(confirmationIds[0]).toMatch(/^[a-f0-9-]{36}$/i);
    if (scanner === "USB")
      expect(confirmationIds[1]).not.toBe(confirmationIds[0]);
    else expect(confirmationIds[1]).toBe(confirmationIds[0]);
  });
}
