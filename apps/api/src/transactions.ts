import type { Pool, PoolClient } from "pg";
import { csvCursorQueryTimeoutMs, queryRows } from "./query-rows.js";
import {
  checkBalance,
  lockBatch,
  MovementError,
  transaction,
} from "./stock-movements.js";

async function costBeforeLatestMovement(
  connection: PoolClient,
  batchId: string,
  originalId: string,
  snapshot: string | null,
): Promise<string | null> {
  const ordered = "created_at DESC, receipt_line DESC NULLS FIRST, id DESC";
  const latest = await connection.query<{ id: string }>(
    `SELECT id FROM transactions WHERE batch_id=$1 ORDER BY ${ordered} LIMIT 1`,
    [batchId],
  );
  if (latest.rows[0]?.id !== originalId) return null;
  if (snapshot !== null) return snapshot;
  // Receipts posted before the snapshot migration retain their exact costs.
  const { rows } = await connection.query<{
    id: string;
    txn_type: string;
    qty_change: number;
    unit_cost_centavos: string;
    batch_cost_after_reversal_centavos: string | null;
  }>(
    `SELECT id,txn_type,qty_change,unit_cost_centavos,batch_cost_after_reversal_centavos
       FROM transactions WHERE batch_id=$1 AND id<>$2
       ORDER BY created_at,receipt_line NULLS LAST,id`,
    [batchId, originalId],
  );
  let qty = 0n;
  let cost = 0n;
  for (const row of rows) {
    const change = BigInt(row.qty_change);
    if (row.batch_cost_after_reversal_centavos !== null) {
      cost = BigInt(row.batch_cost_after_reversal_centavos);
    } else if (row.txn_type === "RECEIVE") {
      const unit = BigInt(row.unit_cost_centavos);
      const next = qty + change;
      cost = qty > 0n ? (qty * cost + change * unit + next / 2n) / next : unit;
    }
    qty += change;
  }
  return cost.toString();
}

export const transactionTypes = [
  "RECEIVE",
  "ISSUE",
  "RETURN",
  "ADJUST",
  "DISPOSE",
  "REVERSAL",
] as const;
type Filters = {
  from?: string;
  to?: string;
  type?: (typeof transactionTypes)[number];
  item_id?: string;
  batch_id?: string;
  performed_by?: string;
};
const detailJoins = `JOIN items i ON i.id=t.item_id
  JOIN batches b ON b.id=t.batch_id JOIN users u ON u.id=t.performed_by
  LEFT JOIN transactions reversal ON reversal.related_txn_id=t.id AND reversal.txn_type='REVERSAL'`;
const joins = `FROM transactions t ${detailJoins}`;
const fields = `t.*, i.name AS item_name, i.sku, b.batch_number, u.full_name AS performed_by_name,
  reversal.id AS reversal_id, t.unit_cost_centavos::text AS unit_cost_centavos_exact,
  t.unit_cost_centavos::float8 AS unit_cost_centavos`;
const sort = "ORDER BY t.occurred_at DESC,t.id DESC";

function filterSql(filters: Filters) {
  const args: string[] = [];
  const clauses: string[] = [];
  const add = (
    value: string | undefined,
    condition: (arg: string) => string,
  ) => {
    if (value === undefined) return;
    args.push(value);
    clauses.push(condition("$" + args.length));
  };
  const boundary = (arg: string, date: string | undefined, end: boolean) =>
    date?.length === 10
      ? `((${arg}::date${end ? " + 1" : ""})::timestamp AT TIME ZONE 'Asia/Manila')`
      : `${arg}::timestamptz`;
  add(
    filters.from,
    (arg) => `t.occurred_at >= ${boundary(arg, filters.from, false)}`,
  );
  add(
    filters.to,
    (arg) =>
      `t.occurred_at ${filters.to?.length === 10 ? "<" : "<="} ${boundary(arg, filters.to, true)}`,
  );
  add(filters.type, (arg) => "t.txn_type=" + arg);
  add(filters.item_id, (arg) => "t.item_id=" + arg);
  add(filters.batch_id, (arg) => "t.batch_id=" + arg);
  add(filters.performed_by, (arg) => "t.performed_by=" + arg);
  return {
    args,
    where: clauses.length ? "WHERE " + clauses.join(" AND ") : "",
  };
}

