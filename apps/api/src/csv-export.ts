import type { Pool } from "pg";

export function encodeCsv(columns: readonly string[], rows: unknown[][]) {
  return (
    "\uFEFF" +
    [
      columns.join(","),
      ...rows.map((row) =>
        row
          .map((value) => {
            if (value == null) return "";
            if (typeof value === "number" || typeof value === "bigint")
              return String(value);
            const text =
              value instanceof Date ? value.toISOString() : String(value);
            const safe = /^[\t\r\n]|^\s*[=+@-]/.test(text) ? "'" + text : text;
            return '"' + safe.replaceAll('"', '""') + '"';
          })
          .join(","),
      ),
    ].join("\r\n") +
    "\r\n"
  );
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
