import type { Pool, PoolClient } from "pg";

export type CatalogTable =
  "categories" | "storage_locations" | "suppliers" | "items";
export type Values = Record<string, string | number | boolean | null>;
type CatalogRow = Values & { id: string };
export interface CatalogQuery {
  page: number;
  page_size: number;
  sort: "name" | "-name";
  q?: string;
  category_id?: string;
  status?: "OK" | "LOW" | "OUT";
  include_inactive?: boolean;
}

export const itemReferences = `
  SELECT i.*, c.name AS category_name, s.name AS storage_location_name
  FROM items i
  JOIN categories c ON c.id = i.category_id
  LEFT JOIN storage_locations s ON s.id = i.storage_location_id
`;

function withItemStock(source: string, stockJoin: string) {
  return `
  SELECT i.*,
    stock.on_hand::float8 AS on_hand, stock.batch_count::float8 AS batch_count,
    stock.nearest_expiry::text AS nearest_expiry,
    CASE WHEN stock.on_hand = 0 THEN 'OUT'
         WHEN stock.on_hand > 0 AND stock.on_hand <= i.reorder_level THEN 'LOW' ELSE 'OK' END AS status
  FROM (${source}) i ${stockJoin}`;
}

export const itemSource = withItemStock(
  itemReferences,
  "JOIN v_item_stock stock ON stock.item_id = i.id",
);

// Read ledger rows for the visible items after filtering and pagination.
export const selectedItemStock = withItemStock(
  "SELECT * FROM selected",
  `CROSS JOIN LATERAL (
    SELECT COALESCE(sum(batch.on_hand), 0)::bigint AS on_hand,
           count(*) FILTER (WHERE batch.on_hand > 0) AS batch_count,
           min(batch.expiry_date) FILTER (WHERE batch.on_hand > 0) AS nearest_expiry
    FROM (
      SELECT b.expiry_date, COALESCE(sum(t.qty_change), 0) AS on_hand
      FROM batches b LEFT JOIN transactions t ON t.batch_id = b.id
      WHERE b.item_id = i.id
      GROUP BY b.id
    ) batch
  ) stock`,
);

