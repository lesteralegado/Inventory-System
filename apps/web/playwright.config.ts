import { defineConfig } from "@playwright/test";

export default defineConfig({
  testIgnore: "**/offline.pw.ts",
  testMatch: "**/*.pw.ts",
  use: { baseURL: "http://127.0.0.1:5174" },
  webServer: {
    command: "pnpm exec vite --host 127.0.0.1 --port 5174 --strictPort",
    url: "http://127.0.0.1:5174",
  },
});
