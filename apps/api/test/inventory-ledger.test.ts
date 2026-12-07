import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { afterAll as after, beforeAll as before, it, describe } from "vitest";
import pg from "pg";
import { createIssuing } from "../src/issuing.js";
import { createReceiving, ReceiptError } from "../src/receiving.js";
import { createReports } from "../src/reports.js";
import { createMovements } from "../src/stock-movements.js";
import { createTransactions } from "../src/transactions.js";
import { initializeTestSchema } from "./postgres-fixtures.js";

// Use a disposable PostgreSQL database for the ledger integration tests.
const connectionString = process.env.TEST_DATABASE_URL;
describe.skipIf(!connectionString)("inventory ledger regressions", () => {
  const schema = "ledger_audit_" + randomUUID().replaceAll("-", "");
  const owner = new pg.Pool({
    connectionString,
    options: "-c search_path=" + schema,
  });
  const app = new pg.Pool({
    connectionString,
    options: "-c search_path=" + schema + " -c role=inventory_app",
  });
  const actor = randomUUID();

  before(async () => {
    await initializeTestSchema(owner, schema);
    await owner.query(
      "INSERT INTO users (id,full_name,email,password_hash,role) VALUES ($1,'Audit fixture','audit@example.test','unused','MANAGER')",
      [actor],
    );
  });

  after(async () => {
    await app.end();
    try {
      await owner.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    } finally {
      await owner.end();
    }
  });

  async function newItem(sku: string) {
    const id = randomUUID();
    await owner.query(
      `INSERT INTO items (id,sku,name,category_id,unit,has_expiry)
     SELECT $1,$2::text,$2::text,id,'piece',false FROM categories WHERE name='Medicines'`,
      [id, sku],
    );
    return id;
  }

  async function receive(itemId: string, cost: number, receivedOn?: string) {
    return createReceiving(app).receive(actor, {
      received_on: receivedOn,
      lines: [
        {
          item_id: itemId,
          batch_number: "A",
          quantity: 10,
          unit_cost_centavos: cost,
        },
      ],
    });
  }

  it("reversing the second receipt restores the remaining units' value", async () => {
    const itemId = await newItem("REVERSAL");
    await receive(itemId, 100);
    const second = await receive(itemId, 300);
    const transactions = createTransactions(app);
    const reversal = await transactions.reverse(
      second.lines[0].transaction_id,
      "Correct synthetic receipt",
      actor,
    );
    const { rows } = await owner.query<{ today: string }>(
      "SELECT ((now() AT TIME ZONE 'Asia/Manila')::date)::text AS today",
    );
    const valuation = await createReports(app).valuation(rows[0]!.today).json();
    const item = valuation.data.find((row) => row.item_id === itemId);
    assert.deepEqual(
      { on_hand: item?.on_hand, value_centavos: item?.value_centavos },
      { on_hand: "10", value_centavos: "1000" },
    );
    await transactions.reverse(reversal.id, "Undo fixture correction", actor);
    const reinstated = (
      await createReports(app).valuation(rows[0]!.today).json()
    ).data.find((row) => row.item_id === itemId);
    assert.equal(reinstated?.value_centavos, "4000");
  });

  it("historical valuation preserves the pre-reversal cutoff and integer-centavo rounding", async () => {
    const {
      rows: [{ today, yesterday }],
    } = await owner.query(
      `SELECT ((now() AT TIME ZONE 'Asia/Manila')::date)::text AS today,
              ((now() AT TIME ZONE 'Asia/Manila')::date - 1)::text AS yesterday`,
    );
    const itemId = await newItem("CUTOFF");
    await receive(itemId, 100, yesterday);
    const second = await receive(itemId, 101, yesterday);
    await createTransactions(app).reverse(
      second.lines[0].transaction_id,
      "Fixture cutoff",
      actor,
    );
    const historical = await createReports(app).valuation(yesterday).json();
    assert.equal(
      historical.data.find((row) => row.item_id === itemId)?.value_centavos,
      "2020",
    );
    const current = await createReports(app).valuation(today).json();
    assert.equal(
      current.data.find((row) => row.item_id === itemId)?.value_centavos,
      "1000",
    );
  });

  it("retry of one issue confirmation after a lost response deducts it once", async () => {
    const itemId = await newItem("RETRY");
    const receipt = await receive(itemId, 100);
    const issuing = createIssuing(app);
    const confirmation = {
      confirmation_id: randomUUID(),
      destination: "Supply room",
      line: { item_id: itemId, quantity: 2 },
      expected_allocation: [{ batch_id: receipt.lines[0].batch_id, take: 2 }],
    };
    const [original, retry] = await Promise.all([
      issuing.issue(actor, false, confirmation),
      issuing.issue(actor, false, confirmation),
    ]);
    assert.deepEqual(JSON.parse(JSON.stringify(original)), retry);
    await assert.rejects(
      issuing.issue(actor, false, { ...confirmation, destination: "Changed" }),
      { status: 409 },
    );
    const result = await owner.query(
      `SELECT count(*) FILTER (WHERE txn_type='ISSUE')::int AS issue_rows,
            sum(qty_change)::int AS on_hand FROM transactions WHERE item_id=$1`,
      [itemId],
    );
    assert.deepEqual(result.rows[0], { issue_rows: 1, on_hand: 8 });
  });

  it("tomorrow's delivery cannot increase today's available stock", async () => {
    const itemId = await newItem("FUTURE");
    const { rows } = await owner.query<{ tomorrow: string }>(
      "SELECT (((now() AT TIME ZONE 'Asia/Manila')::date + 1)::text) AS tomorrow",
    );
    await assert.rejects(
      createReceiving(app).receive(actor, {
        received_on: rows[0]!.tomorrow,
        lines: [
          {
            item_id: itemId,
            batch_number: "A",
            quantity: 4,
            unit_cost_centavos: 200,
          },
        ],
      }),
      (error) =>
        error instanceof ReceiptError &&
        error.status === 400 &&
        error.path === "received_on",
    );
    const stock = await owner.query<{ available: number }>(
      "SELECT COALESCE(sum(on_hand), 0)::int AS available FROM v_batch_stock WHERE item_id=$1",
      [itemId],
    );
    assert.equal(stock.rows[0]!.available, 0);
  });

  it("retrying one disposal records one reduction", async () => {
    const itemId = await newItem("DISPOSE");
    const receipt = await receive(itemId, 100);
    const movements = createMovements(app);
    const confirmationId = randomUUID();
    const dispose = () =>
      movements.submit(
        { id: actor },
        {
          type: "DISPOSE",
          confirmation_id: confirmationId,
          reason: "damaged",
          batch_id: receipt.lines[0].batch_id,
          qty_change: -1,
        },
      );
    await dispose();
    await dispose();
    const result = await owner.query(
      "SELECT sum(qty_change)::int AS on_hand FROM transactions WHERE item_id=$1",
      [itemId],
    );
    assert.equal(result.rows[0].on_hand, 9);
  });

  it("a repeated large disposal keeps one pending approval and does not deduct stock", async () => {
    const itemId = await newItem("APPROVAL");
    const receipt = await receive(itemId, 100);
    await receive(itemId, 100);
    const movements = createMovements(app);
    const request = {
      type: "DISPOSE" as const,
      confirmation_id: randomUUID(),
      batch_id: receipt.lines[0].batch_id,
      qty_change: -11,
      reason: "damaged",
    };
    const original = await movements.submit({ id: actor }, request);
    const replay = await movements.submit({ id: actor }, request);
    assert.equal(original.pending, true);
    assert.deepEqual(JSON.parse(JSON.stringify(original)), replay);
    const { rows } = await owner.query(
      `SELECT (SELECT count(*)::int FROM approvals WHERE batch_id=$1) AS approval_count,
              (SELECT sum(qty_change)::int FROM transactions WHERE batch_id=$1) AS on_hand`,
      [request.batch_id],
    );
    assert.deepEqual(rows[0], { approval_count: 1, on_hand: 20 });
  });

  it("two simultaneous requests for the final units permit one issue", async () => {
    const itemId = await newItem("CONCURRENT");
    await receive(itemId, 100);
    const issuing = createIssuing(app);
    const request = () =>
      issuing.issue(actor, false, {
        destination: "Supply room",
        line: { item_id: itemId, quantity: 10 },
      });
    const outcomes = await Promise.allSettled([request(), request()]);
    assert.equal(
      outcomes.filter((outcome) => outcome.status === "fulfilled").length,
      1,
    );
    const rejected = outcomes.find((outcome) => outcome.status === "rejected");
    assert.equal(rejected?.reason.code, "INSUFFICIENT_STOCK");
    const stock = await owner.query(
      "SELECT sum(qty_change)::int AS on_hand FROM transactions WHERE item_id=$1",
      [itemId],
    );
    assert.equal(stock.rows[0].on_hand, 0);
  });
});
