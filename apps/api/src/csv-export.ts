import type { Response } from "express";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { Pool } from "pg";

const csvType = "text/csv; charset=utf-8";

function csvHeader(columns: readonly string[]) {
  return "\uFEFF" + columns.join(",") + "\r\n";
}

function csvRecord(values: unknown[]) {
  return (
    values
      .map((value) => {
        if (value == null) return "";
        if (typeof value === "number" || typeof value === "bigint")
          return String(value);
        const text =
          value instanceof Date ? value.toISOString() : String(value);
        const safe = /^[\t\r\n]|^\s*[=+@-]/.test(text) ? "'" + text : text;
        return '"' + safe.replaceAll('"', '""') + '"';
      })
      .join(",") + "\r\n"
  );
}

async function* csvChunks(
  rows: AsyncIterable<unknown[]> | Iterable<unknown[]>,
) {
  let chunk = "";
  for await (const row of rows) {
    chunk += csvRecord(row);
    if (chunk.length >= 32_768) {
      yield chunk;
      chunk = "";
    }
  }
  if (chunk) yield chunk;
}

export async function streamCsv(
  response: Response,
  name: string,
  columns: readonly string[],
  rows?: AsyncIterable<unknown[]> | Iterable<unknown[]>,
  beforeSend?: () => Promise<void>,
) {
  if (response.destroyed) return;
  if (!rows) {
    response
      .attachment(name + ".csv")
      .type(csvType)
      .end();
    return;
  }
  const chunks = csvChunks(rows);
  try {
    const first = await chunks.next();
    if (response.destroyed) return;
    await beforeSend?.();
    if (response.destroyed) return;
    async function* contents() {
      yield csvHeader(columns);
      if (!first.done) yield first.value;
      yield* chunks;
    }
    response.attachment(name + ".csv").type(csvType);
    await pipeline(Readable.from(contents(), { objectMode: false }), response);
  } finally {
    await chunks.return(undefined);
  }
}

export async function auditExport(
  database: Pool,
  name: string,
  actor: string,
  ip?: string,
) {
  await database.query(
    "INSERT INTO audit_log (entity,entity_id,action,performed_by,ip_address) VALUES ('exports',$1,'EXPORT',$2,$3)",
    [name, actor, ip],
  );
}
