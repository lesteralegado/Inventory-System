import type { Response } from "express";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { Pool } from "pg";
import { MovementError } from "./stock-movements.js";

const csvType = "text/csv; charset=utf-8";
const maxConcurrentExports = 3;
const exportIdleTimeoutMs = 30_000;
const activeExports = new WeakMap<Pool, { count: number }>();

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

export async function streamDatabaseCsv(
  database: Pool,
  response: Response,
  name: string,
  columns: readonly string[],
  rows: (signal: AbortSignal) => AsyncIterable<unknown[]>,
  actor: string,
  ip?: string,
) {
  if (response.destroyed) return;
  // Reserve at least half of the pool for auth, audit writes and ordinary requests.
  const limit = Math.min(
    maxConcurrentExports,
    Math.floor((database.options.max ?? 10) / 2),
  );
  const exports = activeExports.get(database) ?? { count: 0 };
  if (exports.count >= limit)
    throw new MovementError(429, "RATE_LIMITED", "Too many active CSV exports");
  exports.count++;
  activeExports.set(database, exports);
  const controller = new AbortController();
  const abort = () => controller.abort();
  const expire = () => response.destroy();
  const previousTimeout = response.socket?.timeout ?? 0;
  response.once("close", abort);
  response.setTimeout(exportIdleTimeoutMs, expire);
  try {
    await streamCsv(response, name, columns, rows(controller.signal), () =>
      auditExport(database, name, actor, ip),
    );
  } catch (error) {
    if (!controller.signal.aborted || response.headersSent) throw error;
  } finally {
    response.removeListener("close", abort);
    response.removeListener("timeout", expire);
    if (!response.destroyed && !response.writableEnded)
      response.setTimeout(previousTimeout);
    exports.count--;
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
