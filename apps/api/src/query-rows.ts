import type { Pool, QueryResultRow } from "pg";

export const csvCursorQueryTimeoutMs = 15_000;

export async function* queryRows<Row extends QueryResultRow>(
  database: Pool,
  sql: string,
  values: unknown[],
  {
    signal,
    queryTimeoutMs,
  }: { signal?: AbortSignal; queryTimeoutMs?: number } = {},
) {
  signal?.throwIfAborted();
  const client = await database.connect();
  if (signal?.aborted) {
    client.release();
    signal.throwIfAborted();
  }
  const abort = () => client.release(true);
  signal?.addEventListener("abort", abort, { once: true });
  function query(text: string, values?: unknown[]) {
    const config = { text, values, query_timeout: queryTimeoutMs };
    return client.query<Row>(config);
  }
  try {
    await query("BEGIN READ ONLY");
    await query("DECLARE export_rows NO SCROLL CURSOR FOR " + sql, values);
    for (;;) {
      signal?.throwIfAborted();
      const { rows } = await query("FETCH 500 FROM export_rows");
      if (!rows.length) break;
      yield* rows;
    }
  } finally {
    let reset = false;
    try {
      if (!signal?.aborted) {
        await query("ROLLBACK");
        reset = true;
      }
    } finally {
      signal?.removeEventListener("abort", abort);
      if (!signal?.aborted) client.release(!reset);
    }
  }
}
