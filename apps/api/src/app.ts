import express from "express";
import type { ErrorRequestHandler } from "express";
import type { Pool } from "pg";
import { createAuth } from "./auth.js";

export function createApp({
  checkDatabase,
  auth,
}: {
  checkDatabase: () => Promise<boolean>;
  auth?: { database: Pool; secret: string; secure: boolean };
}) {
  const app = express();
  app.disable("x-powered-by");
  app.get("/api/v1/health", async (_request, response) => {
    const healthy = await checkDatabase().catch(() => false);
    response.set("Cache-Control", "no-store");
    response.status(healthy ? 200 : 503).json({
      status: healthy ? "ok" : "unavailable",
      db: healthy ? "ok" : "unavailable",
    });
  });
  if (auth?.secure) app.set("trust proxy", "loopback");
  app.use(
    "/api/v1",
    auth
      ? createAuth(auth.database, auth.secret, auth.secure)
      : (_req, res) => {
          res.status(401).json({
            error: { code: "UNAUTHENTICATED", message: "Sign in required" },
          });
        },
  );
  const handleError: ErrorRequestHandler = (
    error: unknown,
    _req,
    res,
    next,
  ) => {
    if (res.headersSent) return next(error);
    if (
      error &&
      typeof error === "object" &&
      "type" in error &&
      error.type === "entity.too.large"
    ) {
      res.status(413).json({
        error: {
          code: "VALIDATION_ERROR",
          message: "Request body is too large",
        },
      });
      return;
    }
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "23505" &&
      "constraint" in error &&
      error.constraint === "users_email_key"
    ) {
      res.status(409).json({
        error: { code: "CONFLICT", message: "Email is already in use" },
      });
      return;
    }
    const malformed = error instanceof SyntaxError;
    res.status(malformed ? 400 : 500).json({
      error: {
        code: malformed ? "VALIDATION_ERROR" : "INTERNAL_ERROR",
        message: malformed
          ? "Invalid request body"
          : "Request could not be completed",
      },
    });
  };
  app.use(handleError);
  return app;
}
