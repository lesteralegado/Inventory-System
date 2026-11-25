import type { Pool, QueryResultRow } from "pg";

export async function* queryRows<Row extends QueryResultRow>(
  database: Pool,
  sql: string,
  values: unknown[],
) {
  const client = await database.connect();
  try {
    await client.query("BEGIN READ ONLY");
    await client.query(
      "DECLARE export_rows NO SCROLL CURSOR FOR " + sql,
      values,
    );
    for (;;) {
      const { rows } = await client.query<Row>("FETCH 500 FROM export_rows");
      if (!rows.length) break;
      yield* rows;
    }
  } finally {
    let reset = false;
    try {
      await client.query("ROLLBACK");
      reset = true;
    } finally {
      client.release(!reset);
    }
  }
}
