import type { Pool, PoolClient } from "pg";
import { allocateFefo, type Allocation, type IssueBatch } from "./fefo.js";
import { confirmMovement } from "./movement-confirmations.js";
import { transaction as withTransaction } from "./stock-movements.js";

interface IssueInput {
  confirmation_id?: string;
  destination: string;
  reference?: string | null;
  line: {
    item_id: string;
    quantity: number;
    batch_id?: string;
    authorized_receiver?: string | null;
    expired_override_reason?: string | null;
  };
  expected_allocation?: { batch_id: string; take: number }[];
}

export class IssueError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: object,
  ) {
    super(message);
  }
}

interface LedgerBatch extends IssueBatch {
  unit_cost_centavos: string;
}

async function readBatches(connection: Pick<Pool, "query">, itemId: string) {
  const { rows } = await connection.query<LedgerBatch>(
    `SELECT b.id AS batch_id,b.batch_number,b.expiry_date::text,s.on_hand::float8 AS available,
        b.weighted_average_cost_centavos AS unit_cost_centavos
      FROM batches b JOIN v_batch_stock s ON s.batch_id=b.id WHERE b.item_id=$1`,
    [itemId],
  );
  return rows;
}

async function todayInManila(connection: Pick<Pool, "query">) {
  const { rows } = await connection.query<{ today: string }>(
    "SELECT ((statement_timestamp() AT TIME ZONE 'Asia/Manila')::date)::text AS today",
  );
  return rows[0]!.today;
}

function shortage(available: number, requested: number) {
  return new IssueError(
    409,
    "INSUFFICIENT_STOCK",
    `Only ${available} available. Requested ${requested}.`,
    { available, requested },
  );
}

async function writeIssue(
  connection: PoolClient,
  actorId: string,
  input: IssueInput,
  allocation: Allocation,
  batch: LedgerBatch,
  reason: string | null,
) {
  const { rows } = await connection.query(
    `INSERT INTO transactions (txn_type,item_id,batch_id,qty_change,unit_cost_centavos,
      reason,destination,reference,authorized_receiver,performed_by)
     VALUES ('ISSUE',$1,$2,$3,$4,$5,$6,$7,$8,$9)
     RETURNING *, unit_cost_centavos::float8 AS unit_cost_centavos`,
    [
      input.line.item_id,
      batch.batch_id,
      -allocation.take,
      batch.unit_cost_centavos,
      reason,
      input.destination,
      input.reference,
      input.line.authorized_receiver,
      actorId,
    ],
  );
  return rows[0];
}

export function createIssuing(database: Pool) {
  return {
    async suggest(itemId: string, quantity: number) {
      const item = await database.query(
        "SELECT id FROM items WHERE id=$1 AND is_active",
        [itemId],
      );
      if (!item.rowCount)
        throw new IssueError(404, "NOT_FOUND", "Active item not found");
      const today = await todayInManila(database);
      const result = allocateFefo(
        await readBatches(database, itemId),
        quantity,
        today,
      );
      if (result.available < quantity)
        throw shortage(result.available, quantity);
      return result.allocations;
    },
    async issue(
      actorId: string,
      canOverrideExpiry: boolean,
      input: IssueInput,
      ip?: string,
    ) {
      const { confirmation_id, ...review } = input;
      const { line, expected_allocation } = review;
      return withTransaction(database, (connection) =>
        confirmMovement(
          connection,
          actorId,
          confirmation_id,
          { type: "ISSUE", ...review },
          () =>
            new IssueError(
              409,
              "CONFLICT",
              "Confirmation belongs to a different movement",
            ),
          async () => {
            const {
              rows: [item],
            } = await connection.query<{ is_controlled: boolean }>(
              "SELECT is_controlled FROM items WHERE id=$1 AND is_active FOR UPDATE",
              [line.item_id],
            );
            if (!item)
              throw new IssueError(404, "NOT_FOUND", "Active item not found");
            if (item.is_controlled && !line.authorized_receiver)
              throw new IssueError(
                400,
                "VALIDATION_ERROR",
                "Enter the authorized clinic staff receiver",
              );
            await connection.query(
              "SELECT id FROM batches WHERE item_id=$1 ORDER BY id FOR UPDATE",
              [line.item_id],
            );
            const today = await todayInManila(connection);
            const batches = await readBatches(connection, line.item_id);
            const batchById = new Map(
              batches.map((batch) => [batch.batch_id, batch]),
            );
            const chosen = line.batch_id
              ? batchById.get(line.batch_id.toLowerCase())
              : undefined;
            if (line.batch_id && !chosen)
              throw new IssueError(
                400,
                "VALIDATION_ERROR",
                "Choose a batch for this item",
              );
            const expired = Boolean(
              chosen?.expiry_date && chosen.expiry_date < today,
            );
            if (
              expired &&
              (!canOverrideExpiry || !line.expired_override_reason)
            )
              throw new IssueError(
                409,
                "EXPIRED_BATCH",
                canOverrideExpiry
                  ? "Enter a reason to issue this expired batch"
                  : "Only a manager or administrator can issue an expired batch",
              );
            if (line.expired_override_reason && !expired)
              throw new IssueError(
                400,
                "VALIDATION_ERROR",
                "An expiry override reason requires selecting an expired batch",
              );
            const result = allocateFefo(
              chosen ? [chosen] : batches,
              line.quantity,
              today,
              expired,
            );
            if (result.available < line.quantity)
              throw shortage(result.available, line.quantity);
            if (result.allocations.length > 1 && !expected_allocation)
              throw new IssueError(
                400,
                "VALIDATION_ERROR",
                "Review and confirm the split across batches",
              );
            if (
              expected_allocation &&
              (expected_allocation.length !== result.allocations.length ||
                result.allocations.some(
                  (allocation, index) =>
                    allocation.batch_id !==
                      expected_allocation[index]?.batch_id.toLowerCase() ||
                    allocation.take !== expected_allocation[index]?.take,
                ))
            )
              throw new IssueError(
                409,
                "CONFLICT",
                "Stock changed since review. Review the batch allocation again.",
              );
            const reason = expired ? line.expired_override_reason! : null;
            const transactions = [];
            for (const allocation of result.allocations) {
              const transaction = await writeIssue(
                connection,
                actorId,
                input,
                allocation,
                batchById.get(allocation.batch_id)!,
                reason,
              );
              transactions.push(transaction);
              if (chosen) {
                await connection.query(
                  "INSERT INTO audit_log (entity,entity_id,action,after_data,performed_by,ip_address) VALUES ('transactions',$1,'ISSUE_OVERRIDE',$2,$3,$4)",
                  [
                    transaction.id,
                    { batch_id: allocation.batch_id, expired },
                    actorId,
                    ip,
                  ],
                );
              }
            }
            return transactions;
          },
        ),
      );
    },
  };
}
