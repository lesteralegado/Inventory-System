import { hash } from "@node-rs/argon2";
import { randomUUID } from "node:crypto";
import pg from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { initializeTestSchema } from "./postgres-fixtures.js";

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
  const testApp = (pool = applicationDatabase) =>
    createApp({
      checkDatabase: async () => true,
      auth: {
        database: pool,
        secret: randomUUID(),
        secure: false,
      },
    });
  const app = testApp();
  const password = "fixture-password-only";
  beforeAll(async () => {
    await initializeTestSchema(database, schema, [
      "0000_user_lifecycle",
      "0001_item_catalog",
      "0002_receiving",
      "0003_operational_stock",
      "0004_stock_approvals",
      "0005_transaction_reversals",
      "0006_login_history",
      "0007_receipt_confirmations",
      "0008_aggregate_batch_stock_before_join",
    ]);
    await database.query(
      "INSERT INTO users (full_name,email,password_hash,role,privacy_acknowledged_at) VALUES ('Import manager','import@example.test',$1,'MANAGER',now()), ('Clinic viewer','import-viewer@example.test',$1,'VIEWER',now()), ('Clinic staff','issue-staff@example.test',$1,'STAFF',now())",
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

  it(
    "reserves capacity for other requests while an export cursor waits",
    { timeout: 20_000 },
    async () => {
      const interactiveQueryTimeoutMs = 3_000;
      const exportPool = new pg.Pool({
        connectionString: databaseUrl,
        options: "-c search_path=" + schema + " -c role=inventory_app",
        application_name: schema,
        max: 2,
        query_timeout: interactiveQueryTimeoutMs,
      });
      const agent = request.agent(testApp(exportPool));
      const endpoint = "/api/v1/export/transactions.csv";
      const lock = await database.connect();
      let exportResponse: Promise<number> | undefined;
      const exportAudits = async () =>
        (
          await database.query(
            "SELECT count(*)::int AS count FROM audit_log WHERE action='EXPORT' AND entity_id='transactions'",
          )
        ).rows[0].count;
      try {
        await agent
          .post("/api/v1/auth/login")
          .send({ email: "import@example.test", password })
          .expect(200);
        const auditCount = await exportAudits();
        await lock.query("BEGIN");
        try {
          await lock.query("LOCK TABLE transactions IN ACCESS EXCLUSIVE MODE");
          exportResponse = agent.get(endpoint).then(
            ({ status }) => status,
            () => 0,
          );
          await vi.waitFor(async () => {
            const waiting = await database.query(
              "SELECT 1 FROM pg_stat_activity WHERE application_name=$1 AND wait_event_type='Lock'",
              [schema],
            );
            expect(waiting.rowCount).toBe(1);
          });
          expect(await exportAudits()).toBe(auditCount);
          await agent
            .head(endpoint)
            .expect(200)
            .expect("Content-Type", /text\/csv/);
          await agent
            .get(endpoint)
            .timeout({ deadline: 2000 })
            .expect(429)
            .expect(({ body }) => expect(body.error.code).toBe("RATE_LIMITED"));
          await agent
            .get("/api/v1/export/stock.csv")
            .timeout({ deadline: 2000 })
            .expect(429)
            .expect(({ body }) => expect(body.error.code).toBe("RATE_LIMITED"));
          await agent.get("/api/v1/auth/me").expect(200);
          // The cursor has a separate deadline from ordinary interactive queries.
          await lock.query("SELECT pg_sleep($1)", [
            (interactiveQueryTimeoutMs + 100) / 1_000,
          ]);
        } finally {
          await lock.query("ROLLBACK");
        }
        expect(await exportResponse).toBe(200);
        expect(await exportAudits()).toBe(auditCount + 1);
      } finally {
        lock.release();
        await exportResponse;
        await exportPool.end();
      }
    },
  );

  it("restricts the template and rejects oversized or non-CSV uploads", async () => {
    const importApp = testApp();
    const denied = [];
    for (const email of [
      "import-viewer@example.test",
      "issue-staff@example.test",
    ]) {
      const agent = request.agent(importApp);
      const login = await agent
        .post("/api/v1/auth/login")
        .send({ email, password })
        .expect(200);
      const csrf = (login.headers["set-cookie"] as unknown as string[])
        .find((cookie) => cookie.startsWith("csrf="))!
        .split(";")[0]!
        .slice(5);
      denied.push({ agent, csrf });
    }
    const manager = request.agent(importApp);
    const login = await manager
      .post("/api/v1/auth/login")
      .send({ email: "import@example.test", password })
      .expect(200);
    const csrf = (login.headers["set-cookie"] as unknown as string[])
      .find((cookie) => cookie.startsWith("csrf="))!
      .split(";")[0]!
      .slice(5);
    for (const path of [
      "/api/v1/import/items",
      "/api/v1/import/opening-stock",
    ]) {
      for (const { agent, csrf: deniedToken } of denied) {
        await agent.get(path + "/template").expect(403);
        await agent
          .post(path + "/preview")
          .set("X-CSRF-Token", deniedToken)
          .expect(403);
        await agent
          .post(path + "/" + randomUUID() + "/commit")
          .set("X-CSRF-Token", deniedToken)
          .send({ exclude_invalid: false })
          .expect(403);
      }
      const template = await manager.get(path + "/template").expect(200);
      const headings = Buffer.isBuffer(template.body)
        ? template.body.toString("utf8").trim()
        : template.text.trim();
      const upload = () =>
        manager.post(path + "/preview").set("X-CSRF-Token", csrf);
      await upload()
        .attach("file", Buffer.from('{"wrong":true}'), "items.csv")
        .expect(400);
      await upload()
        .field("unexpected", "value")
        .attach("file", Buffer.from(headings + "\r\n,\r\n"), "items.csv")
        .expect(400);
      await upload()
        .attach("file", Buffer.alloc(5_000_001, 65), "items.csv")
        .expect(413);
    }
  });

  it("allows stock reads for staff and rejects unknown stock filters", async () => {
    const staff = request.agent(testApp());
    await staff
      .post("/api/v1/auth/login")
      .send({ email: "issue-staff@example.test", password })
      .expect(200);
    for (const path of ["stock", "stock/batches", "alerts"]) {
      await staff
        .get("/api/v1/" + path)
        .query({ page: 1 })
        .expect(200);
      const invalid = await staff
        .get("/api/v1/" + path)
        .query({ unknown_filter: "value" })
        .expect(400);
      expect(invalid.body.error.code).toBe("VALIDATION_ERROR");
    }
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
  it("imports historical opening balances with receipt costing and rolls back a stale preview", async () => {
    const agent = request.agent(app);
    const login = await agent
      .post("/api/v1/auth/login")
      .send({ email: "import@example.test", password })
      .expect(200);
    const csrf = (login.headers["set-cookie"] as unknown as string[])
      .find((cookie) => cookie.startsWith("csrf="))!
      .split(";")[0]!
      .slice(5);
    const {
      rows: [item],
    } = await database.query(
      "INSERT INTO items (sku,name,category_id,unit) SELECT 'OPEN-01','Opening fixture',id,'piece' FROM categories WHERE name='Medicines' RETURNING id",
    );
    const path = "/api/v1/import/opening-stock";
    const preview = (...rows: string[]) =>
      agent
        .post(path + "/preview")
        .set("X-CSRF-Token", csrf)
        .attach(
          "file",
          Buffer.from(
            [
              "sku,batch_number,expiry_date,quantity,unit_cost_centavos",
              ...rows,
            ].join("\n"),
          ),
          "opening.csv",
        );
    const commit = (id: string) =>
      agent
        .post(path + "/" + id + "/commit")
        .set("X-CSRF-Token", csrf)
        .send({ exclude_invalid: false });
    const ordinary = await agent
      .post("/api/v1/receipts")
      .set("X-CSRF-Token", csrf)
      .send({
        lines: [
          {
            item_id: item!.id,
            batch_number: "OLD",
            expiry_date: "2020-01-01",
            quantity: 2,
            unit_cost_centavos: 100,
          },
        ],
      })
      .expect(400);
    expect(ordinary.body.error.message).toMatch(/past/i);

    const initial = await preview(
      "open-01,OLD,2020-01-01,2,100",
      "OPEN-01,old,2020-01-01,3,200",
    ).expect(200);
    expect(initial.body.errors).toEqual([]);
    const committed = await commit(initial.body.import_id).expect(200);
    expect(committed.body.imported).toBe(2);
    const receipt = await agent
      .get("/api/v1/receipts/" + committed.body.receipt_ids[0])
      .expect(200);
    expect(receipt.body.lines).toHaveLength(2);
    const batch = await agent
      .get("/api/v1/items/" + item!.id + "/batches")
      .expect(200);
    expect(batch.body).toEqual([
      expect.objectContaining({
        on_hand: 5,
        weighted_average_cost_centavos: 160,
      }),
    ]);
    const detail = await agent.get("/api/v1/items/" + item!.id).expect(200);
    expect(detail.body.on_hand).toBe(5);
    const stock = await agent.get("/api/v1/stock?q=OPEN-01").expect(200);
    expect(stock.body.data).toEqual([
      expect.objectContaining({ on_hand: 5, batch_count: 1 }),
    ]);
    const alerts = await agent
      .get("/api/v1/alerts?type=EXPIRED_WITH_STOCK")
      .expect(200);
    expect(alerts.body.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          item_id: item!.id,
          batch_number: "OLD",
          on_hand: 5,
        }),
      ]),
    );
    const { rows: movements } = await database.query(
      "SELECT txn_type,reason FROM transactions WHERE receipt_id=$1",
      [committed.body.receipt_ids[0]],
    );
    expect(movements).toEqual(
      Array(2).fill({ txn_type: "RECEIVE", reason: "Opening balance" }),
    );
    const { rows: audit } = await database.query(
      "SELECT action FROM audit_log WHERE entity_id=$1",
      [initial.body.import_id],
    );
    expect(audit).toEqual([{ action: "IMPORT" }]);

    const stale = await preview(
      ...Array<string>(50).fill("OPEN-01,FIRST,2030-01-01,1,100"),
      "OPEN-01,CONFLICT,2030-01-01,1,100",
    ).expect(200);
    await agent
      .post("/api/v1/receipts")
      .set("X-CSRF-Token", csrf)
      .send({
        lines: [
          {
            item_id: item!.id,
            batch_number: "CONFLICT",
            expiry_date: "2099-01-01",
            quantity: 1,
            unit_cost_centavos: 100,
          },
        ],
      })
      .expect(201);
    await commit(stale.body.import_id).expect(409);
    const after = await agent
      .get("/api/v1/items/" + item!.id + "/batches")
      .expect(200);
    expect(
      after.body.map((row: { batch_number: string }) => row.batch_number),
    ).toEqual(["OLD", "CONFLICT"]);

    const reviewed = await preview(
      ...Array<string>(51).fill("OPEN-01,NEW,2030-01-01,1,100"),
      "MISSING,BAD,,0,-1",
    ).expect(200);
    expect(
      reviewed.body.errors.map((error: { field: string }) => error.field),
    ).toEqual(
      expect.arrayContaining(["sku", "quantity", "unit_cost_centavos"]),
    );
    await commit(reviewed.body.import_id).expect(400);
    const success = await agent
      .post(path + "/" + reviewed.body.import_id + "/commit")
      .set("X-CSRF-Token", csrf)
      .send({ exclude_invalid: true })
      .expect(200);
    expect(success.body.imported).toBe(51);
    expect(success.body.receipt_ids).toHaveLength(2);
    const receipts = await Promise.all(
      (success.body.receipt_ids as string[]).map((id) =>
        agent.get("/api/v1/receipts/" + id).expect(200),
      ),
    );
    expect(receipts.map(({ body }) => body.lines.length)).toEqual([50, 1]);
  });
  it("issues an atomic FEFO split and serializes competing issues", async () => {
    const agent = request.agent(app);
    const login = await agent
      .post("/api/v1/auth/login")
      .send({ email: "import@example.test", password })
      .expect(200);
    const csrf = (login.headers["set-cookie"] as unknown as string[])
      .find((cookie) => cookie.startsWith("csrf="))!
      .split(";")[0]!
      .slice(5);
    const {
      rows: [item],
    } = await database.query(
      "INSERT INTO items (sku,name,category_id,unit,is_controlled) SELECT 'ISS-01','Controlled fixture',id,'piece',true FROM categories WHERE name='Medicines' RETURNING id",
    );
    const itemId: string = item!.id;
    await agent
      .post("/api/v1/receipts")
      .set("X-CSRF-Token", csrf)
      .send({
        lines: [
          {
            item_id: itemId,
            batch_number: "JUL",
            expiry_date: "2099-07-01",
            quantity: 15,
            unit_cost_centavos: 200,
          },
          {
            item_id: itemId,
            batch_number: "MAR",
            expiry_date: "2099-03-01",
            quantity: 20,
            unit_cost_centavos: 175,
          },
        ],
      })
      .expect(201);
    const suggestion = await agent
      .get("/api/v1/items/" + itemId + "/issue-suggestion?quantity=30")
      .expect(200);
    expect(
      suggestion.body.map(
        ({ batch_number, take }: { batch_number: string; take: number }) => [
          batch_number,
          take,
        ],
      ),
    ).toEqual([
      ["MAR", 20],
      ["JUL", 10],
    ]);
    const issue = (
      quantity: number,
      receiver?: string,
      expected?: { batch_id: string; take: number }[],
    ) =>
      agent
        .post("/api/v1/issues")
        .set("X-CSRF-Token", csrf)
        .send({
          destination: "Treatment room",
          expected_allocation: expected,
          lines: [{ item_id: itemId, quantity, authorized_receiver: receiver }],
        });
    const otherItem = await database.query<{ id: string }>(
      "INSERT INTO items (sku,name,category_id,unit) SELECT 'ISS-02','Other item',id,'piece' FROM categories WHERE name='Medicines' RETURNING id",
    );
    const otherReceipt = await agent
      .post("/api/v1/receipts")
      .set("X-CSRF-Token", csrf)
      .send({
        lines: [
          {
            item_id: otherItem.rows[0]!.id,
            batch_number: "OTHER",
            expiry_date: "2099-07-01",
            quantity: 2,
            unit_cost_centavos: 200,
          },
        ],
      })
      .expect(201);
    const issues = () => agent.post("/api/v1/issues").set("X-CSRF-Token", csrf);
    const scopedLine = {
      item_id: itemId,
      quantity: 1,
      authorized_receiver: "Clinic nurse",
    };
    const mismatched = await issues()
      .send({
        destination: "Treatment room",
        lines: [
          { ...scopedLine, batch_id: otherReceipt.body.lines[0].batch_id },
        ],
      })
      .expect(400);
    expect(mismatched.body.error.message).toBe("Choose a batch for this item");
    await issues()
      .send({
        destination: "Treatment room",
        lines: [{ ...scopedLine, patient_id: "synthetic-id" }],
      })
      .expect(400);
    await agent
      .get("/api/v1/items/" + otherItem.rows[0]!.id)
      .expect(200)
      .expect(({ body }) => expect(body.on_hand).toBe(2));

    const stale = await agent
      .post("/api/v1/issues")
      .set("X-CSRF-Token", csrf)
      .send({
        destination: "Treatment room",
        lines: [
          {
            item_id: itemId,
            quantity: 30,
            authorized_receiver: "Clinic nurse",
          },
        ],
        expected_allocation: suggestion.body
          .map(({ batch_id, take }: { batch_id: string; take: number }) => ({
            batch_id,
            take,
          }))
          .reverse(),
      })
      .expect(409);
    expect(stale.body.error.code).toBe("CONFLICT");
    await issue(30).expect(400);
    const shortage = await issue(36, "Clinic nurse").expect(409);
    expect(shortage.body.error).toMatchObject({
      code: "INSUFFICIENT_STOCK",
      details: { available: 35, requested: 36 },
    });
    await issue(30, "Clinic nurse").expect(400);
    const reviewed = suggestion.body.map(
      ({ batch_id, take }: { batch_id: string; take: number }) => ({
        batch_id,
        take,
      }),
    );
    const issued = await issue(30, "Clinic nurse", reviewed).expect(201);
    expect(
      issued.body.map(({ qty_change }: { qty_change: number }) => qty_change),
    ).toEqual([-20, -10]);
    const attempts = await Promise.all([
      issue(5, "Clinic nurse"),
      issue(5, "Clinic nurse"),
    ]);
    expect(attempts.map(({ status }) => status).sort()).toEqual([201, 409]);
    expect(attempts.find(({ status }) => status === 409)?.body.error.code).toBe(
      "INSUFFICIENT_STOCK",
    );
    const stock = await agent.get("/api/v1/items/" + itemId).expect(200);
    expect(stock.body.on_hand).toBe(0);
  });
  it("blocks staff from expired stock and stores a manager override reason", async () => {
    const manager = request.agent(app);
    const staff = request.agent(app);
    const login = async (agent: typeof manager, email: string) => {
      const response = await agent
        .post("/api/v1/auth/login")
        .send({ email, password })
        .expect(200);
      return (response.headers["set-cookie"] as unknown as string[])
        .find((cookie) => cookie.startsWith("csrf="))!
        .split(";")[0]!
        .slice(5);
    };
    const managerCsrf = await login(manager, "import@example.test");
    const staffCsrf = await login(staff, "issue-staff@example.test");
    const {
      rows: [item],
    } = await database.query(
      "INSERT INTO items (sku,name,category_id,unit) SELECT 'ISS-EXP','Expired fixture',id,'piece' FROM categories WHERE name='Medicines' RETURNING id",
    );
    const upload = await manager
      .post("/api/v1/import/opening-stock/preview")
      .set("X-CSRF-Token", managerCsrf)
      .attach(
        "file",
        Buffer.from(
          "sku,batch_number,expiry_date,quantity,unit_cost_centavos\nISS-EXP,OLD,2020-01-01,3,200",
        ),
        "opening.csv",
      )
      .expect(200);
    await manager
      .post("/api/v1/import/opening-stock/" + upload.body.import_id + "/commit")
      .set("X-CSRF-Token", managerCsrf)
      .send({ exclude_invalid: false })
      .expect(200);
    const itemId: string = item!.id;
    const batches = await manager
      .get("/api/v1/items/" + itemId + "/batches")
      .expect(200);
    const issue = (agent: typeof manager, csrf: string, reason?: string) =>
      agent
        .post("/api/v1/issues")
        .set("X-CSRF-Token", csrf)
        .send({
          destination: "Laboratory",
          lines: [
            {
              item_id: itemId,
              batch_id: batches.body[0].id,
              quantity: 1,
              expired_override_reason: reason,
            },
          ],
        });
    const denied = await issue(
      staff,
      staffCsrf,
      "Training demonstration",
    ).expect(409);
    expect(denied.body.error.code).toBe("EXPIRED_BATCH");
    const noReason = await issue(manager, managerCsrf, " ").expect(409);
    expect(noReason.body.error.code).toBe("EXPIRED_BATCH");
    const approved = await issue(
      manager,
      managerCsrf,
      "Training demonstration",
    ).expect(201);
    expect(approved.body).toEqual([
      expect.objectContaining({
        qty_change: -1,
        reason: "Training demonstration",
        destination: "Laboratory",
        unit_cost_centavos: 200,
      }),
    ]);
    const audit = await database.query(
      "SELECT action FROM audit_log WHERE entity_id=$1",
      [approved.body[0].id],
    );
    expect(audit.rows).toEqual([{ action: "ISSUE_OVERRIDE" }]);
  });
  it("applies small changes and requires another manager to decide large movements", async () => {
    await database.query(
      "INSERT INTO users (full_name,email,password_hash,role,privacy_acknowledged_at) VALUES ('Second manager','approver@example.test',$1,'MANAGER',now())",
      [await hash(password)],
    );
    const signIn = async (email: string) => {
      const agent = request.agent(app);
      const login = await agent
        .post("/api/v1/auth/login")
        .send({ email, password })
        .expect(200);
      const csrf = (login.headers["set-cookie"] as unknown as string[])
        .find((cookie) => cookie.startsWith("csrf="))!
        .split(";")[0]!
        .slice(5);
      return {
        agent,
        userId: login.body.id,
        post: (path: string) =>
          agent.post("/api/v1" + path).set("X-CSRF-Token", csrf),
      };
    };
    const requester = await signIn("import@example.test");
    const reviewer = await signIn("approver@example.test");
    const {
      rows: [item],
    } = await database.query(
      "INSERT INTO items (sku,name,category_id,unit) SELECT 'ADJ-01','Adjustment fixture',id,'piece' FROM categories WHERE name='Medicines' RETURNING id",
    );
    const receipt = await requester
      .post("/receipts")
      .send({
        lines: [
          {
            item_id: item!.id,
            batch_number: "TEST",
            expiry_date: "2099-01-01",
            quantity: 100,
            unit_cost_centavos: 375,
          },
        ],
      })
      .expect(201);
    const batchId = receipt.body.lines[0].batch_id;
    const balance = (onHand: number) =>
      requester.agent
        .get("/api/v1/batches/" + batchId)
        .expect(200)
        .expect(({ body }) => expect(body.on_hand).toBe(onHand));
    const pending = await requester
      .post("/disposals")
      .send({ batch_id: batchId, quantity: 25, reason: "damaged" })
      .expect(202);
    expect(pending.body.status).toBe("PENDING");
    const decision = "/approvals/" + pending.body.id;
    for (const email of [
      "issue-staff@example.test",
      "import-viewer@example.test",
    ]) {
      const restricted = await signIn(email);
      await restricted.agent.get("/api/v1/approvals").expect(403);
      await restricted
        .post(decision + "/approve")
        .send({})
        .expect(403);
      await restricted
        .post(decision + "/reject")
        .send({ decision_note: "Recount first" })
        .expect(403);
    }
    await balance(100);
    await requester
      .post("/adjustments")
      .send({ batch_id: batchId, qty_change: 3, reason: "count correction" })
      .expect(201);
    await balance(103);
    await requester
      .post(decision + "/approve")
      .send({})
      .expect(403);
    const queue = await reviewer.agent
      .get("/api/v1/approvals?status=PENDING")
      .expect(200);
    expect(queue.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: pending.body.id,
          batch_number: "TEST",
          on_hand: 103,
          unit: "piece",
          transaction_id: null,
        }),
      ]),
    );
    await reviewer
      .post(decision + "/approve")
      .send({ expected_on_hand: 100 })
      .expect(409);
    await balance(103);
    const decisions = await Promise.all([
      reviewer.post(decision + "/approve").send({ expected_on_hand: 103 }),
      reviewer.post(decision + "/approve").send({}),
    ]);
    expect(decisions.map(({ status }) => status).sort()).toEqual([200, 409]);
    const approved = decisions.find(({ status }) => status === 200)!;
    expect(approved.body.transaction).toMatchObject({
      approval_id: pending.body.id,
      qty_change: -25,
      unit_cost_centavos: 375,
    });
    await balance(78);
    const history = await reviewer.agent
      .get("/api/v1/approvals?status=APPROVED")
      .expect(200);
    expect(history.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: pending.body.id,
          transaction_id: approved.body.transaction.id,
        }),
      ]),
    );
    await reviewer
      .post(decision + "/approve")
      .send({})
      .expect(409);
    await requester
      .post("/adjustments")
      .send({ batch_id: batchId, qty_change: -79, reason: "loss" })
      .expect(409);
    const rejected = await requester
      .post("/adjustments")
      .send({
        batch_id: batchId,
        qty_change: 25,
        reason: "other",
        note: "Count was repeated",
      })
      .expect(202);
    await reviewer
      .post("/approvals/" + rejected.body.id + "/reject")
      .send({ decision_note: " " })
      .expect(400);
    await reviewer
      .post("/approvals/" + rejected.body.id + "/reject")
      .send({ decision_note: "Recount first" })
      .expect(200);
    await balance(78);
    for (const [id, action, status] of [
      [pending.body.id, "APPROVE", "APPROVED"],
      [rejected.body.id, "REJECT", "REJECTED"],
    ]) {
      const { rows } = await database.query(
        "SELECT action, performed_by, after_data FROM audit_log WHERE entity='approvals' AND entity_id=$1 ORDER BY id",
        [id],
      );
      expect(rows).toEqual([
        {
          action: "CREATE",
          performed_by: requester.userId,
          after_data: { status: "PENDING" },
        },
        { action, performed_by: reviewer.userId, after_data: { status } },
      ]);
    }
  });
  it("filters and exports history and safely reverses ledger entries", async () => {
    const agent = request.agent(app);
    const login = await agent
      .post("/api/v1/auth/login")
      .send({ email: "import@example.test", password })
      .expect(200);
    const csrf = (login.headers["set-cookie"] as unknown as string[])
      .find((cookie) => cookie.startsWith("csrf="))!
      .split(";")[0]!
      .slice(5);
    const {
      rows: [item],
    } = await database.query(
      "INSERT INTO items (sku,name,category_id,unit) SELECT 'TXN-01','History fixture',id,'piece' FROM categories WHERE name='Medicines' RETURNING id",
    );
    const receipt = await agent
      .post("/api/v1/receipts")
      .set("X-CSRF-Token", csrf)
      .send({
        lines: [
          {
            item_id: item!.id,
            batch_number: "HISTORY",
            expiry_date: "2099-01-01",
            quantity: 10,
            unit_cost_centavos: 321,
          },
        ],
      })
      .expect(201);
    const batchId = receipt.body.lines[0].batch_id;
    const endpoint = "/api/v1/transactions";
    const filter = {
      item_id: item!.id,
      batch_id: batchId,
      type: "RECEIVE",
      from: "2000-01-01",
      to: "2099-01-01",
    };
    const history = await agent.get(endpoint).query(filter).expect(200);
    expect(history.body.meta.total).toBe(1);
    const beyondLastPage = await agent
      .get(endpoint)
      .query({ ...filter, page: 2, page_size: 1 })
      .expect(200);
    expect(beyondLastPage.body).toEqual({
      data: [],
      meta: { page: 2, page_size: 1, total: 1 },
    });
    const original = history.body.data[0];
    await agent
      .get(endpoint + "/options")
      .expect(200)
      .expect(({ body }) => {
        expect(body.items).toContainEqual({
          id: item!.id,
          label: "History fixture (TXN-01)",
        });
        expect(body.batches).toContainEqual({
          id: batchId,
          item_id: item!.id,
          label: "HISTORY (TXN-01)",
        });
        expect(body.users).toContainEqual({
          id: original.performed_by,
          label: "Import manager",
        });
      });
    await agent
      .get(endpoint)
      .query({ ...filter, performed_by: randomUUID() })
      .expect(200)
      .expect(({ body }) => expect(body.meta.total).toBe(0));

    expect(original).toMatchObject({
      qty_change: 10,
      receipt_id: receipt.body.id,
    });
    await agent
      .get(endpoint)
      .query({ ...filter, type: "ISSUE" })
      .expect(200)
      .expect(({ body }) => expect(body.data).toEqual([]));
    await agent
      .get(endpoint)
      .query({ ...filter, to: "2001-01-01" })
      .expect(200)
      .expect(({ body }) => expect(body.data).toEqual([]));
    const csv = await agent
      .get("/api/v1/export/transactions.csv")
      .query({ ...filter, performed_by: original.performed_by })
      .expect(200);
    expect(csv.headers["transfer-encoding"]).toBe("chunked");
    expect(csv.text.startsWith("\uFEFF")).toBe(true);
    expect(csv.text).toContain(original.id);
    const head = await agent
      .head("/api/v1/export/transactions.csv")
      .query(filter)
      .expect(200);
    expect(head.headers["content-disposition"]).toContain("transactions.csv");
    const reverse = (id: string) =>
      agent
        .post(endpoint + "/" + id + "/reverse")
        .set("X-CSRF-Token", csrf)
        .send({ reason: "Correct ledger entry" });
    await agent
      .post("/api/v1/issues")
      .set("X-CSRF-Token", csrf)
      .send({
        destination: "=SUM(1,2)",
        lines: [{ item_id: item!.id, quantity: 1, batch_id: batchId }],
      })
      .expect(201);
    await reverse(original.id).expect(409);
    const issues = await agent
      .get(endpoint)
      .query({ item_id: item!.id, type: "ISSUE" })
      .expect(200);
    const issueId = issues.body.data[0].id;
    const issueExport = await agent
      .get("/api/v1/export/transactions.csv")
      .query({ item_id: item!.id, type: "ISSUE" })
      .expect(200);
    expect(issueExport.text).toContain('"\'=SUM(1,2)"');
    expect(issueExport.text).toContain(",-1,321,");
    const invalidQuery = await reverse(issueId).query({ unknown: "1" });
    expect(invalidQuery.status).toBe(400);
    expect(invalidQuery.body.error.code).toBe("VALIDATION_ERROR");
    const restored = await reverse(issueId).expect(201);
    expect(restored.body.qty_change).toBe(1);
    const attempts = await Promise.all([
      reverse(original.id),
      reverse(original.id),
    ]);
    expect(attempts.map(({ status }) => status).sort()).toEqual([201, 409]);
    const reversal = attempts.find(({ status }) => status === 201)!;
    expect(reversal.body).toMatchObject({
      txn_type: "REVERSAL",
      qty_change: -10,
      unit_cost_centavos: 321,
      related_txn_id: original.id,
    });
    await reverse(original.id).expect(409);
    const audit = await database.query(
      "SELECT action, performed_by FROM audit_log WHERE entity='transactions' AND entity_id=$1",
      [reversal.body.id],
    );
    expect(audit.rows).toEqual([
      { action: "REVERSE", performed_by: original.performed_by },
    ]);
    await agent
      .get("/api/v1/batches/" + batchId)
      .expect(200)
      .expect(({ body }) => expect(body.on_hand).toBe(0));
    await agent
      .get(endpoint + "/" + original.id)
      .expect(200)
      .expect(({ body }) =>
        expect(body).toMatchObject({
          qty_change: 10,
          reversal_id: reversal.body.id,
        }),
      );
    await agent
      .get(endpoint + "/" + reversal.body.id)
      .expect(200)
      .expect(({ body }) =>
        expect(body.reversal_audited_at).toEqual(expect.any(String)),
      );
    await reverse(reversal.body.id)
      .expect(201)
      .expect(({ body }) => expect(body.qty_change).toBe(10));
  });
  it("values historical stock at its moving cost and audits Excel exports", async () => {
    const reportApp = testApp();
    const agent = request.agent(reportApp);
    const login = await agent
      .post("/api/v1/auth/login")
      .send({ email: "import@example.test", password })
      .expect(200);
    const csrf = (login.headers["set-cookie"] as unknown as string[])
      .find((cookie) => cookie.startsWith("csrf="))!
      .split(";")[0]!
      .slice(5);
    const {
      rows: [item],
    } = await database.query(
      "WITH category AS (INSERT INTO categories (name) VALUES ('Report fixture') RETURNING id) INSERT INTO items (sku,name,category_id,unit) SELECT 'REPORT-01','Gamot ni Peña',id,'piece' FROM category RETURNING id,category_id",
    );
    for (const [
      received_on,
      unit_cost_centavos,
      batch_number,
      quantity,
      expiry_date,
    ] of [
      ["2025-01-01", 100, "REPORT", 10, "2099-01-01"],
      ["2025-01-03", 300, "REPORT", 10, "2099-01-01"],
      ["2025-01-02", 50, "REPORT-SECOND", 3, "2099-01-02"],
    ]) {
      await agent
        .post("/api/v1/receipts")
        .set("X-CSRF-Token", csrf)
        .send({
          received_on,
          lines: [
            {
              item_id: item!.id,
              batch_number,
              expiry_date,
              quantity,
              unit_cost_centavos,
            },
          ],
        })
        .expect(201);
    }
    const path = "/api/v1/reports/valuation";
    const filters = { as_of: "2025-01-02", category_id: item!.category_id };
    const early = await agent.get(path).query(filters).expect(200);
    expect(early.body.data).toContainEqual(
      expect.objectContaining({
        sku: "REPORT-01",
        on_hand: "13",
        value_centavos: "1150",
      }),
    );
    const later = await agent
      .get(path)
      .query({ ...filters, as_of: "2025-01-03" })
      .expect(200);
    expect(later.body.data).toContainEqual(
      expect.objectContaining({
        sku: "REPORT-01",
        on_hand: "23",
        value_centavos: "4150",
      }),
    );
    await agent
      .post("/api/v1/issues")
      .set("X-CSRF-Token", csrf)
      .send({
        destination: "Laboratory",
        lines: [{ item_id: item!.id, quantity: 4 }],
      })
      .expect(201);
    await agent
      .get("/api/v1/reports/usage")
      .query({ from: "2025-01-01", to: "2099-01-01", group_by: "destination" })
      .expect(200)
      .expect(({ body }) =>
        expect(body.data).toContainEqual(
          expect.objectContaining({
            sku: "REPORT-01",
            destination: "Laboratory",
            quantity_issued: "4",
          }),
        ),
      );
    await agent
      .post("/api/v1/receipts")
      .set("X-CSRF-Token", csrf)
      .send({
        received_on: "2025-01-02",
        lines: [
          {
            item_id: item!.id,
            batch_number: "REPORT",
            expiry_date: "2099-01-01",
            quantity: 10,
            unit_cost_centavos: 330,
          },
        ],
      })
      .expect(201);
    const latest = await agent
      .get(path)
      .query({ ...filters, as_of: "2099-01-01", format: "json" })
      .expect(200);
    expect(latest.body.data).toContainEqual(
      expect.objectContaining({
        sku: "REPORT-01",
        on_hand: "29",
        value_centavos: "6650",
      }),
    );
    await agent
      .get("/api/v1/reports/expiry")
      .query({ within_days: "" })
      .expect(400);
    await agent
      .get("/api/v1/reports/expiry")
      .query({ within_days: "36500" })
      .expect(200)
      .expect(({ body }) =>
        expect(body.data).toContainEqual(
          expect.objectContaining({
            sku: "REPORT-01",
            on_hand: "26",
            value_centavos: "6500",
          }),
        ),
      );
    await database.query(
      `INSERT INTO transactions (txn_type,item_id,batch_id,qty_change,unit_cost_centavos,reason,performed_by,occurred_at)
       SELECT 'ADJUST',b.item_id,b.id,c.qty,b.weighted_average_cost_centavos,'=count correction',u.id,
         '2026-01-01T00:00:00Z'::timestamptz + c.position * interval '1 second'
       FROM batches b CROSS JOIN users u CROSS JOIN (VALUES (-2,0),(1,1)) c(qty,position)
       WHERE b.item_id=$1 AND b.batch_number='REPORT' AND u.email='import@example.test'`,
      [item!.id],
    );
    const adjustments = await agent
      .get("/api/v1/reports/adjustments")
      .query({ from: "2025-01-01", to: "2099-01-01", format: "csv" })
      .expect(200);
    const adjustmentRows = adjustments.text.trimEnd().split("\r\n");
    expect(adjustmentRows[0]).toBe(
      "\uFEFFrow_type,item_id,sku,item_name,transaction_id,batch_number,txn_type,reason,qty_change,value_change_centavos,occurred_at,performed_by_name,approval_id",
    );
    const corrections = adjustmentRows.filter((row) =>
      row.includes(`"'=count correction"`),
    );
    expect(corrections).toHaveLength(3);
    expect(corrections[0]).toMatch(
      /^"transaction",.*"'=count correction",1,250,"2026-01-01T00:00:01.000Z"/,
    );
    expect(corrections[1]).toContain(
      `"'=count correction",-2,-500,"2026-01-01T00:00:00.000Z"`,
    );
    expect(corrections[2]).toBe(
      `"reason_total",,,,,,,"'=count correction",-1,-250,,,`,
    );
    await agent.head("/api/v1/export/stock.csv").expect(200);
    for (const endpoint of [
      "items",
      "stock",
      "transactions",
      "reports/valuation",
    ]) {
      const response = await agent
        .get(
          endpoint === "reports/valuation"
            ? path
            : "/api/v1/export/" + endpoint + ".csv",
        )
        .query(
          endpoint === "reports/valuation" ? { ...filters, format: "csv" } : {},
        )
        .expect(200);
      expect(response.text.startsWith("\uFEFF")).toBe(true);
      expect(response.text).toContain("REPORT-01");
      if (endpoint === "items") {
        expect(response.text.split("\r\n")[0]).toBe(
          "\uFEFFsku,barcode,name,generic_name,category,unit,reorder_level,storage_location,has_expiry,is_controlled,notes",
        );
        expect(response.text).toContain("Gamot ni Peña");
      }
      if (endpoint === "reports/valuation") {
        const valuationRows = response.text.trimEnd().split("\r\n");
        expect(valuationRows[1]).toContain('"Gamot ni Peña"');
        expect(valuationRows[1]).toMatch(/,23,4450$/);
        expect(valuationRows.at(-2)).toMatch(/^"category_total",.*?,23,4450$/);
        expect(valuationRows.at(-1)).toBe('"grand_total",,,,,,,4450');
      }
    }
    const staff = request.agent(reportApp);
    await staff
      .post("/api/v1/auth/login")
      .send({ email: "issue-staff@example.test", password })
      .expect(200);
    await staff
      .get(path)
      .query({ ...filters, format: "csv" })
      .expect(403);
    await staff.get("/api/v1/export/stock.csv").expect(403);
    await staff.get("/api/v1/EXPORT/STOCK.csv/").expect(403);
    await staff
      .get("/api/v1/reports/adjustments")
      .query({ from: "2025-01-01", to: "2099-01-01" })
      .expect(403);
    const audit = await database.query(
      "SELECT entity_id FROM audit_log WHERE action='EXPORT' ORDER BY id DESC LIMIT 5",
    );
    expect(audit.rows.map(({ entity_id }) => entity_id)).toEqual([
      "valuation",
      "transactions",
      "stock",
      "items",
      "adjustments",
    ]);
  });
});
