import type { Pool } from "pg";
import { csvCursorQueryTimeoutMs, queryRows } from "./query-rows.js";

import { stockSelection } from "./stock.js";

const item = "i.id AS item_id,i.sku,i.name AS item_name";
const range =
  "t.occurred_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Manila') AND t.occurred_at < (($2::date+1)::timestamp AT TIME ZONE 'Asia/Manila')";
type Ledger = {
  batch_id: string;
  item_id: string;
  sku: string;
  item_name: string;
  category_id: string;
  category_name: string;
  qty_change: number | string;
  reversal_cost: string | null;
} & (
  | { txn_type: string; unit_cost_centavos: string; current_cost: null }
  | { txn_type: null; unit_cost_centavos: null; current_cost: string }
);
function valuationTotal(qty: bigint, value: bigint) {
  return {
    on_hand: qty.toString(),
    value_centavos: value.toString(),
  };
}

function valuationItem(row: Ledger, qty: bigint, value: bigint) {
  const { item_id, sku, item_name, category_id, category_name } = row;
  return { item_id, sku, item_name, category_id, category_name, qty, value };
}

export function createReports(db: Pool) {
  async function read(sql: string, args: unknown[] = []) {
    return { data: (await db.query(sql, args)).rows };
  }
  function readOrStream(sql: string, args: unknown[] = []) {
    return {
      json: () => read(sql, args),
      rows: (signal: AbortSignal) => cursor(sql, args, signal),
    };
  }
  function cursor(sql: string, args: unknown[], signal: AbortSignal) {
    return queryRows(db, sql, args, {
      signal,
      queryTimeoutMs: csvCursorQueryTimeoutMs,
    });
  }
  async function* valuationItems(
    asOf: string,
    categoryId?: string,
    signal?: AbortSignal,
  ) {
    const rows = queryRows<Ledger>(
      db,
      `
        WITH future AS MATERIALIZED (
          SELECT DISTINCT batch_id FROM transactions
          WHERE occurred_at >= (($1::date+1)::timestamp AT TIME ZONE 'Asia/Manila')
        ), ledger AS (
          SELECT t.item_id,t.batch_id,t.txn_type::text,t.qty_change::bigint,t.unit_cost_centavos,
            t.occurred_at,t.created_at,t.receipt_line,t.id,NULL::bigint AS current_cost,
            t.batch_cost_after_reversal_centavos AS reversal_cost
          FROM transactions t JOIN future USING (batch_id)
          WHERE t.occurred_at < (($1::date+1)::timestamp AT TIME ZONE 'Asia/Manila')
          UNION ALL
          SELECT t.item_id,t.batch_id,NULL,sum(t.qty_change),NULL,NULL,NULL,NULL,NULL,b.weighted_average_cost_centavos,NULL
          FROM transactions t JOIN batches b ON b.id=t.batch_id
          LEFT JOIN future f ON f.batch_id=t.batch_id
          WHERE f.batch_id IS NULL
          GROUP BY t.item_id,t.batch_id,b.weighted_average_cost_centavos
        )
        SELECT ${item},t.batch_id,t.txn_type,t.qty_change,t.unit_cost_centavos,t.reversal_cost,
          c.id AS category_id,c.name AS category_name,t.current_cost
        FROM ledger t JOIN items i ON i.id=t.item_id JOIN categories c ON c.id=i.category_id
        WHERE ($2::uuid IS NULL OR c.id=$2)
        ORDER BY c.name,i.name,i.id,t.batch_id,t.occurred_at,t.created_at,t.receipt_line,t.id
      `,
      [asOf, categoryId],
      signal ? { signal, queryTimeoutMs: csvCursorQueryTimeoutMs } : undefined,
    );
    let previous: Ledger | undefined;
    let batchQty = 0n;
    let batchCost = 0n;
    let itemQty = 0n;
    let itemValue = 0n;
    for await (const row of rows) {
      if (previous && previous.batch_id !== row.batch_id) {
        itemQty += batchQty;
        itemValue += batchQty * batchCost;
        batchQty = 0n;
        batchCost = 0n;
        if (previous.item_id !== row.item_id) {
          yield valuationItem(previous, itemQty, itemValue);
          itemQty = 0n;
          itemValue = 0n;
        }
      }
      const change = BigInt(row.qty_change);
      const qty = batchQty + change;
      const recordedCost = row.current_cost ?? row.reversal_cost;
      batchCost =
        recordedCost !== null
          ? BigInt(recordedCost)
          : row.txn_type === "RECEIVE"
            ? batchQty > 0n
              ? (batchQty * batchCost +
                  change * BigInt(row.unit_cost_centavos) +
                  qty / 2n) /
                qty
              : BigInt(row.unit_cost_centavos)
            : batchCost;
      batchQty = qty;
      previous = row;
    }
    if (previous) {
      yield valuationItem(
        previous,
        itemQty + batchQty,
        itemValue + batchQty * batchCost,
      );
    }
  }
  async function* valuationRows(
    asOf: string,
    categoryId?: string,
    signal?: AbortSignal,
  ) {
    type Category = Pick<Ledger, "category_id" | "category_name">;
    const categories = new Map<
      string,
      Category & { qty: bigint; value: bigint }
    >();
    let total = 0n;
    for await (const { qty, value, ...row } of valuationItems(
      asOf,
      categoryId,
      signal,
    )) {
      const { category_id, category_name } = row;
      const prior = categories.get(category_id);
      categories.set(category_id, {
        category_id,
        category_name,
        qty: qty + (prior?.qty ?? 0n),
        value: value + (prior?.value ?? 0n),
      });
      total += value;
      yield {
        type: "item" as const,
        row: { ...row, ...valuationTotal(qty, value) },
      };
    }
    for (const { qty, value, ...row } of categories.values()) {
      yield {
        type: "category_total" as const,
        row: { ...row, ...valuationTotal(qty, value) },
      };
    }
    yield {
      type: "grand_total" as const,
      row: { value_centavos: total.toString() },
    };
  }

  return {
    categories: () => read("SELECT id,name FROM categories ORDER BY name,id"),
    valuation: (asOf: string, categoryId?: string) => ({
      async json() {
        const data = [];
        const categories = [];
        let total_value_centavos = "0";
        for await (const { type, row } of valuationRows(asOf, categoryId)) {
          if (type === "item") data.push(row);
          else if (type === "category_total") categories.push(row);
          else total_value_centavos = row.value_centavos;
        }
        return { data, categories, total_value_centavos };
      },
      async *rows(signal: AbortSignal) {
        for await (const { type, row } of valuationRows(
          asOf,
          categoryId,
          signal,
        )) {
          yield { row_type: type, ...row };
        }
      },
    }),
    usage: (from: string, to: string, group: string) =>
      readOrStream(
        `
      SELECT ${item},CASE WHEN $3='destination' THEN t.destination ELSE NULL END AS destination,
        (-sum(t.qty_change::bigint))::text AS quantity_issued
      FROM transactions t JOIN items i ON i.id=t.item_id
      WHERE t.txn_type='ISSUE' AND ${range}
      GROUP BY i.id,4 ORDER BY i.name,4,i.id
    `,
        [from, to, group],
      ),
    expiry: (days: number) =>
      readOrStream(
        `
      SELECT ${item},b.id AS batch_id,b.batch_number,b.expiry_date::text,s.on_hand::text,
        (s.on_hand::numeric*b.weighted_average_cost_centavos)::text AS value_centavos
      FROM batches b JOIN items i ON i.id=b.item_id JOIN v_batch_stock s ON s.batch_id=b.id
      WHERE b.expiry_date BETWEEN (now() AT TIME ZONE 'Asia/Manila')::date
        AND (now() AT TIME ZONE 'Asia/Manila')::date+$1::int
      ORDER BY b.expiry_date,i.name,b.batch_number,b.id
    `,
        [days],
      ),
    adjustments(from: string, to: string) {
      const adjustmentsInRange = `t.txn_type IN ('ADJUST','DISPOSE') AND ${range}`;
      const details = `
        SELECT ${item},t.id AS transaction_id,b.batch_number,t.txn_type,t.reason,t.qty_change,
          t.occurred_at,u.full_name AS performed_by_name,t.approval_id,
          (t.qty_change::numeric*t.unit_cost_centavos)::text AS value_change_centavos
        FROM transactions t JOIN items i ON i.id=t.item_id
          JOIN batches b ON b.id=t.batch_id JOIN users u ON u.id=t.performed_by
        WHERE ${adjustmentsInRange}
      `;
      const args = [from, to];
      return {
        async json() {
          const result = await read(
            details + " ORDER BY t.reason,t.occurred_at DESC,t.id",
            args,
          );
          const grouped = new Map<
            string | null,
            { qty: bigint; value: bigint }
          >();
          for (const row of result.data) {
            const prior = grouped.get(row.reason);
            grouped.set(row.reason, {
              qty: BigInt(row.qty_change) + (prior?.qty ?? 0n),
              value: BigInt(row.value_change_centavos) + (prior?.value ?? 0n),
            });
          }
          return {
            ...result,
            groups: [...grouped].map(([reason, { qty, value }]) => ({
              reason,
              qty_change: qty.toString(),
              value_change_centavos: value.toString(),
            })),
          };
        },
        async *rows(signal: AbortSignal) {
          const records = cursor(
            `
            SELECT 0 AS sort_group,d.* FROM (${details}) d
            UNION ALL
            SELECT 1 AS sort_group,NULL AS item_id,NULL AS sku,NULL AS item_name,
              NULL AS transaction_id,NULL AS batch_number,NULL AS txn_type,
              t.reason,sum(t.qty_change::bigint) AS qty_change,NULL AS occurred_at,
              NULL AS performed_by_name,NULL AS approval_id,
              sum(t.qty_change::numeric*t.unit_cost_centavos)::text AS value_change_centavos
            FROM transactions t
            WHERE ${adjustmentsInRange}
            GROUP BY t.reason
            ORDER BY sort_group,reason,occurred_at DESC,transaction_id
            `,
            args,
            signal,
          );
          for await (const { sort_group, ...row } of records) {
            yield {
              row_type: sort_group === 0 ? "transaction" : "reason_total",
              ...row,
            };
          }
        },
      };
    },
    items: () =>
      readOrStream(`
      SELECT i.sku,i.name,i.barcode,i.generic_name,c.name AS category,i.unit,l.code AS storage_location,
        i.reorder_level,i.has_expiry,i.is_controlled,i.notes
      FROM items i JOIN categories c ON c.id=i.category_id
        LEFT JOIN storage_locations l ON l.id=i.storage_location_id ORDER BY i.name,i.id
    `),
    stock: (filters: Parameters<typeof stockSelection>[0]) => {
      const { where, args, order } = stockSelection(filters);
      return readOrStream(
        `WITH balances AS (
          SELECT i.*,c.name AS category_name,l.code AS storage_location,s.on_hand,
            CASE WHEN s.on_hand = 0 THEN 'OUT'
                 WHEN s.on_hand > 0 AND s.on_hand <= i.reorder_level THEN 'LOW' ELSE 'OK' END AS status
          FROM items i JOIN categories c ON c.id=i.category_id
          JOIN v_item_stock s ON s.item_id=i.id
          LEFT JOIN storage_locations l ON l.id=i.storage_location_id
        )
        SELECT id AS item_id,sku,name AS item_name,category_name,unit,reorder_level,
          on_hand::text,storage_location
        FROM balances ${where} ORDER BY ${order}`,
        args,
      );
    },
  };
}