export const transactionCsvColumns = [
  "id",
  "occurred_at",
  "txn_type",
  "item_id",
  "sku",
  "item_name",
  "batch_id",
  "batch_number",
  "qty_change",
  "unit_cost_centavos",
  "destination",
  "reason",
  "reference",
  "performed_by",
  "performed_by_name",
  "receipt_id",
  "approval_id",
  "related_txn_id",
  "reversal_id",
] as const;
export function createTransactions(database: Pool) {
  return {
    async list(filters: Filters, page: number, pageSize: number) {
      const { args, where } = filterSql(filters);
      const { rows } = await database.query(
        `WITH selected AS MATERIALIZED (
           SELECT t.id,t.occurred_at FROM transactions t ${where} ${sort}
           LIMIT $${args.length + 1} OFFSET $${args.length + 2}
         ), totals AS (
           SELECT count(*)::int AS total FROM transactions t ${where}
         )
         SELECT page.*, totals.total FROM totals
         LEFT JOIN LATERAL (
           SELECT ${fields} FROM selected JOIN transactions t ON t.id=selected.id ${detailJoins}
         ) page ON true
         ORDER BY page.occurred_at DESC, page.id DESC`,
        [...args, pageSize, (page - 1) * pageSize],
      );
      return {
        data: rows
          .filter((row) => row.id !== null)
          .map(({ total, ...row }) => {
            void total;
            return row;
          }),
        meta: { page, page_size: pageSize, total: rows[0].total },
      };
    },
    async options() {
      const {
        rows: [options],
      } = await database.query(`
        SELECT
          (SELECT coalesce(json_agg(x ORDER BY x.label, x.id), '[]') FROM (
            SELECT i.id, i.name || ' (' || i.sku || ')' AS label FROM items i
            WHERE EXISTS (SELECT 1 FROM transactions t WHERE t.item_id=i.id)
          ) x) AS items,
          (SELECT coalesce(json_agg(x ORDER BY x.label, x.id), '[]') FROM (
            SELECT b.id, b.batch_number || ' (' || i.sku || ')' AS label, b.item_id
            FROM batches b JOIN items i ON i.id=b.item_id
            WHERE EXISTS (SELECT 1 FROM transactions t WHERE t.batch_id=b.id)
          ) x) AS batches,
          (SELECT coalesce(json_agg(x ORDER BY x.label, x.id), '[]') FROM (
            SELECT u.id, u.full_name AS label FROM users u
            WHERE EXISTS (SELECT 1 FROM transactions t WHERE t.performed_by=u.id)
          ) x) AS users`);
      return options;
    },
    async detail(id: string) {
      const { rows } = await database.query(
        `SELECT ${fields}, (
           SELECT a.occurred_at FROM audit_log a
           WHERE t.txn_type='REVERSAL' AND a.entity='transactions'
             AND a.entity_id=t.id::text AND a.action='REVERSE'
           ORDER BY a.id DESC LIMIT 1
         ) AS reversal_audited_at ${joins} WHERE t.id=$1`,
        [id],
      );
      return rows[0];
    },
    async *csvRows(filters: Filters, signal: AbortSignal) {
      const { args, where } = filterSql(filters);
      const rows = queryRows(
        database,
        `SELECT t.id,t.occurred_at,t.txn_type,t.item_id,i.sku,i.name AS item_name,
          t.batch_id,b.batch_number,t.qty_change,t.unit_cost_centavos,t.destination,
          t.reason,t.reference,t.performed_by,u.full_name AS performed_by_name,
          t.receipt_id,t.approval_id,t.related_txn_id,reversal.id AS reversal_id
          ${joins} ${where} ${sort}`,
        args,
        { signal, queryTimeoutMs: csvCursorQueryTimeoutMs },
      );
      for await (const row of rows) {
        yield transactionCsvColumns.map((column) =>
          column === "unit_cost_centavos"
            ? BigInt(row.unit_cost_centavos)
            : row[column],
        );
      }
    },
    async reverse(id: string, reason: string, actorId: string, ip?: string) {
      return transaction(database, async (connection) => {
        const {
          rows: [original],
        } = await connection.query(
          `SELECT batch_id,qty_change,unit_cost_centavos,txn_type,
                  batch_cost_before_centavos,batch_cost_after_reversal_centavos
             FROM transactions WHERE id=$1`,
          [id],
        );
        if (!original)
          throw new MovementError(404, "NOT_FOUND", "Transaction not found");
        const batch = await lockBatch(connection, original.batch_id);
        const duplicate = await connection.query(
          "SELECT 1 FROM transactions WHERE related_txn_id=$1 AND txn_type='REVERSAL'",
          [id],
        );
        if (duplicate.rowCount)
          throw new MovementError(
            409,
            "CONFLICT",
            "Transaction already reversed",
          );
        const change = -original.qty_change;
        if (change > 2147483647)
          throw new MovementError(
            409,
            "CONFLICT",
            "Reversal quantity is outside the supported range",
          );
        checkBalance(batch.onHand, change);
        const cost =
          original.txn_type === "RECEIVE" ||
          original.batch_cost_after_reversal_centavos !== null
            ? await costBeforeLatestMovement(
                connection,
                original.batch_id,
                id,
                original.batch_cost_before_centavos,
              )
            : null;
        if (cost !== null) {
          await connection.query(
            "UPDATE batches SET weighted_average_cost_centavos=$1,updated_at=now() WHERE id=$2",
            [cost, original.batch_id],
          );
        }
        const {
          rows: [reversal],
        } = await connection.query(
          `INSERT INTO transactions (txn_type,item_id,batch_id,qty_change,unit_cost_centavos,reason,
                                     related_txn_id,performed_by,batch_cost_before_centavos,batch_cost_after_reversal_centavos)
           VALUES ('REVERSAL',$1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *,unit_cost_centavos::float8 AS unit_cost_centavos`,
          [
            batch.itemId,
            original.batch_id,
            change,
            original.unit_cost_centavos,
            reason,
            id,
            actorId,
            cost === null ? null : batch.cost.toString(),
            cost,
          ],
        );
        await connection.query(
          `INSERT INTO audit_log (entity,entity_id,action,after_data,performed_by,ip_address)
           VALUES ('transactions',$1,'REVERSE',$2,$3,$4)`,
          [
            reversal.id,
            { related_txn_id: id, qty_change: change, reason },
            actorId,
            ip,
          ],
        );
        return reversal;
      });
    },
  };
}
