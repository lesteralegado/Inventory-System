import type { Pool, QueryResultRow } from "pg";

export async function* queryRows<Row extends QueryResultRow>(
  database: Pool,
  sql: string,
  values: unknown[],
  signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  const client = await database.connect();
  if (signal?.aborted) {
    client.release();
    signal.throwIfAborted();
  }
  const abort = () => client.release(true);
  signal?.addEventListener("abort", abort, { once: true });
  try {
    await client.query("BEGIN READ ONLY");
    await client.query(
      "DECLARE export_rows NO SCROLL CURSOR FOR " + sql,
      values,
    );
    for (;;) {
      signal?.throwIfAborted();
      const { rows } = await client.query<Row>("FETCH 500 FROM export_rows");
      if (!rows.length) break;
      yield* rows;
    }
  } finally {
    let reset = false;
    try {
      if (!signal?.aborted) {
        await client.query("ROLLBACK");
        reset = true;
      }
    } finally {
      signal?.removeEventListener("abort", abort);
      if (!signal?.aborted) client.release(!reset);
    }
  }
}
