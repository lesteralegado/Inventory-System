import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";

export interface ReceiptLine {
  item_id: string;
  batch_number: string;
  expiry_date?: string | null;
  quantity: number;
  unit_cost_centavos: number;
}

export interface ReceiptInput {
  confirmation_id?: string;
  delivery_reference?: string | null;
  supplier_id?: string | null;
  received_on?: string;
  notes?: string | null;
  lines: ReceiptLine[];
}

export class ReceiptError extends Error {
  constructor(
    readonly status: 400 | 409,
    readonly path: string,
    message: string,
  ) {
    super(message);
  }
}

function receiptFingerprint(input: ReceiptInput) {
  const reviewed = {
    delivery_reference: input.delivery_reference ?? null,
    supplier_id: input.supplier_id?.toLowerCase() ?? null,
    received_on: input.received_on ?? null,
    notes: input.notes ?? null,
    lines: input.lines.map((line) => ({
      item_id: line.item_id.toLowerCase(),
      batch_number: line.batch_number,
      expiry_date: line.expiry_date ?? null,
      quantity: line.quantity,
      unit_cost_centavos: line.unit_cost_centavos,
    })),
  };
  return createHash("sha256").update(JSON.stringify(reviewed)).digest("hex");
}

const batchSource = `
  SELECT b.id, b.item_id, b.batch_number, b.expiry_date::text AS expiry_date,
    b.received_at, b.created_by, b.created_at, b.updated_at,
    b.weighted_average_cost_centavos::float8 AS weighted_average_cost_centavos,
    stock.on_hand::float8 AS on_hand
  FROM batches b JOIN v_batch_stock stock ON stock.batch_id = b.id
`;

