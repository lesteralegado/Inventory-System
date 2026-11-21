import { randomUUID } from "node:crypto";
import express, { Router, type Response } from "express";
import type { Pool } from "pg";
import { z } from "zod";
import { item } from "./catalog-routes.js";

const columns = [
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
const header = columns.join(",");
const maxBytes = 5_000_000;
const lifetime = 24 * 60 * 60 * 1000;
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
type RowError = { row: number; field: string; message: string };
type Preview = {
  owner: string;
  expires: number;
  rows: { row: number; item: Item }[];
  errors: RowError[];
  committing: boolean;
};
const commitRequest = z.strictObject({ exclude_invalid: z.boolean() });

function fail(res: Response, status: number, message: string) {
  const code =
    status === 403
      ? "FORBIDDEN"
      : status === 404
        ? "NOT_FOUND"
        : status === 409
          ? "CONFLICT"
          : "VALIDATION_ERROR";
  res.status(status).json({ error: { code, message } });
}

// Match a whole CSV field and its delimiter, including quoted newlines and escaped quotes.
function parseCsv(text: string) {
  const field = /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r\n|\n|\r|$)/gy;
  const records: { row: number; values: string[] }[] = [];
  let row = 1;
  let line = 1;
  let values: string[] = [];
  let offset = 0;
  while (offset < text.length) {
    const match = field.exec(text);
    if (!match) throw new Error("Malformed CSV near line " + line);
    const [, quoted, plain, delimiter] = match;
    values.push(
      quoted === undefined ? (plain ?? "") : quoted.replaceAll('""', '"'),
    );
    offset = field.lastIndex;
    line += (match[0].match(/\r\n|\r|\n/g) ?? []).length;
    if (delimiter !== "," || offset === text.length) {
      if (delimiter === ",") values.push("");
      if (values.length > 1 || values[0]?.trim()) records.push({ row, values });
      row = line;
      values = [];
    }
  }
  return records;
}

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
  const rows: Preview["rows"] = [];
  const errors: RowError[] = [];
  for (const { row, values } of records) {
    const addError = (field: string, message: string) =>
      errors.push({ row, field, message });
    if (
      values.length !== columns.length ||
      values.some((value) => value.includes("\0"))
    ) {
      addError("row", "Use the template columns and remove invalid characters");
      continue;
    }
    const { category, storage_location, ...raw } = Object.fromEntries(
      columns.map((column, index) => [column, values[index]?.trim() ?? ""]),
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

class ImportConflict extends Error {}

async function writeImport(
  database: Pool,
  id: string,
  preview: Preview,
  ip?: string,
) {
  const connection = await database.connect();
  try {
    await connection.query("BEGIN");
    const locationIds = [
      ...new Set(
        preview.rows.flatMap(({ item }) =>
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
        throw new ImportConflict();
    }
    for (const { item } of preview.rows) {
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
          imported: preview.rows.length,
          excluded: new Set(preview.errors.map(({ row }) => row)).size,
        },
        preview.owner,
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
  const router = Router();
  const previews = new Map<string, Preview>();
  const path = "/import/items";
  router.use(path, (_req, res, next) => {
    if (res.locals.permissions.includes("import")) return next();
    fail(res, 403, "Import requires an administrator or manager");
  });
  router.get(path + "/template", (_req, res) => {
    res
      .type("text/csv")
      .attachment("items-template.csv")
      .send(header + "\r\n");
  });
  router.post(
    path + "/preview",
    express.raw({ type: "multipart/form-data", limit: maxBytes + 16_384 }),
    async (req, res) => {
      let records: ReturnType<typeof parseCsv>;
      try {
        if (!Buffer.isBuffer(req.body)) throw new Error("Choose a CSV file");
        const parts = await new Request("http://localhost", {
          method: "POST",
          headers: { "content-type": req.get("Content-Type") ?? "" },
          body: new Uint8Array(req.body),
        }).formData();
        const file = parts.get("file");
        if (
          parts.getAll("file").length !== 1 ||
          typeof file !== "object" ||
          !file ||
          !/\.csv$/i.test(file.name)
        )
          throw new Error("Choose one CSV file");
        if (file.size > maxBytes)
          return fail(res, 413, "Choose a CSV file no larger than 5 MB");
        const source = new TextDecoder("utf-8", { fatal: true }).decode(
          await file.arrayBuffer(),
        );
        records = parseCsv(source);
        const headings = records.shift()?.values;
        if (
          headings?.length !== columns.length ||
          columns.some((column, index) => headings[index] !== column) ||
          !records.length
        )
          throw new Error(
            "Use the item CSV template and add at least one item",
          );
      } catch (error) {
        return fail(
          res,
          400,
          error instanceof Error &&
            /^(Choose|Use|Malformed)/.test(error.message)
            ? error.message
            : "Upload a valid UTF-8 CSV file",
        );
      }
      const result = await validateRows(database, records);
      const id = randomUUID();
      const owner: string = res.locals.user.id;
      for (const [key, preview] of previews) {
        if (preview.owner === owner && !preview.committing)
          previews.delete(key);
      }
      previews.set(id, {
        ...result,
        owner,
        expires: Date.now() + lifetime,
        committing: false,
      });
      const expire = setTimeout(() => previews.delete(id), lifetime);
      expire.unref();
      res.json({
        import_id: id,
        valid_rows: result.rows.map(({ row, item }) => ({
          row,
          sku: item.sku,
          name: item.name,
        })),
        errors: result.errors,
      });
    },
  );
  router.post(path + "/:import_id/commit", async (req, res) => {
    const input = commitRequest.safeParse(req.body);
    if (!input.success)
      return fail(res, 400, "Confirm whether to exclude invalid rows");
    const id = req.params.import_id;
    if (typeof id !== "string") return fail(res, 404, "Preview unavailable");
    const preview = previews.get(id);
    if (
      !preview ||
      preview.owner !== res.locals.user.id ||
      preview.expires <= Date.now()
    )
      return fail(
        res,
        404,
        "Preview expired or unavailable. Upload the file again",
      );
    if (preview.committing)
      return fail(res, 409, "Import is already in progress");
    if (
      !preview.rows.length ||
      (preview.errors.length && !input.data.exclude_invalid)
    )
      return fail(
        res,
        400,
        "Correct the CSV or explicitly exclude invalid rows",
      );
    preview.committing = true;
    try {
      await writeImport(database, id, preview, req.ip);
      previews.delete(id);
      res.json({ imported: preview.rows.length });
    } catch (error) {
      if (
        error instanceof ImportConflict ||
        (typeof error === "object" &&
          error &&
          "code" in error &&
          ["23505", "23503"].includes(String(error.code)))
      ) {
        return fail(
          res,
          409,
          "The catalog changed since preview. Upload the CSV again to check for conflicts",
        );
      }
      throw error;
    } finally {
      preview.committing = false;
    }
  });
  return router;
}
