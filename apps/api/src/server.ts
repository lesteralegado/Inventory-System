import { createServer } from "node:http";
import pg from "pg";
import { fileURLToPath } from "node:url";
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
  async onConnect(client) {
    await client.query("SET ROLE inventory_app");
  },
  connectionTimeoutMillis: 2000,
  query_timeout: 2000,
});
database.on("error", () => console.error("Idle database connection failed"));
const app = createApp({
  secureTransport: NODE_ENV !== "development",
  ...(NODE_ENV === "production" && {
    webRoot: fileURLToPath(new URL("../../web/dist", import.meta.url)),
  }),
  trustProxy: process.env.RENDER === "true" ? 1 : "loopback",
  auth: {
    database,
    secret: SESSION_SECRET,
    secure: NODE_ENV !== "development",
  },
  async checkDatabase() {
    await database.query("SELECT 1");
    return true;
  },
});

let stopping = false;
const server = createServer((request, response) => {
  if (stopping) {
    response.writeHead(503, {
      Connection: "close",
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    });
    response.end(
      '{"error":{"code":"SERVICE_UNAVAILABLE","message":"Service is restarting"}}',
    );
    return;
  }
  app(request, response);
}).listen(port, NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1");

function stop() {
  if (stopping) return;
  stopping = true;

  // Leave time before the platform's default 30-second force stop.
  const deadline = setTimeout(() => {
    console.error("API shutdown timed out");
    process.exit(1);
  }, 25_000);
  server.close((serverError) => {
    void database.end().then(
      () => {
        clearTimeout(deadline);
        if (serverError) {
          console.error("Unable to close API listener");
          process.exitCode = 1;
        }
      },
      () => {
        console.error("Unable to close database connections");
        process.exit(1);
      },
    );
  });
}

process.on("SIGTERM", stop);
process.on("SIGINT", stop);
