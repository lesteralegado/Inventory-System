import type { Pool } from "pg";
import { itemReferences, itemSource, selectedItemStock } from "./catalog.js";

type Page = { page: number; page_size: number };
type StockFilters = {
  sort: "name" | "-name";
  status?: string;
  category_id?: string;
  storage_location_id?: string;
  q?: string;
};

export function stockSelection(query: StockFilters) {
  return {
    where: `WHERE is_active ${query.status ? "AND status = $1" : "AND $1::text IS NULL"}
      AND ($2::uuid IS NULL OR category_id = $2)
      AND ($3::uuid IS NULL OR storage_location_id = $3)
      AND ($4::text IS NULL OR strpos(lower(concat_ws(' ', name, sku, generic_name, barcode)), lower($4)) > 0)`,
    args: [query.status, query.category_id, query.storage_location_id, query.q],
    order: query.sort === "-name" ? "name DESC, item_id" : "name, item_id",
  };
}

export const alertTypes = [
  "EXPIRED_WITH_STOCK",
  "OUT",
  "LOW",
  "NEAR_EXPIRY",
] as const;
const today = "(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Manila')::date";
const stockItemFields = `id AS item_id, name, sku, barcode, generic_name, unit, category_id,
         category_name, storage_location_id, storage_location_name AS location_name,
         reorder_level, on_hand, batch_count, nearest_expiry, status`;
const alerts = `
  WITH batch_stock AS MATERIALIZED (SELECT * FROM v_batch_stock),
  item_units AS (SELECT item_id, sum(on_hand) AS on_hand FROM batch_stock GROUP BY item_id)
  SELECT CASE WHEN COALESCE(s.on_hand, 0) = 0 THEN 'OUT' ELSE 'LOW' END AS type,
         i.id AS item_id, i.name, i.sku, COALESCE(s.on_hand, 0)::float8 AS on_hand,
         NULL::uuid AS batch_id, NULL::text AS batch_number, NULL::text AS expiry_date
  FROM items i LEFT JOIN item_units s ON s.item_id = i.id
  WHERE i.is_active AND (COALESCE(s.on_hand, 0) = 0 OR s.on_hand BETWEEN 1 AND i.reorder_level)
  UNION ALL
  SELECT CASE WHEN b.expiry_date < ${today} THEN 'EXPIRED_WITH_STOCK'
              ELSE 'NEAR_EXPIRY' END, i.id, i.name, i.sku, s.on_hand::float8,
         b.id, b.batch_number::text, b.expiry_date::text
  FROM batches b JOIN batch_stock s ON s.batch_id = b.id
  JOIN items i ON i.id = b.item_id
  WHERE s.on_hand > 0
    AND b.expiry_date <= ${today} + COALESCE((SELECT near_expiry_days FROM settings WHERE id = 1), 90)`;
const alertOrder = `array_position(ARRAY['${alertTypes.join("','")}'], type),
  expiry_date NULLS LAST, name, item_id, batch_id`;
const recent = `
  SELECT t.id, t.txn_type, t.qty_change, t.occurred_at, t.item_id, t.receipt_id,
         i.name AS item_name, b.batch_number, u.full_name AS performed_by_name
  FROM transactions t JOIN items i ON i.id = t.item_id
  JOIN batches b ON b.id = t.batch_id JOIN users u ON u.id = t.performed_by
  ORDER BY t.occurred_at DESC, t.id DESC LIMIT 10`;

const settingColumns = [
  "clinic_name",
  "near_expiry_days",
  "adjustment_approval_units",
  "adjustment_approval_percent",
  "dpo_name",
  "dpo_email",
] as const;
const settingsFields = settingColumns.join(", ");

