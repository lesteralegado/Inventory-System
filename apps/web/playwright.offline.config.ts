import { defineConfig } from "@playwright/test";
export default defineConfig({
  testMatch: "**/offline.pw.ts",
  timeout: 45000,
  use: { baseURL: "http://127.0.0.1:4174" },
  webServer: {
    command:
      "pnpm build && pnpm exec vite preview --host 127.0.0.1 --port 4174 --strictPort",
    url: "http://127.0.0.1:4174",
    timeout: 60000,
  },
});
