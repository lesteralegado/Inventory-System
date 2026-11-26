import type { Pool } from "pg";
import { queryRows } from "./query-rows.js";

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
} & (
  | { txn_type: string; unit_cost_centavos: string; current_cost: null }
  | { txn_type: null; unit_cost_centavos: null; current_cost: string }
);
function totals<T extends object>(
  map: Map<string, T & { qty: bigint; value: bigint }>,
  key: string,
  labels: T,
  qty: bigint,
  value: bigint,
) {
  const prior = map.get(key);
  map.set(key, {
    ...labels,
    qty: qty + (prior?.qty ?? 0n),
    value: value + (prior?.value ?? 0n),
  });
}
function valuationRows<T extends object>(
  rows: Iterable<T & { qty: bigint; value: bigint }>,
) {
  return [...rows].map(({ qty, value, ...labels }) => ({
    ...labels,
    on_hand: qty.toString(),
    value_centavos: value.toString(),
  }));
}

export function createReports(db: Pool) {
  async function read(sql: string, args: unknown[] = []) {
    return { data: (await db.query(sql, args)).rows };
  }
  return {
    categories: () => read("SELECT id,name FROM categories ORDER BY name,id"),
    async valuation(asOf: string, categoryId?: string) {
      const rows = queryRows<Ledger>(
        db,
        `
        WITH future AS MATERIALIZED (
          SELECT DISTINCT batch_id FROM transactions
          WHERE occurred_at >= (($1::date+1)::timestamp AT TIME ZONE 'Asia/Manila')
        ), ledger AS (
          SELECT t.item_id,t.batch_id,t.txn_type::text,t.qty_change::bigint,t.unit_cost_centavos,
            t.occurred_at,t.created_at,t.receipt_line,t.id,NULL::bigint AS current_cost
          FROM transactions t JOIN future USING (batch_id)
          WHERE t.occurred_at < (($1::date+1)::timestamp AT TIME ZONE 'Asia/Manila')
          UNION ALL
          SELECT t.item_id,t.batch_id,NULL,sum(t.qty_change),NULL,NULL,NULL,NULL,NULL,b.weighted_average_cost_centavos
          FROM transactions t JOIN batches b ON b.id=t.batch_id
          LEFT JOIN future f ON f.batch_id=t.batch_id
          WHERE f.batch_id IS NULL
          GROUP BY t.item_id,t.batch_id,b.weighted_average_cost_centavos
        )
        SELECT ${item},t.batch_id,t.txn_type,t.qty_change,t.unit_cost_centavos,
          c.id AS category_id,c.name AS category_name,t.current_cost
        FROM ledger t JOIN items i ON i.id=t.item_id JOIN categories c ON c.id=i.category_id
        WHERE ($2::uuid IS NULL OR c.id=$2)
        ORDER BY c.name,i.name,i.id,t.batch_id,t.occurred_at,t.created_at,t.receipt_line,t.id
      `,
        [asOf, categoryId],
      );
      const batches = new Map<
        string,
        { row: Ledger; qty: bigint; cost: bigint }
      >();
      for await (const row of rows) {
        const prior = batches.get(row.batch_id) ?? { qty: 0n, cost: 0n };
        const change = BigInt(row.qty_change);
        const qty = prior.qty + change;
        const cost =
          row.current_cost !== null
            ? BigInt(row.current_cost)
            : row.txn_type === "RECEIVE"
              ? prior.qty > 0n
                ? (prior.qty * prior.cost +
                    change * BigInt(row.unit_cost_centavos) +
                    qty / 2n) /
                  qty
                : BigInt(row.unit_cost_centavos)
              : prior.cost;
        batches.set(row.batch_id, { row, qty, cost });
      }
      type Category = Pick<Ledger, "category_id" | "category_name">;
      const items = new Map<
        string,
        Category &
          Pick<Ledger, "item_id" | "sku" | "item_name"> & {
            qty: bigint;
            value: bigint;
          }
      >();
      const categories = new Map<
        string,
        Category & { qty: bigint; value: bigint }
      >();
      let total = 0n;
      for (const { row, qty, cost } of batches.values()) {
        const { item_id, sku, item_name, category_id, category_name } = row;
        const value = qty * cost;
        total += value;
        totals(
          items,
          item_id,
          { item_id, sku, item_name, category_id, category_name },
          qty,
          value,
        );
        totals(
          categories,
          category_id,
          { category_id, category_name },
          qty,
          value,
        );
      }
      return {
        data: valuationRows(items.values()),
        categories: valuationRows(categories.values()),
        total_value_centavos: total.toString(),
      };
    },
    usage: (from: string, to: string, group: string) =>
      read(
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
      read(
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
    async adjustments(from: string, to: string) {
      const result = await read(
        `
        SELECT ${item},t.id AS transaction_id,b.batch_number,t.txn_type,t.reason,t.qty_change,
          t.occurred_at,u.full_name AS performed_by_name,t.approval_id,
          (t.qty_change::numeric*t.unit_cost_centavos)::text AS value_change_centavos
        FROM transactions t JOIN items i ON i.id=t.item_id
          JOIN batches b ON b.id=t.batch_id JOIN users u ON u.id=t.performed_by
        WHERE t.txn_type IN ('ADJUST','DISPOSE') AND ${range}
        ORDER BY t.reason,t.occurred_at DESC,t.id
      `,
        [from, to],
      );
      const grouped = new Map<
        string,
        { reason: string; qty: bigint; value: bigint }
      >();
      for (const row of result.data)
        totals(
          grouped,
          row.reason,
          { reason: row.reason },
          BigInt(row.qty_change),
          BigInt(row.value_change_centavos),
        );
      return {
        ...result,
        groups: [...grouped.values()].map(({ reason, qty, value }) => ({
          reason,
          qty_change: qty.toString(),
          value_change_centavos: value.toString(),
        })),
      };
    },
    items: () =>
      read(`
      SELECT i.sku,i.name,i.barcode,i.generic_name,c.name AS category,i.unit,l.code AS storage_location,
        i.reorder_level,i.has_expiry,i.is_controlled,i.notes
      FROM items i JOIN categories c ON c.id=i.category_id
        LEFT JOIN storage_locations l ON l.id=i.storage_location_id ORDER BY i.name,i.id
    `),
    stock: () =>
      read(`
      SELECT ${item},c.name AS category_name,i.unit,i.reorder_level,s.on_hand::text,l.code AS storage_location
      FROM items i JOIN categories c ON c.id=i.category_id JOIN v_item_stock s ON s.item_id=i.id
      LEFT JOIN storage_locations l ON l.id=i.storage_location_id WHERE i.is_active ORDER BY i.name,i.id
    `),
  };
}
