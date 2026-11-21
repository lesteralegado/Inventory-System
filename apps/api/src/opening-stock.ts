import type { Pool } from "pg";
import { z } from "zod";
import {
  createCsvImportRoutes,
  CsvImportConflict,
  type RowError,
  type parseCsv,
} from "./csv-import.js";
import {
  createReceiving,
  ReceiptError,
  type ReceiptLine,
} from "./receiving.js";

const columns = [
  "sku",
  "batch_number",
  "expiry_date",
  "quantity",
  "unit_cost_centavos",
] as const;
const integer = (min: number, max: number) =>
  z
    .string()
    .regex(/^\d+$/, "Enter a whole number")
    .transform(Number)
    .pipe(z.number().int().min(min).max(max));
const schema = z.strictObject({
  sku: z.string().min(1).max(200),
  batch_number: z.string().min(1).max(200),
  expiry_date: z.union([
    z.literal("").transform(() => null),
    z.iso
      .date()
      .refine(
        (date) => date >= "0001-01-01",
        "Enter a date in year 0001 or later",
      ),
  ]),
  quantity: integer(1, 2147483647),
  unit_cost_centavos: integer(0, Number.MAX_SAFE_INTEGER),
});
type OpeningLine = ReceiptLine & { sku: string; name: string };

async function validateRows(
  database: Pool,
  records: ReturnType<typeof parseCsv>,
) {
  const isRecord = ({ values }: { values: string[] }) =>
    values.length === columns.length &&
    values.every((value) => !value.includes("\0"));
  const candidates = records.filter(isRecord);
  const { rows: references } = await database.query<{
    input_sku: string;
    input_batch: string;
    batch_key: string;
    item_id: string;
    sku: string;
    name: string;
    has_expiry: boolean;
    batch_exists: boolean;
    expiry_date: string | null;
  }>(
    `SELECT requested.sku AS input_sku, requested.batch AS input_batch,
      lower(requested.batch) AS batch_key, i.id AS item_id, i.sku, i.name,
      i.has_expiry, b.id IS NOT NULL AS batch_exists, b.expiry_date::text
     FROM (SELECT DISTINCT sku, batch FROM unnest($1::text[], $2::text[]) AS keys(sku, batch)) requested
     JOIN items i ON i.sku OPERATOR(public.=) requested.sku::public.citext AND i.is_active
     LEFT JOIN batches b ON b.item_id = i.id AND b.batch_number OPERATOR(public.=) requested.batch::public.citext`,
    [
      candidates.map(({ values }) => values[0]!.trim()),
      candidates.map(({ values }) => values[1]!.trim()),
    ],
  );
  const pair = (sku: string, batch: string) => sku + "\0" + batch;
  const resolved = new Map(
    references.map((reference) => [
      pair(reference.input_sku, reference.input_batch),
      reference,
    ]),
  );
  const expiries = new Map<string, string | null>();
  const rows: { row: number; item: OpeningLine }[] = [];
  const errors: RowError[] = [];
  for (const record of records) {
    const { row, values } = record;
    const error = (field: string, message: string) =>
      errors.push({ row, field, message });
    if (!isRecord(record)) {
      error("row", "Use the template columns and remove invalid characters");
      continue;
    }
    const raw = Object.fromEntries(
      columns.map((column, index) => [column, values[index]?.trim() ?? ""]),
    );
    const before = errors.length;
    const parsed = schema.safeParse(raw);
    if (!parsed.success) {
      for (const issue of parsed.error.issues)
        error(issue.path.join("."), issue.message);
    }
    const item = resolved.get(pair(raw.sku ?? "", raw.batch_number ?? ""));
    if (!item && raw.sku) error("sku", "Enter the SKU of an active item");
    if (item?.has_expiry && !raw.expiry_date)
      error("expiry_date", "Enter an expiry date for this item");
    if (!item || !parsed.success || errors.length !== before) continue;
    const { batch_number, expiry_date, quantity, unit_cost_centavos } =
      parsed.data;
    const key = pair(item.item_id, item.batch_key);
    const expected = item.batch_exists ? item.expiry_date : expiries.get(key);
    if (expected !== undefined && expected !== expiry_date) {
      error(
        "expiry_date",
        "Expiry date differs from the existing batch or an earlier valid row",
      );
      continue;
    }
    expiries.set(key, expiry_date);
    rows.push({
      row,
      item: {
        item_id: item.item_id,
        sku: item.sku,
        name: item.name,
        batch_number,
        expiry_date,
        quantity,
        unit_cost_centavos,
      },
    });
  }
  return { rows, errors };
}

export function createOpeningStockRoutes(database: Pool) {
  const receiving = createReceiving(database);
  return createCsvImportRoutes<OpeningLine>({
    path: "/import/opening-stock",
    columns,
    filename: "opening-stock-template.csv",
    validate: (records) => validateRows(database, records),
    describe: ({
      sku,
      name,
      batch_number,
      expiry_date,
      quantity,
      unit_cost_centavos,
    }) => ({
      sku,
      name,
      batch_number,
      expiry_date,
      quantity,
      unit_cost_centavos,
    }),
    async commit(id, owner, lines, excluded, ip) {
      try {
        return await receiving.receiveOpeningStock(
          owner,
          lines,
          id,
          excluded,
          ip,
        );
      } catch (error) {
        if (error instanceof ReceiptError) throw new CsvImportConflict();
        throw error;
      }
    },
    conflictMessage:
      "The stock catalog changed since preview. Upload the CSV again to check for conflicts",
  });
}
