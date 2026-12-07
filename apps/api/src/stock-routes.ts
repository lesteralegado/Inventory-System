import { Router, type Response } from "express";
import type { Pool } from "pg";
import { z } from "zod";
import { alertTypes, createStock } from "./stock.js";

const page = z.strictObject({
  page: z.coerce.number().int().min(1).max(21474836).default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(25),
});
export const stockFilters = z.strictObject({
  sort: z.enum(["name", "-name"]).default("name"),
  status: z.enum(["OK", "LOW", "OUT"]).optional(),
  category_id: z.uuid().optional(),
  storage_location_id: z.uuid().optional(),
  q: z.string().trim().max(200).optional(),
});
const stockQuery = page.extend(stockFilters.shape);
const batchesQuery = page.extend({
  expired: z.stringbool().optional(),
  with_stock: z.stringbool().default(true),
  expiring_within_days: z.coerce.number().int().min(0).max(36500).optional(),
});
const alertsQuery = page.extend({ type: z.enum(alertTypes).optional() });
const emptyQuery = z.strictObject({});
const name = z.string().trim().min(1).max(200);
const settings = z
  .strictObject({
    clinic_name: name,
    dpo_name: name,
    dpo_email: z.string().trim().max(254).pipe(z.email()),
    near_expiry_days: z.number().int().min(0).max(36500),
    adjustment_approval_units: z.number().int().min(0).max(2147483647),
    adjustment_approval_percent: z.number().int().min(0).max(2147483647),
  })
  .partial()
  .refine(
    (value) => Object.keys(value).length > 0,
    "Choose a setting to update",
  );

function validate<T>(schema: z.ZodType<T>, input: unknown, res: Response) {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  res.status(400).json({
    error: {
      code: "VALIDATION_ERROR",
      message: "Check the stock and settings fields",
      details: result.error.issues.flatMap((issue) =>
        issue.code === "unrecognized_keys"
          ? issue.keys.map((key) => ({
              path: [...issue.path, key].join("."),
              message: "Unexpected field",
            }))
          : [{ path: issue.path.join("."), message: issue.message }],
      ),
    },
  });
}

function sendSettings(res: Response, data: unknown) {
  if (data) res.json(data);
  else
    res.status(404).json({
      error: { code: "NOT_FOUND", message: "Clinic settings not found" },
    });
}

export function createStockRoutes(database: Pool) {
  const router = Router();
  const stock = createStock(database);
  router.get("/stock", async (req, res) => {
    const query = validate(stockQuery, req.query, res);
    if (query) res.json(await stock.items(query));
  });
  router.get("/stock/batches", async (req, res) => {
    const query = validate(batchesQuery, req.query, res);
    if (query) res.json(await stock.batches(query));
  });
  router.get("/alerts", async (req, res) => {
    const query = validate(alertsQuery, req.query, res);
    if (query) res.json(await stock.alerts(query));
  });
  router.get("/dashboard", async (req, res) => {
    if (!validate(emptyQuery, req.query, res)) return;
    res.json(await stock.dashboard());
  });
  router.get("/settings", async (req, res) => {
    if (!validate(emptyQuery, req.query, res)) return;
    sendSettings(res, await stock.settings());
  });
  router.patch("/settings", async (req, res) => {
    const user = res.locals.user;
    if (user.role !== "ADMIN") {
      res.status(403).json({
        error: {
          code: "FORBIDDEN",
          message: "Only administrators can update clinic settings",
        },
      });
      return;
    }
    const input = validate(settings, req.body, res);
    if (input)
      sendSettings(res, await stock.updateSettings(input, user.id, req.ip));
  });
  return router;
}
