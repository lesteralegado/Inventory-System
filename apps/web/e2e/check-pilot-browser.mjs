import assert from "node:assert/strict";
import console from "node:console";
import { performance } from "node:perf_hooks";
import process from "node:process";
import { chromium } from "@playwright/test";

const { PERF_ORIGIN: origin, PERF_PASSWORD: password } = process.env;
assert(/^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/.test(origin ?? ""));
assert(password, "Set the isolated fixture password");

const browser = await chromium.launch();
try {
  const context = await browser.newContext({
    viewport: { width: 360, height: 800 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: "block",
    extraHTTPHeaders: { "X-Forwarded-Proto": "https" },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  await page.goto(origin);
  await page
    .getByLabel("Email", { exact: true })
    .fill("performance@example.test");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  const stock = page
    .getByRole("navigation", { name: "Inventory" })
    .getByRole("button", { name: "Stock", exact: true });
  await stock.waitFor();

  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 150,
    downloadThroughput: 200_000,
    uploadThroughput: 93_750,
    connectionType: "cellular4g",
  });

  const stockStart = performance.now();
  await stock.click();
  const item = page.getByRole("button", {
    name: "Fixture item 00001",
    exact: true,
  });
  await item.waitFor();
  const stockMs = Math.round(performance.now() - stockStart);
  console.log(`First Stock view on emulated 4G took ${stockMs} ms.`);
  assert(stockMs < 2000, "Stock view exceeded two seconds");

  const issueStart = performance.now();
  await item.click();
  await page.getByRole("button", { name: "Issue this item" }).click();
  await page.getByLabel("Destination or purpose").fill("Pilot fixture");
  await page.getByLabel("Quantity").fill("1");
  await page.getByRole("button", { name: "Review issue" }).click();
  await page.getByRole("button", { name: "Confirm issue" }).click();
  await page.getByText("Issued 1 piece", { exact: false }).waitFor();
  const issueMs = Math.round(performance.now() - issueStart);
  console.log(`Browser issue workflow on emulated 4G took ${issueMs} ms.`);
  assert(issueMs < 30_000, "Browser issue workflow exceeded 30 seconds");
} finally {
  await browser.close();
}
