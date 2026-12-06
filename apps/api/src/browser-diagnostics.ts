import express from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";

const failure = z.strictObject({
  status: z.number().int().min(500).max(599),
  requestId: z.uuidv4().optional(),
});

export function browserDiagnostics() {
  const router = express.Router();
  router.post(
    "/",
    (request, response, next) => {
      response.set("Cache-Control", "no-store");
      const origin = request.get("Origin");
      if (!origin || origin !== process.env.APP_URL) {
        response.sendStatus(403);
        return;
      }
      next();
    },
    rateLimit({ windowMs: 60_000, limit: 20, legacyHeaders: false }),
    express.json({ limit: "512b" }),
    (request, response) => {
      const result = failure.safeParse(request.body);
      if (!result.success) {
        response.sendStatus(400);
        return;
      }
      console.error({ event: "browser_api_failure", ...result.data });
      response.sendStatus(204);
    },
  );
  return router;
}
