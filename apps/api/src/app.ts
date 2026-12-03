import express from "express";
import helmet from "helmet";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type { ErrorRequestHandler } from "express";
import type { Pool } from "pg";
import { createAuth } from "./auth.js";
import { browserDiagnostics } from "./browser-diagnostics.js";

export function createApp({
  checkDatabase,
  auth,
  webRoot,
  trustProxy = "loopback",
  secureTransport = false,
  isShuttingDown,
}: {
  checkDatabase: () => Promise<boolean>;
  auth?: { database: Pool; secret: string; secure: boolean };
  webRoot?: string;
  trustProxy?: string | number;
  secureTransport?: boolean;
  isShuttingDown?: () => boolean;
}) {
  const app = express();
  app.disable("x-powered-by");
  if (auth?.secure) app.set("trust proxy", trustProxy);
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          connectSrc: ["'self'"],
          imgSrc: ["'self'", "data:", "blob:"],
          upgradeInsecureRequests: secureTransport ? [] : null,
        },
      },
      strictTransportSecurity: secureTransport ? undefined : false,
    }),
  );
  app.use((_request, response, next) => {
    response.set("X-Request-ID", randomUUID());
    next();
  });
  app.use((_request, response, next) => {
    if (!isShuttingDown?.()) return next();
    response
      .set({ "Cache-Control": "no-store", Connection: "close" })
      .status(503)
      .json({
        error: {
          code: "SERVICE_UNAVAILABLE",
          message: "Service is restarting",
        },
      });
  });
  app.get("/api/v1/health", async (_request, response) => {
    const healthy = await checkDatabase().catch(() => {
      console.error({
        event: "database_health_check_failed",
        requestId: response.get("X-Request-ID"),
      });
      return false;
    });
    response.set("Cache-Control", "no-store");
    response.status(healthy ? 200 : 503).json({
      status: healthy ? "ok" : "unavailable",
      db: healthy ? "ok" : "unavailable",
    });
  });
  app.use("/api/_diagnostics", browserDiagnostics());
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
  if (webRoot) {
    app.use(express.static(webRoot));
    app.get(/^(?!\/api(?:\/|$))[^.]*$/, (req, res, next) => {
      if (!req.accepts("html")) return next();
      res
        .set("Cache-Control", "no-cache")
        .sendFile(join(webRoot, "index.html"));
    });
  }
  const handleError: ErrorRequestHandler = (
    error: unknown,
    _req,
    res,
    next,
  ) => {
    if (res.headersSent) {
      console.error({
        event: "response_interrupted",
        requestId: res.get("X-Request-ID"),
      });
      return next(new Error("Response interrupted"));
    }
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
    if (!malformed)
      console.error({
        event: "request_failed",
        requestId: res.get("X-Request-ID"),
      });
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