export function createStock(database: Pool) {
  async function paged(
    source: string,
    order: string,
    args: unknown[],
    pagination: Page,
    pageSource = "SELECT * FROM selected",
  ) {
    const { page, page_size } = pagination;
    const {
      rows: [result],
    } = await database.query(
      `WITH filtered AS (${source}),
       selected AS MATERIALIZED (
         SELECT * FROM filtered ORDER BY ${order}
         LIMIT $${args.length + 1} OFFSET $${args.length + 2}
       ), page AS (${pageSource})
       SELECT (SELECT count(*)::int FROM filtered) AS total,
              COALESCE((SELECT jsonb_agg(to_jsonb(page) ORDER BY ${order}) FROM page), '[]') AS data`,
      [...args, page_size, (page - 1) * page_size],
    );
    return {
      data: result.data,
      meta: { page, page_size, total: result.total },
    };
  }

  return {
    items(query: Page & StockFilters) {
      const source = query.status ? itemSource : itemReferences;
      const fields = query.status
        ? stockItemFields
        : "id AS item_id, catalog.*";
      const { where, args, order } = stockSelection(query);
      return paged(
        `SELECT ${fields} FROM (${source}) catalog ${where}`,
        order,
        args,
        query,
        query.status
          ? undefined
          : `SELECT ${stockItemFields} FROM (${selectedItemStock}) catalog`,
      );
    },
    batches(
      query: Page & {
        expired?: boolean;
        with_stock?: boolean;
        expiring_within_days?: number;
      },
    ) {
      return paged(
        `SELECT b.id AS batch_id, b.item_id, i.name, b.batch_number,
                b.expiry_date::text AS expiry_date, s.on_hand::float8 AS on_hand
         FROM batches b JOIN v_batch_stock s ON s.batch_id = b.id
         JOIN items i ON i.id = b.item_id
         WHERE ($1::boolean IS NULL OR COALESCE(b.expiry_date < ${today}, false) = $1)
           AND (s.on_hand > 0) = $2::boolean
           AND ($3::int IS NULL OR b.expiry_date BETWEEN ${today} AND ${today} + $3)`,
        "expiry_date NULLS LAST, name, batch_id",
        [query.expired, query.with_stock, query.expiring_within_days],
        query,
      );
    },
    alerts(query: Page & { type?: string }) {
      return paged(
        `SELECT * FROM (${alerts}) active_alerts WHERE ($1::text IS NULL OR type = $1)`,
        alertOrder,
        [query.type],
        query,
      );
    },
    async dashboard() {
      const {
        rows: [result],
      } = await database.query(`
        WITH active_alerts AS (${alerts}), recent AS (${recent})
        SELECT (SELECT jsonb_build_object(
          'OUT', count(*) FILTER (WHERE type = 'OUT'),
          'LOW', count(*) FILTER (WHERE type = 'LOW'),
          'NEAR_EXPIRY', count(*) FILTER (WHERE type = 'NEAR_EXPIRY'),
          'EXPIRED_WITH_STOCK', count(*) FILTER (WHERE type = 'EXPIRED_WITH_STOCK')
        ) FROM active_alerts) AS counts,
        COALESCE((SELECT jsonb_agg(to_jsonb(top) ORDER BY ${alertOrder})
          FROM (SELECT * FROM active_alerts ORDER BY ${alertOrder} LIMIT 10) top), '[]') AS alerts,
        COALESCE((SELECT jsonb_agg(to_jsonb(recent) ORDER BY occurred_at DESC, id DESC)
          FROM recent), '[]') AS transactions,
        COALESCE((SELECT near_expiry_days FROM settings WHERE id = 1), 90) AS near_expiry_days`);
      return result;
    },
    async settings() {
      const {
        rows: [result],
      } = await database.query(
        `SELECT ${settingsFields}, 'PHP' AS currency FROM settings WHERE id = 1`,
      );
      return result;
    },
    async updateSettings(
      input: Partial<Record<(typeof settingColumns)[number], string | number>>,
      actor: string,
      ip?: string,
    ) {
      const client = await database.connect();
      try {
        await client.query("BEGIN");
        const {
          rows: [before],
        } = await client.query(
          `SELECT ${settingsFields} FROM settings WHERE id = 1 FOR UPDATE`,
        );
        if (!before) {
          await client.query("ROLLBACK");
          return undefined;
        }
        const changes = settingColumns.filter(
          (column) => input[column] !== undefined,
        );
        const {
          rows: [after],
        } = await client.query(
          `UPDATE settings SET ${changes.map((column, index) => `${column} = $${index + 1}`).join(", ")}
           WHERE id = 1 RETURNING ${settingsFields}`,
          changes.map((column) => input[column]),
        );
        await client.query(
          `INSERT INTO audit_log (entity, entity_id, action, before_data, after_data, performed_by, ip_address)
           VALUES ('settings', '1', 'UPDATE', $1, $2, $3, $4)`,
          [before, after, actor, ip],
        );
        await client.query("COMMIT");
        return { ...after, currency: "PHP" };
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },
  };
}