export function createCatalog(database: Pool) {
  async function list(table: CatalogTable, query: CatalogQuery) {
    const filters: string[] = [];
    const values: (string | number)[] = [];
    function filter(sql: (parameter: string) => string, value: string) {
      values.push(value);
      filters.push(sql("$" + values.length));
    }
    if (table === "items") {
      if (!query.include_inactive) filters.push("is_active");
      if (query.category_id)
        filter((p) => `category_id = ${p}`, query.category_id);
      if (query.status) filter((p) => `status = ${p}`, query.status);
      if (query.q) {
        filter(
          (p) => `(lower(name) LIKE lower(${p})
          OR lower(generic_name) LIKE lower(${p})
          OR lower(sku::text) LIKE lower(${p})
          OR lower(category_name) LIKE lower(${p}))`,
          "%" + query.q.replace(/[\\%_]/g, "\\$&") + "%",
        );
      }
    } else if (table === "suppliers" && query.q) {
      filter((p) => `strpos(lower(name), lower(${p})) > 0`, query.q);
    }
    const pageBeforeStock = table === "items" && !query.status;
    const source =
      table === "items"
        ? `(${pageBeforeStock ? itemReferences : itemSource}) AS catalog_items`
        : table;
    const where = filters.length ? "WHERE " + filters.join(" AND ") : "";
    const order = query.sort === "-name" ? "name DESC, id" : "name ASC, id";
    const limit = "$" + (values.length + 1);
    const offset = "$" + (values.length + 2);
    const selected = `SELECT * FROM matches ORDER BY ${order} LIMIT ${limit} OFFSET ${offset}`;
    const { rows } = await database.query<{
      data: CatalogRow[];
      total: number;
    }>(
      `WITH matches AS (SELECT * FROM ${source} ${where}),
          selected AS MATERIALIZED (${selected}),
          page AS (${pageBeforeStock ? selectedItemStock : "SELECT * FROM selected"})
       SELECT COALESCE((SELECT jsonb_agg(to_jsonb(page) ORDER BY ${order}) FROM page), '[]') AS data,
          (SELECT count(*)::int FROM matches) AS total`,
      [...values, query.page_size, (query.page - 1) * query.page_size],
    );
    const result = rows[0]!;
    return {
      data: result.data,
      meta: {
        page: query.page,
        page_size: query.page_size,
        total: result.total,
      },
    };
  }

  async function findItem(
    id: string,
    connection: Pick<Pool, "query"> = database,
  ) {
    const { rows } = await connection.query<CatalogRow>(
      `SELECT * FROM (${itemSource}) AS catalog_items WHERE id = $1`,
      [id],
    );
    return rows[0];
  }

  async function write(
    table: CatalogTable,
    actor: string,
    ipAddress: string | undefined,
    action: "CREATE" | "UPDATE" | "DEACTIVATE" | "DELETE",
    fields: Values,
    id?: string,
  ) {
    const connection = await database.connect();
    try {
      await connection.query("BEGIN");
      const before = id
        ? (
            await connection.query<CatalogRow>(
              `SELECT * FROM ${table} WHERE id = $1 FOR UPDATE`,
              [id],
            )
          ).rows[0]
        : undefined;
      if (id && !before) {
        await connection.query("ROLLBACK");
        return undefined;
      }
      const after = await mutate(connection, table, action, fields, id);
      const entityId = after?.id ?? before!.id;
      await connection.query(
        "INSERT INTO audit_log (entity, entity_id, action, before_data, after_data, performed_by, ip_address) VALUES ($1,$2,$3,$4,$5,$6,$7)",
        [
          table,
          entityId,
          action,
          before ?? null,
          after ?? null,
          actor,
          ipAddress,
        ],
      );
      const result =
        table === "items"
          ? await findItem(entityId, connection)
          : (after ?? before);
      await connection.query("COMMIT");
      return result;
    } catch (error) {
      await connection.query("ROLLBACK");
      throw error;
    } finally {
      connection.release();
    }
  }

  return {
    list,
    write,
    async detail(id: string) {
      const { rows } = await database.query(
        `SELECT item.*,
           COALESCE(batch.data, '[]'::jsonb) AS batches,
           COALESCE(movement.data, '[]'::jsonb) AS transactions,
           movement.last_movement_at
         FROM (${itemSource}) item
         LEFT JOIN LATERAL (
           SELECT jsonb_agg(jsonb_build_object(
             'id', b.id, 'batch_number', b.batch_number, 'expiry_date', b.expiry_date,
             'on_hand', stock.on_hand, 'weighted_average_cost_centavos', b.weighted_average_cost_centavos,
             'receipt_history', COALESCE(history.data, '[]'::jsonb)
           ) ORDER BY b.expiry_date NULLS LAST, b.id) AS data
           FROM batches b JOIN v_batch_stock stock ON stock.batch_id = b.id
           LEFT JOIN LATERAL (
             SELECT jsonb_agg(jsonb_build_object(
               'id', r.id, 'received_on', r.received_on,
               'delivery_reference', r.delivery_reference, 'supplier_name', s.name
             ) ORDER BY r.received_on DESC, r.id) AS data
             FROM receipts r LEFT JOIN suppliers s ON s.id = r.supplier_id
             WHERE EXISTS (SELECT 1 FROM transactions t WHERE t.batch_id = b.id AND t.receipt_id = r.id)
           ) history ON true WHERE b.item_id = item.id
         ) batch ON true
         LEFT JOIN LATERAL (
           SELECT jsonb_agg(to_jsonb(t) ORDER BY t.occurred_at DESC, t.id) AS data,
             max(t.occurred_at) AS last_movement_at
           FROM transactions t WHERE t.item_id = item.id
         ) movement ON true WHERE item.id = $1`,
        [id],
      );
      return rows[0];
    },
    async lookup(code: string) {
      const { rows } = await database.query<CatalogRow>(
        `SELECT * FROM (${itemSource}) AS catalog_items
         WHERE is_active AND (sku OPERATOR(public.=) $1::public.citext OR barcode = $1::text)
         LIMIT 2`,
        [code],
      );
      return rows;
    },
    async identityUnavailable(
      field: "sku" | "barcode",
      value: string,
      itemId?: string,
    ) {
      const predicate =
        field === "sku"
          ? "sku OPERATOR(public.=) $1::public.citext"
          : "barcode = $1::text";
      const { rows } = await database.query<{ unavailable: boolean }>(
        `SELECT EXISTS (SELECT 1 FROM items WHERE ${predicate} AND id IS DISTINCT FROM $2::uuid) AS unavailable`,
        [value, itemId ?? null],
      );
      return rows[0]!.unavailable;
    },
  };
}

async function mutate(
  connection: PoolClient,
  table: CatalogTable,
  action: "CREATE" | "UPDATE" | "DEACTIVATE" | "DELETE",
  fields: Values,
  id?: string,
) {
  if (action === "DELETE") {
    await connection.query(`DELETE FROM ${table} WHERE id = $1`, [id]);
    return undefined;
  }
  // Field names come from the strict schemas at the catalog route boundary.
  const keys = Object.keys(fields);
  const values = Object.values(fields);
  const parameters = keys.map((_key, index) => "$" + (index + 1));
  const { rows } =
    action === "CREATE"
      ? await connection.query<CatalogRow>(
          `INSERT INTO ${table} (${keys.join(", ")}) VALUES (${parameters.join(", ")}) RETURNING *`,
          values,
        )
      : await connection.query<CatalogRow>(
          `UPDATE ${table} SET ${keys.map((key, index) => key + " = " + parameters[index]).join(", ")},
          updated_at = now() WHERE id = $${values.length + 1} RETURNING *`,
          [...values, id],
        );
  return rows[0]!;
}
