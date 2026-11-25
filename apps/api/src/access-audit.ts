import type { Pool } from "pg";

export async function auditAccess(
  database: Pool,
  entity: "users" | "transactions" | "reports",
  id: string,
  actor: string,
  ip?: string,
) {
  await database.query(
    "INSERT INTO audit_log (entity,entity_id,action,performed_by,ip_address) VALUES ($1,$2,'ACCESS',$3,$4)",
    [entity, id, actor, ip],
  );
}
