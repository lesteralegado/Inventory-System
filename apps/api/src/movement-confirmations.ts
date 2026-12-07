import { createHash } from "node:crypto";
import type { PoolClient } from "pg";

export async function confirmMovement<T>(
  connection: PoolClient,
  actorId: string,
  confirmationId: string | undefined,
  payload: object,
  conflict: () => Error,
  save: () => Promise<T>,
): Promise<T> {
  if (!confirmationId) return save();
  const id = confirmationId.toLowerCase();
  const fingerprint = createHash("sha256")
    .update(JSON.stringify(payload))
    .digest("hex");
  await connection.query(
    "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
    [`movement:${actorId}:${id}`],
  );
  const {
    rows: [prior],
  } = await connection.query<{ fingerprint: string; response: T }>(
    "SELECT fingerprint, response FROM movement_confirmations WHERE actor_id=$1 AND confirmation_id=$2",
    [actorId, id],
  );
  if (prior) {
    if (prior.fingerprint !== fingerprint) throw conflict();
    return prior.response;
  }
  const result = await save();
  await connection.query(
    "INSERT INTO movement_confirmations (actor_id,confirmation_id,fingerprint,response) VALUES ($1,$2,$3,$4::jsonb)",
    [actorId, id, fingerprint, JSON.stringify(result)],
  );
  return result;
}
