import { defineConfig } from "@playwright/test";

export default defineConfig({
  testMatch: "**/receipt-retry.e2e.ts",
  use: { serviceWorkers: "block" },
});
