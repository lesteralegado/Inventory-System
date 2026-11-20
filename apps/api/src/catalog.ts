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

// Receiving introduces the ledger in Ticket 05. Until then every item starts at zero.
const itemSource = `
  SELECT i.*, c.name AS category_name, s.name AS storage_location_name,
    0 AS on_hand, 'OUT'::text AS status
  FROM items i
  JOIN categories c ON c.id = i.category_id
  LEFT JOIN storage_locations s ON s.id = i.storage_location_id
`;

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
    const source =
      table === "items" ? `(${itemSource}) AS catalog_items` : table;
    const where = filters.length ? "WHERE " + filters.join(" AND ") : "";
    const order = query.sort === "-name" ? "name DESC, id" : "name ASC, id";
    const limit = "$" + (values.length + 1);
    const offset = "$" + (values.length + 2);
    const { rows } = await database.query<{
      data: CatalogRow[];
      total: number;
    }>(
      `WITH matches AS (SELECT * FROM ${source} ${where}),
          page AS (SELECT * FROM matches ORDER BY ${order} LIMIT ${limit} OFFSET ${offset})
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
      const item = await findItem(id);
      return (
        item && {
          ...item,
          batches: [],
          transactions: [],
          last_movement_at: null,
        }
      );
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
