import { auditExport, streamCsv } from "./csv-export.js";
import { auditAccess } from "./access-audit.js";
import { Router, type Response } from "express";
import type { Pool } from "pg";
import { z } from "zod";
import { MovementError } from "./stock-movements.js";
import {
  createTransactions,
  transactionCsvColumns,
  transactionTypes,
} from "./transactions.js";

const date = z
  .union([z.iso.date(), z.iso.datetime({ offset: true })])
  .optional();
const historyQuery = z.strictObject({
  from: date,
  to: date,
  type: z.enum(transactionTypes).optional(),
  item_id: z.uuid().optional(),
  batch_id: z.uuid().optional(),
  performed_by: z.uuid().optional(),
  page: z.coerce.number().int().min(1).max(21474836).default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(25),
});
const reverseBody = z.strictObject({
  reason: z.string().trim().min(1).max(1000),
});
const emptyQuery = z.strictObject({});
const maxConcurrentExports = 3;
const exportIdleTimeoutMs = 30_000;
function parse<T>(schema: z.ZodType<T>, input: unknown) {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  throw new MovementError(
    400,
    "VALIDATION_ERROR",
    "Check the transaction fields",
    result.error.issues.map(({ path, message }) => ({
      path: path.join("."),
      message,
    })),
  );
}
function requirePermission(res: Response, permission: string) {
  if (!res.locals.permissions.includes(permission))
    throw new MovementError(403, "FORBIDDEN", "Insufficient permissions");
}

export function createTransactionRoutes(database: Pool) {
  const router = Router();
  const transactions = createTransactions(database);
  // Reserve at least half of the pool for auth, audit writes and ordinary requests.
  const exportLimit = Math.min(
    maxConcurrentExports,
    Math.floor((database.options.max ?? 10) / 2),
  );
  let activeExports = 0;
  router.get("/transactions", async (req, res) => {
    const { page, page_size, ...filters } = parse(historyQuery, req.query);
    res.json(await transactions.list(filters, page, page_size));
  });
  router.get("/transactions/options", async (req, res) => {
    parse(emptyQuery, req.query);
    res.json(await transactions.options());
  });
  router.get("/transactions/:id", async (req, res) => {
    parse(emptyQuery, req.query);
    const id = parse(z.uuid(), req.params.id);
    const row = await transactions.detail(id);
    if (!row)
      throw new MovementError(404, "NOT_FOUND", "Transaction not found");
    if (req.method === "GET")
      await auditAccess(
        database,
        "transactions",
        id,
        res.locals.user.id,
        req.ip,
      );
    res.json(row);
  });
  router.post("/transactions/:id/reverse", async (req, res) => {
    requirePermission(res, "adjust");
    const id = parse(z.uuid(), req.params.id);
    const { reason } = parse(reverseBody, req.body);
    res
      .status(201)
      .json(await transactions.reverse(id, reason, res.locals.user.id, req.ip));
  });
  router.get("/export/transactions.csv", async (req, res) => {
    requirePermission(res, "export");
    const filters = parse(historyQuery, req.query);
    if (res.destroyed) return;
    if (req.method === "HEAD") {
      await streamCsv(res, "transactions", transactionCsvColumns);
      return;
    }
    if (activeExports >= exportLimit)
      throw new MovementError(
        429,
        "RATE_LIMITED",
        "Too many active transaction exports",
      );
    activeExports++;
    const controller = new AbortController();
    const abort = () => controller.abort();
    const expire = () => res.destroy();
    res.once("close", abort);
    const previousTimeout = res.socket?.timeout ?? 0;
    res.setTimeout(exportIdleTimeoutMs, expire);
    try {
      await streamCsv(
        res,
        "transactions",
        transactionCsvColumns,
        transactions.csvRows(filters, controller.signal),
        () => auditExport(database, "transactions", res.locals.user.id, req.ip),
      );
    } catch (error) {
      if (!controller.signal.aborted || res.headersSent) throw error;
    } finally {
      res.removeListener("close", abort);
      res.removeListener("timeout", expire);
      if (!res.destroyed && !res.writableEnded) res.setTimeout(previousTimeout);
      activeExports--;
    }
  });
  router.use(
    (
      error: unknown,
      _req: unknown,
      res: Response,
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
