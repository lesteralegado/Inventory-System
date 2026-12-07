import type { Pool, PoolClient } from "pg";
import { needsApproval } from "./approval-threshold.js";
import { confirmMovement } from "./movement-confirmations.js";

type Movement = {
  confirmation_id?: string;
  batch_id: string;
  qty_change: number;
  reason: string;
  note?: string | null;
  type: "ADJUST" | "DISPOSE";
};
type Status = "PENDING" | "APPROVED" | "REJECTED";
interface Approval {
  id: string;
  status: Status;
  requested_by: string;
  requested_txn_type: Movement["type"];
  batch_id: string;
  qty_change: number;
  reason: string;
  request_note: string | null;
}
interface Actor {
  id: string;
  ip?: string;
}

export class MovementError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: object,
  ) {
    super(message);
  }
}

export async function transaction<T>(
  database: Pool,
  run: (connection: PoolClient) => Promise<T>,
) {
  const connection = await database.connect();
  try {
    await connection.query("BEGIN");
    const result = await run(connection);
    await connection.query("COMMIT");
    return result;
  } catch (error) {
    await connection.query("ROLLBACK");
    throw error;
  } finally {
    connection.release();
  }
}

export async function lockBatch(connection: PoolClient, batchId: string) {
  const item = await connection.query(
    "SELECT i.id FROM items i JOIN batches b ON b.item_id=i.id WHERE b.id=$1 FOR UPDATE OF i",
    [batchId],
  );
  if (!item.rowCount)
    throw new MovementError(404, "NOT_FOUND", "Batch not found");
  const {
    rows: [batch],
  } = await connection.query<{
    item_id: string;
    weighted_average_cost_centavos: string;
  }>(
    "SELECT item_id, weighted_average_cost_centavos FROM batches WHERE id=$1 FOR UPDATE",
    [batchId],
  );
  const {
    rows: [stock],
  } = await connection.query<{ on_hand: string }>(
    "SELECT on_hand FROM v_batch_stock WHERE batch_id=$1",
    [batchId],
  );
  return {
    itemId: batch!.item_id,
    cost: batch!.weighted_average_cost_centavos,
    onHand: BigInt(stock!.on_hand),
  };
}

export function checkBalance(onHand: bigint, change: number) {
  if (onHand + BigInt(change) < 0n)
    throw new MovementError(
      409,
      "INSUFFICIENT_STOCK",
      "Movement would make the batch balance negative",
      { available: Number(onHand), requested: Math.abs(change) },
    );
}

async function apply(
  connection: PoolClient,
  actor: Actor,
  batch: Awaited<ReturnType<typeof lockBatch>>,
  movement: Movement,
  approvalId?: string,
) {
  const { rows } = await connection.query(
    `INSERT INTO transactions (txn_type,item_id,batch_id,qty_change,unit_cost_centavos,reason,note,approval_id,performed_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *,unit_cost_centavos::float8 AS unit_cost_centavos`,
    [
      movement.type,
      batch.itemId,
      movement.batch_id,
      movement.qty_change,
      batch.cost,
      movement.reason,
      movement.note,
      approvalId,
      actor.id,
    ],
  );
  return rows[0];
}

async function audit(
  connection: PoolClient,
  actor: Actor,
  id: string,
  action: string,
  status: Status,
) {
  await connection.query(
    "INSERT INTO audit_log (entity,entity_id,action,after_data,performed_by,ip_address) VALUES ('approvals',$1,$2,$3,$4,$5)",
    [id, action, { status }, actor.id, actor.ip],
  );
}

export function createMovements(database: Pool) {
  return {
    async submit(actor: Actor, { confirmation_id, ...movement }: Movement) {
      return transaction(database, (connection) =>
        confirmMovement(
          connection,
          actor.id,
          confirmation_id,
          movement,
          () =>
            new MovementError(
              409,
              "CONFLICT",
              "Confirmation belongs to a different movement",
            ),
          async () => {
            const batch = await lockBatch(connection, movement.batch_id);
            checkBalance(batch.onHand, movement.qty_change);
            const {
              rows: [settings],
            } = await connection.query<{
              adjustment_approval_units: number;
              adjustment_approval_percent: number;
            }>(
              "SELECT adjustment_approval_units, adjustment_approval_percent FROM settings WHERE id=1",
            );
            if (
              !needsApproval(
                movement.qty_change,
                batch.onHand,
                settings?.adjustment_approval_units ?? 10,
                settings?.adjustment_approval_percent ?? 10,
              )
            ) {
              return {
                pending: false,
                data: await apply(connection, actor, batch, movement),
              };
            }
            const {
              rows: [approval],
            } = await connection.query<Approval>(
              `INSERT INTO approvals (requested_by,batch_id,requested_txn_type,qty_change,reason,request_note)
           VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
              [
                actor.id,
                movement.batch_id,
                movement.type,
                movement.qty_change,
                movement.reason,
                movement.note,
              ],
            );
            await audit(connection, actor, approval!.id, "CREATE", "PENDING");
            return { pending: true, data: approval };
          },
        ),
      );
    },
    async list(status: Status) {
      const { rows } = await database.query(
        `SELECT a.*, requester.full_name AS requester_name, i.name AS item_name, i.sku, i.unit, b.batch_number,
                s.on_hand::float8 AS on_hand, t.id AS transaction_id
         FROM approvals a JOIN users requester ON requester.id=a.requested_by
         JOIN batches b ON b.id=a.batch_id JOIN items i ON i.id=b.item_id
         JOIN v_batch_stock s ON s.batch_id=b.id
         LEFT JOIN transactions t ON t.approval_id=a.id
         WHERE a.status=$1 ORDER BY a.requested_at DESC,a.id`,
        [status],
      );
      return rows;
    },
    async decide(
      actor: Actor,
      id: string,
      decision: "APPROVED" | "REJECTED",
      note?: string,
      expectedOnHand?: number,
    ) {
      return transaction(database, async (connection) => {
        const {
          rows: [approval],
        } = await connection.query<Approval>(
          "SELECT * FROM approvals WHERE id=$1 FOR UPDATE",
          [id],
        );
        if (!approval)
          throw new MovementError(404, "NOT_FOUND", "Approval not found");
        if (approval.requested_by === actor.id)
          throw new MovementError(
            403,
            "FORBIDDEN",
            "A different manager or administrator must decide this request",
          );
        if (approval.status !== "PENDING")
          throw new MovementError(
            409,
            "CONFLICT",
            "This request has already been decided",
          );
        let applied: object | undefined;
        if (decision === "APPROVED") {
          const batch = await lockBatch(connection, approval.batch_id);
          if (
            expectedOnHand !== undefined &&
            batch.onHand !== BigInt(expectedOnHand)
          )
            throw new MovementError(
              409,
              "CONFLICT",
              "The batch balance changed. Refresh requests to review the current quantity.",
            );
          checkBalance(batch.onHand, approval.qty_change);
          applied = await apply(
            connection,
            actor,
            batch,
            {
              batch_id: approval.batch_id,
              qty_change: approval.qty_change,
              reason: approval.reason,
              note: approval.request_note,
              type: approval.requested_txn_type,
            },
            id,
          );
        }
        const {
          rows: [updated],
        } = await connection.query<Approval>(
          "UPDATE approvals SET status=$1, decided_by=$2, decided_at=now(), decision_note=$3 WHERE id=$4 RETURNING *",
          [decision, actor.id, note, id],
        );
        await audit(
          connection,
          actor,
          id,
          decision === "APPROVED" ? "APPROVE" : "REJECT",
          decision,
        );
        return { ...updated, transaction: applied };
      });
    },
  };
}
