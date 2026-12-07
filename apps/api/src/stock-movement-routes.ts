import { adjustmentReasons, disposalReasons } from "@clinic-inventory/shared";
import { Router, type Response } from "express";
import type { Pool } from "pg";
import { z } from "zod";
import { createMovements, MovementError } from "./stock-movements.js";

const note = z
  .string()
  .trim()
  .max(1000)
  .transform((value) => value || null)
  .optional();
const batchFields = {
  batch_id: z.uuid(),
  confirmation_id: z.uuid().optional(),
  note,
};
const requireOtherNote = (value: { reason: string; note?: string | null }) =>
  value.reason !== "other" || Boolean(value.note);
const adjustment = z
  .strictObject({
    ...batchFields,
    qty_change: z
      .number()
      .int()
      .min(-2147483647)
      .max(2147483647)
      .refine((quantity) => quantity !== 0),
    reason: z.enum(adjustmentReasons),
  })
  .refine(requireOtherNote, {
    path: ["note"],
    message: "Enter a note for Other",
  });
const disposal = z
  .strictObject({
    ...batchFields,
    quantity: z.number().int().min(1).max(2147483647),
    reason: z.enum(disposalReasons),
  })
  .refine(requireOtherNote, {
    path: ["note"],
    message: "Enter a note for Other",
  });
const status = z.strictObject({
  status: z.enum(["PENDING", "APPROVED", "REJECTED"]).default("PENDING"),
});
const reject = z.strictObject({
  decision_note: z.string().trim().min(1).max(1000),
});

function validated<T>(schema: z.ZodType<T>, value: unknown) {
  const parsed = schema.safeParse(value);
  if (parsed.success) return parsed.data;
  throw new MovementError(
    400,
    "VALIDATION_ERROR",
    "Check the stock movement fields",
    parsed.error.issues.map(({ path, message }) => ({
      path: path.join("."),
      message,
    })),
  );
}

export function createStockMovementRoutes(database: Pool) {
  const router = Router();
  const movements = createMovements(database);
  router.use(
    ["/adjustments", "/disposals", "/approvals"],
    (_req, res, next) => {
      if (res.locals.permissions.includes("adjust")) return next();
      res.status(403).json({
        error: { code: "FORBIDDEN", message: "Insufficient permissions" },
      });
    },
  );
  router.post("/adjustments", async (req, res) => {
    const input = validated(adjustment, req.body);
    const result = await movements.submit(
      { id: res.locals.user.id, ip: req.ip },
      { ...input, type: "ADJUST" },
    );
    res.status(result.pending ? 202 : 201).json(result.data);
  });
  router.post("/disposals", async (req, res) => {
    const { quantity, ...input } = validated(disposal, req.body);
    const result = await movements.submit(
      { id: res.locals.user.id, ip: req.ip },
      { ...input, type: "DISPOSE", qty_change: -quantity },
    );
    res.status(result.pending ? 202 : 201).json(result.data);
  });
  router.get("/approvals", async (req, res) => {
    res.json(await movements.list(validated(status, req.query).status));
  });
  router.post("/approvals/:id/approve", async (req, res) => {
    const id = validated(z.uuid(), req.params.id);
    const { expected_on_hand } = validated(
      z.strictObject({
        expected_on_hand: z.number().int().nonnegative().optional(),
      }),
      req.body ?? {},
    );
    res.json(
      await movements.decide(
        { id: res.locals.user.id, ip: req.ip },
        id,
        "APPROVED",
        undefined,
        expected_on_hand,
      ),
    );
  });
  router.post("/approvals/:id/reject", async (req, res) => {
    const id = validated(z.uuid(), req.params.id);
    const input = validated(reject, req.body);
    res.json(
      await movements.decide(
        { id: res.locals.user.id, ip: req.ip },
        id,
        "REJECTED",
        input.decision_note,
      ),
    );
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
