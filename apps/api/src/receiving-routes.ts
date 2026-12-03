import { Router, type Response } from "express";
import type { Pool } from "pg";
import { z } from "zod";
import { createReceiving, ReceiptError } from "./receiving.js";

const text = (length: number) =>
  z
    .string()
    .trim()
    .max(length)
    .transform((value) => value || null)
    .nullable()
    .optional();
const emptyQuery = z.strictObject({});
const receipt = z.strictObject({
  confirmation_id: z.uuid().optional(),
  delivery_reference: text(200),
  supplier_id: z.uuid().nullable().optional(),
  received_on: z.iso.date().optional(),
  notes: text(4000),
  lines: z
    .array(
      z.strictObject({
        item_id: z.uuid(),
        batch_number: z.string().trim().min(1).max(200),
        expiry_date: z.iso.date().nullable().optional(),
        quantity: z.number().int().min(1).max(2147483647),
        unit_cost_centavos: z
          .number()
          .int()
          .min(0)
          .max(Number.MAX_SAFE_INTEGER),
      }),
    )
    .min(1)
    .max(50),
});

function validate<T>(schema: z.ZodType<T>, input: unknown, res: Response) {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  res.status(400).json({
    error: {
      code: "VALIDATION_ERROR",
      message: "Check the receiving fields",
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

function respond(res: Response, data: unknown, kind: string) {
  if (data !== undefined) res.json(data);
  else
    res
      .status(404)
      .json({ error: { code: "NOT_FOUND", message: kind + " not found" } });
}

export function createReceivingRoutes(database: Pool) {
  const router = Router();
  const receiving = createReceiving(database);
  router.param("id", (_req, res, next, value) => {
    if (validate(z.uuid(), value, res)) next();
  });
  router.post("/receipts", async (req, res) => {
    if (!res.locals.permissions.includes("move")) {
      res.status(403).json({
        error: { code: "FORBIDDEN", message: "Insufficient permissions" },
      });
      return;
    }
    const input = validate(receipt, req.body, res);
    if (!input) return;
    try {
      res.status(201).json(await receiving.receive(res.locals.user.id, input));
    } catch (error) {
      if (!(error instanceof ReceiptError)) throw error;
      res.status(error.status).json({
        error: {
          code: error.status === 409 ? "CONFLICT" : "VALIDATION_ERROR",
          message: error.message,
          details: [{ path: error.path, message: error.message }],
        },
      });
    }
  });
  router.get("/receipts/:id", async (req, res) => {
    if (!validate(emptyQuery, req.query, res)) return;
    respond(res, await receiving.receipt(req.params.id), "Receipt");
  });
  router.get("/batches/:id", async (req, res) => {
    if (!validate(emptyQuery, req.query, res)) return;
    respond(res, await receiving.batch(req.params.id), "Batch");
  });
  router.get("/items/:id/batches", async (req, res) => {
    const query = validate(
      z.strictObject({ include_empty: z.enum(["true", "false"]).optional() }),
      req.query,
      res,
    );
    if (query)
      respond(
        res,
        await receiving.batches(req.params.id, query.include_empty === "true"),
        "Item",
      );
  });
  return router;
}
