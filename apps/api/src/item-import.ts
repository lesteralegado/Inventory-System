import type { Pool } from "pg";
import { z } from "zod";
import { item } from "./catalog-routes.js";
import {
  createCsvImportRoutes,
  CsvImportConflict,
  type RowError,
  type parseCsv,
} from "./csv-import.js";

export const itemCsvColumns = [
  "sku",
  "barcode",
  "name",
  "generic_name",
  "category",
  "unit",
  "reorder_level",
  "storage_location",
  "has_expiry",
  "is_controlled",
  "notes",
] as const;
const boolean = z
  .enum(["true", "false"])
  .transform((value) => value === "true");
const csvItem = item
  .omit({ category_id: true, storage_location_id: true })
  .extend({
    reorder_level: z
      .string()
      .regex(/^\d+$/)
      .transform(Number)
      .pipe(item.shape.reorder_level),
    has_expiry: boolean,
    is_controlled: boolean,
  });
type Item = z.output<typeof item>;

async function validateRows(
  database: Pool,
  records: ReturnType<typeof parseCsv>,
) {
  const [categories, locations, items] = await Promise.all([
    database.query<{ id: string; name: string }>(
      "SELECT id,name FROM categories",
    ),
    database.query<{ id: string; code: string }>(
      "SELECT id,code FROM storage_locations WHERE is_active",
    ),
    database.query<{ sku: string; barcode: string | null }>(
      "SELECT sku,barcode FROM items",
    ),
  ]);
  const categoryIds = new Map(
    categories.rows.map(({ name, id }) => [name, id]),
  );
  const locationIds = new Map(locations.rows.map(({ code, id }) => [code, id]));
  const skus = new Set(items.rows.map(({ sku }) => sku.toLowerCase()));
  const barcodes = new Set(items.rows.map(({ barcode }) => barcode));
  const rows: { row: number; item: Item }[] = [];
  const errors: RowError[] = [];
  for (const { row, values } of records) {
    const addError = (field: string, message: string) =>
      errors.push({ row, field, message });
    if (
      values.length !== itemCsvColumns.length ||
      values.some((value) => value.includes("\0"))
    ) {
      addError("row", "Use the template columns and remove invalid characters");
      continue;
    }
    const { category, storage_location, ...raw } = Object.fromEntries(
      itemCsvColumns.map((column, index) => [
        column,
        values[index]?.trim() ?? "",
      ]),
    );
    const previousErrorCount = errors.length;
    const parsed = csvItem.safeParse(raw);
    if (!parsed.success) {
      for (const issue of parsed.error.issues)
        addError(issue.path.join("."), issue.message);
    }

    const categoryId = category ? categoryIds.get(category) : undefined;
    const locationId = storage_location
      ? locationIds.get(storage_location)
      : null;
    const sku = raw.sku?.toLowerCase() ?? "";
    if (!categoryId) addError("category", "Enter an existing category name");
    if (locationId === undefined)
      addError("storage_location", "Active storage location does not exist");
    if (skus.has(sku)) addError("sku", "SKU is already in use");
    if (raw.barcode && barcodes.has(raw.barcode))
      addError("barcode", "Barcode is already in use");
    if (!parsed.success || errors.length !== previousErrorCount || !categoryId)
      continue;
    const fields = parsed.data;
    skus.add(sku);
    if (fields.barcode) barcodes.add(fields.barcode);
    rows.push({
      row,
      item: {
        ...fields,
        category_id: categoryId,
        storage_location_id: locationId,
      },
    });
  }
  return { rows, errors };
}

async function writeImport(
  database: Pool,
  id: string,
  owner: string,
  items: Item[],
  excluded: number,
  ip?: string,
) {
  const connection = await database.connect();
  try {
    await connection.query("BEGIN");
    const locationIds = [
      ...new Set(
        items.flatMap((item) =>
          item.storage_location_id ? [item.storage_location_id] : [],
        ),
      ),
    ];
    if (locationIds.length) {
      const activeLocations = await connection.query(
        "SELECT id FROM storage_locations WHERE id = ANY($1::uuid[]) AND is_active ORDER BY id FOR SHARE",
        [locationIds],
      );
      if (activeLocations.rowCount !== locationIds.length)
        throw new CsvImportConflict();
    }
    for (const item of items) {
      await connection.query(
        `INSERT INTO items (sku,barcode,name,generic_name,category_id,unit,reorder_level,storage_location_id,has_expiry,is_controlled,notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          item.sku,
          item.barcode,
          item.name,
          item.generic_name,
          item.category_id,
          item.unit,
          item.reorder_level,
          item.storage_location_id,
          item.has_expiry,
          item.is_controlled,
          item.notes,
        ],
      );
    }
    await connection.query(
      "INSERT INTO audit_log (entity,entity_id,action,after_data,performed_by,ip_address) VALUES ('items',$1,'IMPORT',$2,$3,$4)",
      [
        id,
        {
          imported: items.length,
          excluded,
        },
        owner,
        ip,
      ],
    );
    await connection.query("COMMIT");
  } catch (error) {
    await connection.query("ROLLBACK");
    throw error;
  } finally {
    connection.release();
  }
}

export function createItemImportRoutes(database: Pool) {
  return createCsvImportRoutes<Item>({
    path: "/import/items",
    columns: itemCsvColumns,
    filename: "items-template.csv",
    validate: (records) => validateRows(database, records),
    describe: ({ sku, name }) => ({ sku, name }),
    async commit(id, owner, items, excluded, ip) {
      await writeImport(database, id, owner, items, excluded, ip);
      return undefined;
    },
    conflictMessage:
      "The catalog changed since preview. Upload the CSV again to check for conflicts",
  });
}
