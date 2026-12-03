import { hash } from "@node-rs/argon2";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import type { Server } from "node:http";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { createApp } from "../src/app.js";
import { initializeTestSchema } from "./postgres-fixtures.js";

export async function withReceiptBrowserFixture(
  databaseUrl: string,
  run: (fixture: {
    origin: string;
    email: string;
    password: string;
  }) => Promise<void>,
) {
  const schema = "receipt_browser_" + randomUUID().replaceAll("-", "");
  const database = new pg.Pool({
    connectionString: databaseUrl,
    options: "-c search_path=" + schema,
  });
  const applicationDatabase = new pg.Pool({
    connectionString: databaseUrl,
    options: "-c search_path=" + schema + " -c role=inventory_app",
  });
  let server: Server | undefined;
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
    const email = "receipt-browser@example.test";
    const password = randomUUID();
    await database.query(
      "INSERT INTO settings (id, clinic_name, dpo_name, dpo_email) VALUES (1, 'Test clinic', 'Clinic DPO', 'dpo@example.test')",
    );
    await database.query(
      "INSERT INTO users (full_name,email,password_hash,role,privacy_acknowledged_at) VALUES ('Receiving clerk',$1,$2,'STAFF',now())",
      [email, await hash(password)],
    );
    await database.query(
      "INSERT INTO items (sku,name,category_id,unit,has_expiry) SELECT 'GZ','Gauze',id,'piece',false FROM categories WHERE name='Medicines'",
    );
    server = createApp({
      auth: {
        database: applicationDatabase,
        secret: randomUUID(),
        secure: false,
      },
      webRoot: fileURLToPath(new URL("../../web/dist/", import.meta.url)),
      checkDatabase: async () => {
        await applicationDatabase.query("SELECT 1");
        return true;
      },
    }).listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Missing fixture port");
    const origin = "http://127.0.0.1:" + address.port;
    const previousOrigin = process.env.APP_URL;
    process.env.APP_URL = origin;
    try {
      await run({ origin, email, password });
    } finally {
      if (previousOrigin === undefined) delete process.env.APP_URL;
      else process.env.APP_URL = previousOrigin;
    }
  } finally {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    await applicationDatabase.end();
    try {
      await database.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    } finally {
      await database.end();
    }
  }
}
