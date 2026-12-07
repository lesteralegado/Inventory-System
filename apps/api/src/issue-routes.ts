import { Router, type Response } from "express";
import type { Pool } from "pg";
import { z } from "zod";
import { createIssuing, IssueError } from "./issuing.js";

const quantity = z.number().int().min(1).max(2147483647);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => value || null)
    .optional();
const line = z.strictObject({
  item_id: z.uuid(),
  quantity,
  batch_id: z.uuid().optional(),
  authorized_receiver: optionalText(200),
  expired_override_reason: optionalText(500),
});
const request = z.strictObject({
  confirmation_id: z.uuid().optional(),
  destination: z.string().trim().min(1).max(100),
  reference: optionalText(200),
  lines: z.tuple([line]),
  expected_allocation: z
    .array(z.strictObject({ batch_id: z.uuid(), take: quantity }))
    .min(1)
    .optional(),
});
const suggestion = z.strictObject({
  quantity: z.string().regex(/^\d+$/).transform(Number).pipe(quantity),
});
const validate = <T>(schema: z.ZodType<T>, value: unknown) => {
  const parsed = schema.safeParse(value);
  if (parsed.success) return parsed.data;
  throw new IssueError(
    400,
    "VALIDATION_ERROR",
    "Check the issue fields",
    parsed.error.issues.map(({ path, message }) => ({
      path: path.join("."),
      message,
    })),
  );
};

function respondError(error: unknown, res: Response) {
  if (!(error instanceof IssueError)) throw error;
  res.status(error.status).json({
    error: {
      code: error.code,
      message: error.message,
      details: error.details,
    },
  });
}

export function createIssueRoutes(database: Pool) {
  const router = Router();
  const issuing = createIssuing(database);
  router.get("/items/:id/issue-suggestion", async (req, res) => {
    try {
      const id = validate(z.uuid(), req.params.id);
      const query = validate(suggestion, req.query);
      res.json(await issuing.suggest(id, query.quantity));
    } catch (error) {
      respondError(error, res);
    }
  });
  router.post("/issues", async (req, res) => {
    try {
      if (!res.locals.permissions.includes("move"))
        throw new IssueError(403, "FORBIDDEN", "Insufficient permissions");
      const {
        lines: [line],
        ...input
      } = validate(request, req.body);
      const role: string = res.locals.user.role;
      res
        .status(201)
        .json(
          await issuing.issue(
            res.locals.user.id,
            ["MANAGER", "ADMIN"].includes(role),
            { ...input, line },
            req.ip,
          ),
        );
    } catch (error) {
      respondError(error, res);
    }
  });
  return router;
}