export function createReceiving(database: Pool) {
  async function receipt(
    id: string,
    connection: Pick<Pool, "query"> = database,
  ) {
    const { rows } = await connection.query(
      `SELECT r.id, r.delivery_reference, r.supplier_id, r.received_on::text AS received_on,
         r.notes, r.line_count, r.received_by, r.created_at,
         s.name AS supplier_name, u.full_name AS receiver_name,
         COALESCE(lines.data, '[]'::jsonb) AS lines
       FROM receipts r
       LEFT JOIN suppliers s ON s.id = r.supplier_id
       JOIN users u ON u.id = r.received_by
       LEFT JOIN LATERAL (
         SELECT jsonb_agg(jsonb_build_object(
           'transaction_id', t.id, 'batch_id', t.batch_id, 'item_id', t.item_id,
           'item_name', i.name, 'sku', i.sku, 'batch_number', b.batch_number,
           'expiry_date', b.expiry_date, 'quantity', t.qty_change,
           'unit_cost_centavos', t.unit_cost_centavos, 'occurred_at', t.occurred_at
         ) ORDER BY t.receipt_line) AS data
         FROM transactions t JOIN batches b ON b.id = t.batch_id
         JOIN items i ON i.id = t.item_id
         WHERE t.receipt_id = r.id
       ) lines ON true WHERE r.id = $1`,
      [id],
    );
    return rows[0];
  }

  async function receive(
    actorId: string,
    input: ReceiptInput,
    opening?: { importId: string; excluded: number; ip?: string },
  ) {
    const connection = await database.connect();
    try {
      await connection.query("BEGIN");
      const confirmationId = input.confirmation_id?.toLowerCase();
      const fingerprint = confirmationId ? receiptFingerprint(input) : null;
      if (confirmationId) {
        // Serialize this confirmation before checking the receipt or acquiring batch locks.
        await connection.query(
          "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
          [`receipt:${actorId}:${confirmationId}`],
        );
        const {
          rows: [saved],
        } = await connection.query<{
          id: string;
          confirmation_fingerprint: string;
        }>(
          "SELECT id, confirmation_fingerprint FROM receipts WHERE received_by = $1 AND confirmation_id = $2",
          [actorId, confirmationId],
        );
        if (saved) {
          if (saved.confirmation_fingerprint !== fingerprint)
            throw new ReceiptError(
              409,
              "confirmation_id",
              "This confirmation belongs to a different receipt. Review the delivery again.",
            );
          const result = await receipt(saved.id, connection);
          await connection.query("COMMIT");
          return { receiptIds: [saved.id], result };
        }
      }
      const { rows: dates } = await connection.query<{ today: string }>(
        "SELECT ((now() AT TIME ZONE 'Asia/Manila')::date)::text AS today",
      );
      const today = dates[0]!.today;
      const receivedOn = input.received_on ?? today;
      if (receivedOn > today)
        throw new ReceiptError(
          400,
          "received_on",
          "Received date cannot be in the future",
        );
      if (input.supplier_id) {
        const supplier = await connection.query(
          "SELECT id FROM suppliers WHERE id = $1 AND is_active FOR SHARE",
          [input.supplier_id],
        );
        if (!supplier.rowCount)
          throw new ReceiptError(
            400,
            "supplier_id",
            "Select an active supplier",
          );
      }
      // Acquire item locks in a stable order before touching batches in input order.
      const { rows: items } = await connection.query<{
        id: string;
        has_expiry: boolean;
      }>(
        "SELECT id, has_expiry FROM items WHERE id = ANY($1::uuid[]) AND is_active ORDER BY id FOR UPDATE",
        [input.lines.map((line) => line.item_id)],
      );
      const itemsById = new Map(items.map((item) => [item.id, item]));
      for (const [index, line] of input.lines.entries()) {
        const item = itemsById.get(line.item_id.toLowerCase());
        if (!item)
          throw new ReceiptError(
            400,
            `lines.${index}.item_id`,
            "Select an active item",
          );
        if (item.has_expiry && !line.expiry_date)
          throw new ReceiptError(
            400,
            `lines.${index}.expiry_date`,
            "Enter an expiry date",
          );
        if (!opening && line.expiry_date && line.expiry_date < today)
          throw new ReceiptError(
            400,
            `lines.${index}.expiry_date`,
            "Expiry date is in the past",
          );
      }
      const receiptIds: string[] = [];
      // Every receipt holds at most 50 lines, while the entire CSV commits together.
      for (let start = 0; start < input.lines.length; start += 50) {
        const lines = input.lines.slice(start, start + 50);
        const { rows: headers } = await connection.query<{ id: string }>(
          `INSERT INTO receipts (
             delivery_reference, supplier_id, received_on, notes, received_by, line_count,
             confirmation_id, confirmation_fingerprint
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
          [
            input.delivery_reference,
            input.supplier_id,
            receivedOn,
            input.notes,
            actorId,
            lines.length,
            confirmationId,
            fingerprint,
          ],
        );
        const receiptId = headers[0]!.id;
        receiptIds.push(receiptId);
        for (const [index, line] of lines.entries()) {
          await receiveLine(
            connection,
            line,
            index,
            receiptId,
            actorId,
            input.delivery_reference,
            receivedOn,
            opening ? "Opening balance" : null,
          );
        }
      }
      if (opening) {
        await connection.query(
          "INSERT INTO audit_log (entity,entity_id,action,after_data,performed_by,ip_address) VALUES ('receipts',$1,'IMPORT',$2,$3,$4)",
          [
            opening.importId,
            {
              receipt_ids: receiptIds,
              imported: input.lines.length,
              excluded: opening.excluded,
            },
            actorId,
            opening.ip,
          ],
        );
      }
      const result = opening
        ? undefined
        : await receipt(receiptIds[0]!, connection);
      await connection.query("COMMIT");
      return { receiptIds, result };
    } catch (error) {
      await connection.query("ROLLBACK");
      throw error;
    } finally {
      connection.release();
    }
  }

  return {
    receipt,
    async batches(itemId: string, includeEmpty: boolean) {
      const { rows } = await database.query<{ data: unknown[] }>(
        `SELECT COALESCE((
            SELECT jsonb_agg(to_jsonb(batch) ORDER BY expiry_date NULLS LAST, batch_number, id)
            FROM (${batchSource}
              WHERE b.item_id = i.id AND ($2 OR stock.on_hand > 0)) batch
           ), '[]'::jsonb) AS data FROM items i WHERE i.id = $1`,
        [itemId, includeEmpty],
      );
      return rows[0]?.data;
    },
    async batch(id: string) {
      const { rows } = await database.query(`${batchSource} WHERE b.id = $1`, [
        id,
      ]);
      return rows[0];
    },
    async receive(actorId: string, input: ReceiptInput) {
      const { result } = await receive(actorId, input);
      return result;
    },
    async receiveOpeningStock(
      actorId: string,
      lines: ReceiptLine[],
      importId: string,
      excluded: number,
      ip?: string,
    ) {
      const { receiptIds } = await receive(
        actorId,
        { lines, notes: "Opening balance" },
        { importId, excluded, ip },
      );
      return { receipt_ids: receiptIds };
    },
  };
}

async function receiveLine(
  connection: PoolClient,
  line: ReceiptLine,
  index: number,
  receiptId: string,
  actorId: string,
  reference: string | null | undefined,
  receivedOn: string,
  reason: string | null,
) {
  await connection.query(
    `INSERT INTO batches (item_id, batch_number, expiry_date, weighted_average_cost_centavos, created_by)
     VALUES ($1,$2,$3,$4,$5) ON CONFLICT (item_id, batch_number) DO NOTHING`,
    [
      line.item_id,
      line.batch_number,
      line.expiry_date,
      line.unit_cost_centavos,
      actorId,
    ],
  );
  const { rows } = await connection.query<{
    id: string;
    expiry_date: string | null;
    weighted_average_cost_centavos: string;
  }>(
    `SELECT id, expiry_date::text, weighted_average_cost_centavos FROM batches
     WHERE item_id = $1 AND batch_number OPERATOR(public.=) $2::public.citext FOR UPDATE`,
    [line.item_id, line.batch_number],
  );
  const batch = rows[0]!;
  if (batch.expiry_date !== (line.expiry_date ?? null))
    throw new ReceiptError(
      409,
      `lines.${index}.expiry_date`,
      "Expiry date differs from the existing batch",
    );

  const stock = await connection.query<{ on_hand: string }>(
    "SELECT on_hand FROM v_batch_stock WHERE batch_id = $1",
    [batch.id],
  );
  const priorQuantity = BigInt(stock.rows[0]!.on_hand);
  const quantity = BigInt(line.quantity);
  const totalQuantity = priorQuantity + quantity;
  const totalCost =
    priorQuantity * BigInt(batch.weighted_average_cost_centavos) +
    quantity * BigInt(line.unit_cost_centavos);
  const nextCost = (totalCost + totalQuantity / 2n) / totalQuantity;
  await connection.query(
    "UPDATE batches SET weighted_average_cost_centavos = $1, updated_at = now() WHERE id = $2",
    [nextCost.toString(), batch.id],
  );
  await connection.query(
    `INSERT INTO transactions (txn_type, item_id, batch_id, qty_change, unit_cost_centavos,
         receipt_id, receipt_line, performed_by, reference, occurred_at, reason,
         batch_cost_before_centavos)
     VALUES ('RECEIVE',$1,$2,$3,$4,$5,$6,$7,$8,
       CASE WHEN $9::date = (now() AT TIME ZONE 'Asia/Manila')::date THEN now()
         ELSE $9::date::timestamp AT TIME ZONE 'Asia/Manila' END, $10, $11)`,
    [
      line.item_id,
      batch.id,
      line.quantity,
      line.unit_cost_centavos,
      receiptId,
      index,
      actorId,
      reference,
      receivedOn,
      reason,
      batch.weighted_average_cost_centavos,
    ],
  );
}
