import { randomUUID } from "node:crypto";
import express, { Router, type Response } from "express";
import { z } from "zod";

const maxBytes = 5_000_000;
const lifetime = 24 * 60 * 60 * 1000;
export class CsvImportConflict extends Error {}

export type RowError = { row: number; field: string; message: string };
type Preview<T> = {
  owner: string;
  expires: number;
  rows: { row: number; item: T }[];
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
export function parseCsv(text: string) {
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

export function createCsvImportRoutes<T>({
  path,
  columns,
  filename,
  validate,
  describe,
  commit,
  conflictMessage,
}: {
  path: string;
  columns: readonly string[];
  filename: string;
  validate: (
    records: ReturnType<typeof parseCsv>,
  ) => Promise<Pick<Preview<T>, "rows" | "errors">>;
  describe: (item: T) => object;
  commit: (
    id: string,
    owner: string,
    items: T[],
    excluded: number,
    ip?: string,
  ) => Promise<object | undefined>;
  conflictMessage: string;
}) {
  const router = Router();
  const previews = new Map<string, Preview<T>>();
  router.use(path, (_req, res, next) => {
    if (res.locals.permissions.includes("import")) return next();
    fail(res, 403, "Import requires an administrator or manager");
  });
  router.get(path + "/template", (req, res) => {
    if (!z.strictObject({}).safeParse(req.query).success)
      return fail(res, 400, "Check the query fields");
    res
      .type("text/csv")
      .attachment(filename)
      .send(columns.join(",") + "\r\n");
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
          Array.from(parts.keys()).length !== 1 ||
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
          throw new Error("Use the CSV template and add at least one row");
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
      const result = await validate(records);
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
          ...describe(item),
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
      const result = await commit(
        id,
        preview.owner,
        preview.rows.map(({ item }) => item),
        new Set(preview.errors.map(({ row }) => row)).size,
        req.ip,
      );
      previews.delete(id);
      res.json({ imported: preview.rows.length, ...result });
    } catch (error) {
      if (
        error instanceof CsvImportConflict ||
        (typeof error === "object" &&
          error &&
          "code" in error &&
          ["23505", "23503"].includes(String(error.code)))
      ) {
        return fail(res, 409, conflictMessage);
      }
      throw error;
    } finally {
      preview.committing = false;
    }
  });
  return router;
}
