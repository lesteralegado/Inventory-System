import pg from "pg";
import { createApp } from "./app.js";

const { DATABASE_URL, PORT, SESSION_SECRET, NODE_ENV } = process.env;
if (!DATABASE_URL) throw new Error("DATABASE_URL is required");
if (!SESSION_SECRET || SESSION_SECRET.length < 64)
  throw new Error("SESSION_SECRET must be at least 64 characters");
const port = Number(PORT);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be an integer from 1 to 65535");
}
const database = new pg.Pool({
  connectionString: DATABASE_URL,
  options: "-c role=inventory_app",
  connectionTimeoutMillis: 2000,
  query_timeout: 2000,
});
database.on("error", () => console.error("Idle database connection failed"));
createApp({
  auth: {
    database,
    secret: SESSION_SECRET,
    secure: NODE_ENV !== "development",
  },
  async checkDatabase() {
    await database.query("SELECT 1");
    return true;
  },
}).listen(port, "127.0.0.1");
