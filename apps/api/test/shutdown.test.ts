import { hash } from "@node-rs/argon2";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { describe, expect, it } from "vitest";
import { initializeTestSchema } from "./postgres-fixtures.js";

const databaseUrl = process.env.TEST_DATABASE_URL;

async function reserveLoopbackPort() {
  const listener = createServer().listen(0, "127.0.0.1");
  await once(listener, "listening");
  const address = listener.address();
  listener.close();
  await once(listener, "close");
  if (!address || typeof address === "string") throw new Error("Missing port");
  return address.port;
}

describe.skipIf(!databaseUrl || process.platform === "win32")(
  "production API shutdown",
  () => {
    it("finishes a Receipt already in flight, refuses new work and releases PostgreSQL", async () => {
      const schema = "shutdown_" + randomUUID().replaceAll("-", "");
      const database = new pg.Pool({
        connectionString: databaseUrl,
        options: "-c search_path=" + schema,
      });
      const runtimeUrl = new URL(databaseUrl!);
      runtimeUrl.searchParams.set("options", "-c search_path=" + schema);
      runtimeUrl.searchParams.set("application_name", schema);
      const sessionSecret = randomUUID() + randomUUID();

      async function startApi() {
        const port = await reserveLoopbackPort();
        const origin = "http://127.0.0.1:" + port;
        const child = spawn(
          process.execPath,
          [fileURLToPath(new URL("../dist/server.js", import.meta.url))],
          {
            env: {
              APP_URL: origin,
              DATABASE_URL: runtimeUrl.toString(),
              NODE_ENV: "production",
              PORT: String(port),
              SESSION_SECRET: sessionSecret,
            },
            stdio: "ignore",
          },
        );
        const exit = new Promise((resolve) => {
          child.once("exit", (code, signal) => resolve({ code, signal }));
        });
        const api = (path: string, init?: RequestInit) =>
          fetch(origin + "/api/v1" + path, {
            signal: AbortSignal.timeout(5000),
            ...init,
          });

        async function close() {
          child.kill("SIGKILL");
          await exit;
        }

        try {
          await expect
            .poll(
              () =>
                api("/health")
                  .then((res) => res.status)
                  .catch(() => 0),
              {
                interval: 20,
                timeout: 3000,
              },
            )
            .toBe(200);
        } catch (error) {
          await close();
          throw error;
        }

        return { api, child, close, exit };
      }

      try {
        const journal: { entries: { tag: string }[] } = JSON.parse(
          await readFile(
            new URL("../drizzle/meta/_journal.json", import.meta.url),
            "utf8",
          ),
        );
        await initializeTestSchema(
          database,
          schema,
          journal.entries.map(({ tag }) => tag),
        );
        const email = "shutdown@example.test";
        const password = randomUUID();
        await database.query(
          "INSERT INTO settings (id, clinic_name, dpo_name, dpo_email) VALUES (1, 'Test clinic', 'Clinic DPO', 'dpo@example.test')",
        );
        await database.query(
          "INSERT INTO users (full_name, email, password_hash, role, privacy_acknowledged_at) VALUES ('Receiving clerk', $1, $2, 'STAFF', now())",
          [email, await hash(password)],
        );
        const {
          rows: [item],
        } = await database.query<{ id: string }>(
          "INSERT INTO items (sku, name, category_id, unit, has_expiry) SELECT 'DRAIN', 'Gauze', id, 'piece', false FROM categories WHERE name = 'Medicines' RETURNING id",
        );

        const first = await startApi();
        let receipt: {
          id: string;
          lines: { batch_id: string; transaction_id: string }[];
        };
        const payload = JSON.stringify({
          confirmation_id: randomUUID(),
          lines: [
            {
              item_id: item!.id,
              batch_number: "DRAIN-01",
              quantity: 3,
              unit_cost_centavos: 100,
            },
          ],
        });
        const secureHeaders = {
          "content-type": "application/json",
          "x-forwarded-proto": "https",
        };
        let sessionHeaders: HeadersInit;
        try {
          const login = await first.api("/auth/login", {
            method: "POST",
            headers: secureHeaders,
            body: JSON.stringify({ email, password }),
          });
          expect(login.status).toBe(200);
          const cookies = login.headers
            .getSetCookie()
            .map((cookie) => cookie.split(";", 1)[0] ?? "");
          const session = cookies.find((cookie) => cookie.startsWith("sid="));
          const csrf = cookies.find((cookie) => cookie.startsWith("csrf="));
          expect(Boolean(session && csrf)).toBe(true);
          await login.body?.cancel();
          sessionHeaders = {
            ...secureHeaders,
            cookie: session + "; " + csrf,
            "x-csrf-token": csrf!.slice("csrf=".length),
          };

          const lock = await database.connect();
          let pendingReceipt: Promise<Response | undefined>;
          let signalAt: number;
          try {
            await lock.query("BEGIN");
            const {
              rows: [holder],
            } = await lock.query<{ pid: number }>(
              "SELECT pg_backend_pid() AS pid FROM items WHERE id = $1 FOR UPDATE",
              [item!.id],
            );
            pendingReceipt = first
              .api("/receipts", {
                method: "POST",
                headers: sessionHeaders,
                body: payload,
              })
              .catch(() => undefined);
            await expect
              .poll(
                async () => {
                  const {
                    rows: [blocked],
                  } = await database.query<{ waiting: boolean }>(
                    "SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE application_name = $1 AND $2 = ANY(pg_blocking_pids(pid))) AS waiting",
                    [schema, holder!.pid],
                  );
                  return blocked?.waiting;
                },
                { interval: 20, timeout: 1200 },
              )
              .toBe(true);
            signalAt = performance.now();
            expect(first.child.kill("SIGTERM")).toBe(true);
            await expect
              .poll(
                () =>
                  first
                    .api("/health", { headers: { connection: "close" } })
                    .then(async (res) => {
                      await res.body?.cancel();
                      return false;
                    })
                    .catch(() => true),
                { interval: 20, timeout: 800 },
              )
              .toBe(true);
          } finally {
            try {
              await lock.query("ROLLBACK");
            } finally {
              lock.release();
            }
          }
          const response = await pendingReceipt;
          expect(response?.status, "the in-flight Receipt HTTP response").toBe(
            201,
          );
          receipt = await response!.json();
          await expect(first.exit).resolves.toEqual({ code: 0, signal: null });
          expect(performance.now() - signalAt).toBeLessThan(5000);
          const {
            rows: [connections],
          } = await database.query<{ count: number }>(
            "SELECT count(*)::int AS count FROM pg_stat_activity WHERE application_name = $1",
            [schema],
          );
          expect(connections?.count).toBe(0);
        } finally {
          await first.close();
        }

        const restarted = await startApi();
        try {
          const retry = await restarted.api("/receipts", {
            method: "POST",
            headers: sessionHeaders,
            body: payload,
          });
          expect(retry.status).toBe(201);
          expect(await retry.json()).toEqual(receipt);

          const line = receipt.lines[0]!;
          const history = await restarted.api(
            "/transactions?batch_id=" + line.batch_id,
            { headers: sessionHeaders },
          );
          expect(history.status).toBe(200);
          expect((await history.json()).data).toMatchObject([
            { id: line.transaction_id, txn_type: "RECEIVE", qty_change: 3 },
          ]);
          const stock = await restarted.api("/stock?q=DRAIN", {
            headers: sessionHeaders,
          });
          expect(stock.status).toBe(200);
          expect((await stock.json()).data).toMatchObject([
            { item_id: item!.id, on_hand: 3 },
          ]);
        } finally {
          await restarted.close();
        }
      } finally {
        try {
          await database.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
        } finally {
          await database.end();
        }
      }
    }, 12000);
  },
);
