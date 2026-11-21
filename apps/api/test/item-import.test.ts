import { hash } from "@node-rs/argon2";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";

const databaseUrl = process.env.TEST_DATABASE_URL;
describe.skipIf(!databaseUrl)("item catalog import", () => {
  const schema = "import_test_" + randomUUID().replaceAll("-", "");
  const database = new pg.Pool({
    connectionString: databaseUrl,
    options: "-c search_path=" + schema,
  });
  const applicationDatabase = new pg.Pool({
    connectionString: databaseUrl,
    options: "-c search_path=" + schema + " -c role=inventory_app",
  });
  const app = createApp({
    checkDatabase: async () => true,
    auth: {
      database: applicationDatabase,
      secret: randomUUID(),
      secure: false,
    },
  });
  const password = "fixture-password-only";
  beforeAll(async () => {
    await database.query(`CREATE SCHEMA "${schema}"`);
    for (const migration of [
      "0000_user_lifecycle",
      "0001_item_catalog",
      "0002_receiving",
      "0003_operational_stock",
    ]) {
      await database.query(
        await readFile(
          new URL(`../drizzle/${migration}.sql`, import.meta.url),
          "utf8",
        ),
      );
    }
    await database.query(
      "INSERT INTO users (full_name,email,password_hash,role,privacy_acknowledged_at) VALUES ('Import manager','import@example.test',$1,'MANAGER',now()), ('Clinic viewer','import-viewer@example.test',$1,'VIEWER',now())",
      [await hash(password)],
    );
  });
  afterAll(async () => {
    await applicationDatabase.end();
    try {
      await database.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    } finally {
      await database.end();
    }
  });

  it("restricts the template and rejects oversized or non-CSV uploads", async () => {
    const viewer = request.agent(app);
    await viewer
      .post("/api/v1/auth/login")
      .send({ email: "import-viewer@example.test", password })
      .expect(200);
    await viewer.get("/api/v1/import/items/template").expect(403);

    const manager = request.agent(app);
    const login = await manager
      .post("/api/v1/auth/login")
      .send({ email: "import@example.test", password })
      .expect(200);
    const csrf = (login.headers["set-cookie"] as unknown as string[])
      .find((cookie) => cookie.startsWith("csrf="))!
      .split(";")[0]!
      .slice(5);
    const upload = () =>
      manager.post("/api/v1/import/items/preview").set("X-CSRF-Token", csrf);
    await upload()
      .attach("file", Buffer.from('{"wrong":true}'), "items.csv")
      .expect(400);
    await upload()
      .attach("file", Buffer.alloc(5_000_001, 65), "items.csv")
      .expect(413);
  });

  it("previews 50 valid and two invalid rows, requires exclusion, and rolls back on a new conflict", async () => {
    const agent = request.agent(app);
    const login = await agent
      .post("/api/v1/auth/login")
      .send({ email: "import@example.test", password })
      .expect(200);
    const csrf = (login.headers["set-cookie"] as unknown as string[])
      .find((cookie) => cookie.startsWith("csrf="))!
      .split(";")[0]!
      .slice(5);
    const route = "/api/v1/import/items";
    const template = await agent.get(route + "/template").expect(200);
    const templateHeader = Buffer.isBuffer(template.body)
      ? template.body.toString("utf8").trim()
      : template.text.trim();
    const valid = Array.from(
      { length: 50 },
      (_, index) =>
        `SKU-${index},,Item ${index},,Medicines,piece,2,,true,false,`,
    );
    valid[0] =
      'SKU-0,,"Gloves, size ""small""",,Medicines,piece,2,,true,false,"First line\nSecond line"';
    await agent
      .post(route + "/preview")
      .set("X-CSRF-Token", csrf)
      .attach(
        "file",
        Buffer.from([`"${templateHeader}"`, valid[0]].join("\n")),
        "items.csv",
      )
      .expect(400);
    await agent
      .post(route + "/preview")
      .set("X-CSRF-Token", csrf)
      .attach(
        "file",
        Buffer.from([templateHeader, '"unclosed'].join("\n")),
        "items.csv",
      )
      .expect(400);
    const preview = await agent
      .post(route + "/preview")
      .set("X-CSRF-Token", csrf)
      .attach(
        "file",
        Buffer.from(
          [
            templateHeader,
            ...valid,
            "INVALID-1,,Bad unit,,Unknown,wrong,2,,true,false,",
            "INVALID-2,,Bad category,,Unknown,piece,2,,true,false,",
          ].join("\n"),
        ),
        "items.csv",
      )
      .expect(200);
    expect(preview.body.valid_rows).toHaveLength(50);
    expect(preview.body.valid_rows[0]).toEqual({
      row: 2,
      sku: "SKU-0",
      name: 'Gloves, size "small"',
    });
    expect(preview.body.errors).toEqual([
      expect.objectContaining({ row: 53, field: "unit" }),
      expect.objectContaining({ row: 53, field: "category" }),
      expect.objectContaining({ row: 54, field: "category" }),
    ]);
    const commit = () =>
      agent
        .post(route + "/" + preview.body.import_id + "/commit")
        .set("X-CSRF-Token", csrf);
    await commit().send({ exclude_invalid: false }).expect(400);
    await database.query(
      "INSERT INTO items (sku,name,category_id,unit) SELECT 'sku-49','Concurrent item',id,'piece' FROM categories WHERE name='Medicines'",
    );
    await commit().send({ exclude_invalid: true }).expect(409);
    const items = await agent.get("/api/v1/items?page_size=100").expect(200);
    expect(items.body.data.map((item: { sku: string }) => item.sku)).toEqual([
      "sku-49",
    ]);
    await database.query("UPDATE items SET sku='OTHER' WHERE sku='sku-49'");
    await commit().send({ exclude_invalid: true }).expect(200);
    await commit().send({ exclude_invalid: true }).expect(404);
    const imported = await agent.get("/api/v1/items?page_size=100").expect(200);
    expect(imported.body.meta.total).toBe(51);
    const audit = await database.query(
      "SELECT after_data FROM audit_log WHERE action='IMPORT' AND entity_id=$1",
      [preview.body.import_id],
    );
    expect(audit.rows).toEqual([{ after_data: { imported: 50, excluded: 2 } }]);
  });
});
