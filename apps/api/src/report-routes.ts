import { Router, type Request, type Response } from "express";
import type { Pool } from "pg";
import { z } from "zod";
import { auditAccess } from "./access-audit.js";
import { auditExport, streamCsv } from "./csv-export.js";
import { itemCsvColumns } from "./item-import.js";
import { createReports } from "./reports.js";
import { MovementError } from "./stock-movements.js";

const item = ["item_id", "sku", "item_name"];
const dates = z.strictObject({ from: z.iso.date(), to: z.iso.date() });
const ordered = ({ from, to }: { from: string; to: string }) => from <= to;
const rangeError = "End date must be on or after start date";
const empty = z.strictObject({});
const integerFields = new Set([
  "on_hand",
  "value_centavos",
  "quantity_issued",
  "qty_change",
  "value_change_centavos",
]);

export function createReportRoutes(database: Pool) {
  const router = Router();
  const reports = createReports(database);
  function register<T>(
    name: string,
    schema: z.ZodType<T>,
    columns: readonly string[],
    query: (filters: T) => Promise<{
      data: Record<string, unknown>[];
      categories?: Record<string, unknown>[];
      groups?: Record<string, unknown>[];
      total_value_centavos?: string;
    }>,
    report = true,
  ) {
    const exportPath = "/export/" + (report ? "reports/" : "") + name + ".csv";
    const handle =
      (attachment: boolean) => async (req: Request, res: Response) => {
        const { format, ...filtersQuery } = req.query;
        if (
          format !== undefined &&
          (!report || (format !== "json" && format !== "csv"))
        )
          throw new MovementError(
            400,
            "VALIDATION_ERROR",
            "Choose json or csv format",
          );
        const download = attachment || format === "csv";
        if (
          (download || name === "adjustments") &&
          !res.locals.permissions.includes("export")
        )
          throw new MovementError(403, "FORBIDDEN", "Insufficient permissions");
        const filters = schema.safeParse(filtersQuery);
        if (!filters.success)
          throw new MovementError(
            400,
            "VALIDATION_ERROR",
            "Check the report filters",
            filters.error.issues.map(({ path, message }) => ({
              path: path.join("."),
              message,
            })),
          );
        if (download && req.method === "HEAD") {
          await streamCsv(res, name, columns);
          return;
        }
        const result = await query(filters.data);
        if (!download) {
          if (req.method === "GET")
            await auditAccess(
              database,
              "reports",
              name,
              res.locals.user.id,
              req.ip,
            );
          res.json(result);
          return;
        }
        const exportColumns =
          result.categories || result.groups
            ? ["row_type", ...columns]
            : columns;
        function* csvRows() {
          function cells(row: Record<string, unknown>, type?: string) {
            return exportColumns.map((column) => {
              const value = column === "row_type" ? type : row[column];
              return integerFields.has(column) && typeof value === "string"
                ? BigInt(value)
                : value;
            });
          }
          const type = result.categories
            ? "item"
            : result.groups
              ? "transaction"
              : undefined;
          for (const row of result.data) yield cells(row, type);
          if (result.categories) {
            for (const row of result.categories)
              yield cells(row, "category_total");
            yield cells(
              { value_centavos: result.total_value_centavos },
              "grand_total",
            );
          }
          if (result.groups) {
            for (const row of result.groups) yield cells(row, "reason_total");
          }
        }
        await streamCsv(res, name, exportColumns, csvRows(), () =>
          auditExport(database, name, res.locals.user.id, req.ip),
        );
      };
    if (report) router.get("/reports/" + name, handle(false));
    router.get(exportPath, handle(true));
  }
  router.get("/reports/categories", async (req, res) => {
    const filters = empty.safeParse(req.query);
    if (!filters.success)
      throw new MovementError(
        400,
        "VALIDATION_ERROR",
        "Check the report filters",
      );
    res.json(await reports.categories());
  });
  register(
    "valuation",
    z.strictObject({ as_of: z.iso.date(), category_id: z.uuid().optional() }),
    [...item, "category_id", "category_name", "on_hand", "value_centavos"],
    ({ as_of, category_id }) => reports.valuation(as_of, category_id),
  );
  register(
    "usage",
    dates
      .extend({ group_by: z.enum(["item", "destination"]) })
      .refine(ordered, rangeError),
    [...item, "destination", "quantity_issued"],
    ({ from, to, group_by }) => reports.usage(from, to, group_by),
  );
  register(
    "expiry",
    z.strictObject({
      within_days: z
        .string()
        .regex(/^\d+$/)
        .pipe(z.coerce.number<string>().int().min(0).max(36500)),
    }),
    [
      ...item,
      "batch_id",
      "batch_number",
      "expiry_date",
      "on_hand",
      "value_centavos",
    ],
    ({ within_days }) => reports.expiry(within_days),
  );
  register(
    "adjustments",
    dates.refine(ordered, rangeError),
    [
      ...item,
      "transaction_id",
      "batch_number",
      "txn_type",
      "reason",
      "qty_change",
      "value_change_centavos",
      "occurred_at",
      "performed_by_name",
      "approval_id",
    ],
    ({ from, to }) => reports.adjustments(from, to),
  );
  register("items", empty, itemCsvColumns, reports.items, false);
  register(
    "stock",
    empty,
    [
      ...item,
      "category_name",
      "unit",
      "storage_location",
      "reorder_level",
      "on_hand",
    ],
    reports.stock,
    false,
  );
  router.use(
    (
      error: unknown,
      _req: unknown,
      res: import("express").Response,
      next: (error: unknown) => void,
    ) => {
      if (!(error instanceof MovementError)) return next(error);
      res.status(error.status).json({
        error: {
          code: error.code,
          message: error.message,
          details: error.details,
        },
      });
    },
  );
  return router;
}
