import { defineConfig } from "drizzle-kit";

if (!process.env.DATABASE_URL) process.loadEnvFile("../../.env");
const url = process.env.DATABASE_URL;
if (!url) throw new Error("Provide DATABASE_URL");

export default defineConfig({
  dialect: "postgresql",
  out: "./drizzle",
  dbCredentials: { url },
});
