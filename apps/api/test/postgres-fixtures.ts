import { readFile } from "node:fs/promises";
import type { Pool } from "pg";

export async function initializeTestSchema(
  database: Pool,
  schema: string,
  migrations?: readonly string[],
) {
  if (!migrations) {
    const journal: { entries: { tag: string }[] } = JSON.parse(
      await readFile(
        new URL("../drizzle/meta/_journal.json", import.meta.url),
        "utf8",
      ),
    );
    migrations = journal.entries.map(({ tag }) => tag);
  }
  const connection = await database.connect();
  try {
    await connection.query("BEGIN");
    // Different test schemas share PostgreSQL extensions and roles.
    await connection.query("SELECT pg_advisory_xact_lock(93641275)");
    await connection.query(`CREATE SCHEMA "${schema}"`);
    for (const migration of migrations) {
      const sql = await readFile(
        new URL(`../drizzle/${migration}.sql`, import.meta.url),
        "utf8",
      );
      await connection.query(sql);
    }
    await connection.query("COMMIT");
  } catch (error) {
    await connection.query("ROLLBACK");
    throw error;
  } finally {
    connection.release();
  }
}
