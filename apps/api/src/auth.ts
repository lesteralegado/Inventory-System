import { createReportRoutes } from "./report-routes.js";
import { createTransactionRoutes } from "./transaction-routes.js";
import { createStockMovementRoutes } from "./stock-movement-routes.js";
import { createOpeningStockRoutes } from "./opening-stock.js";
import { createIssueRoutes } from "./issue-routes.js";
import { createItemImportRoutes } from "./item-import.js";
import { randomBytes, timingSafeEqual } from "node:crypto";
import connectPgSimple from "connect-pg-simple";
import express, { type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import session from "express-session";
import type { Pool } from "pg";
import { z } from "zod";
import { permissionsFor } from "@clinic-inventory/shared";
import { createUsers } from "./users.js";
import { createLifecycleRoutes, userResponse } from "./lifecycle-routes.js";
import { createCatalogRoutes } from "./catalog-routes.js";
import { createReceivingRoutes } from "./receiving-routes.js";
import { createStockRoutes } from "./stock-routes.js";

declare module "express-session" {
  interface SessionData {
    userId: string;
    issuedAt: number;
    csrf: string;
    credentialVersion: number;
  }
}

const idle = 30 * 60_000;
const absolute = 8 * 60 * 60_000;
const login = z.strictObject({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(1024),
});
const cookie = { sameSite: "lax" as const, path: "/" };
const Store = connectPgSimple(session);

const emptyInput = z.strictObject({});

function validateEmpty(input: unknown, res: Response, message: string) {
  const result = emptyInput.safeParse(input);
  if (result.success) return true;
  res.status(400).json({
    error: {
      code: "VALIDATION_ERROR",
      message,
      details: result.error.issues.flatMap((issue) =>
        issue.code === "unrecognized_keys"
          ? issue.keys.map((path) => ({ path, message: "Unexpected field" }))
          : [{ path: issue.path.join("."), message: issue.message }],
      ),
    },
  });
  return false;
}

function validateSessionRequest(req: Request, res: Response) {
  if (
    req.get("Content-Length") !== "0" &&
    req.is("application/json") === false
  ) {
    res.status(415).json({
      error: {
        code: "UNSUPPORTED_MEDIA_TYPE",
        message: "Use application/json for request bodies",
      },
    });
    return false;
  }
  const body = req.body === undefined ? {} : req.body;
  return validateEmpty(body, res, "Check the submitted fields");
}

export function createAuth(database: Pool, secret: string, secure: boolean) {
  const router = express.Router();
  const users = createUsers(database);
  const cookieOptions = { ...cookie, secure };
  router.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  const parseJson = express.json({ limit: "128kb" });
  router.use(
    session({
      name: "sid",
      store: new Store({
        pool: database,
        createTableIfMissing: true,
        errorLog: () => console.error({ event: "session_store_failed" }),
      }),
      secret,
      resave: false,
      saveUninitialized: false,
      rolling: true,
      cookie: { ...cookieOptions, httpOnly: true, maxAge: idle },
    }),
  );

  router.post(
    "/auth/login",
    rateLimit({
      windowMs: 60_000,
      limit: 10,
      message: {
        error: { code: "RATE_LIMITED", message: "Too many login attempts" },
      },
    }),
    parseJson,
    async (req, res) => {
      if (!validateEmpty(req.query, res, "Check the query fields")) return;
      const input = login.safeParse(req.body);
      if (!input.success) {
        res.status(400).json({
          error: {
            code: "VALIDATION_ERROR",
            message: "Enter a valid email and password",
            details: input.error.issues.map((issue) => ({
              path: issue.path.join("."),
              message: issue.message,
            })),
          },
        });
        return;
      }
      const origin = req.get("Origin");
      if (origin && origin !== process.env.APP_URL) {
        res.status(403).json({
          error: {
            code: "ORIGIN_MISMATCH",
            message: "Unexpected request origin",
          },
        });
        return;
      }
      const result = await users.authenticate(
        input.data.email,
        input.data.password,
        res.get("X-Request-ID"),
      );
      if (result.kind !== "valid") {
        console.info({
          event: result.kind === "locked" ? "login_locked" : "login_rejected",
          requestId: res.get("X-Request-ID"),
        });
        res.status(result.kind === "locked" ? 423 : 401).json({
          error: {
            code:
              result.kind === "locked" ? "ACCOUNT_LOCKED" : "UNAUTHENTICATED",
            message: "Unable to sign in",
          },
        });
        return;
      }
      await new Promise<void>((resolve, reject) =>
        req.session.regenerate((error) => (error ? reject(error) : resolve())),
      );
      req.session.userId = result.user.id;
      req.session.credentialVersion = result.user.credential_version;
      req.session.issuedAt = Date.now();
      req.session.csrf = randomBytes(32).toString("hex");
      await new Promise<void>((resolve, reject) =>
        req.session.save((error) => (error ? reject(error) : resolve())),
      );
      console.info({
        event: "login_succeeded",
        requestId: res.get("X-Request-ID"),
        userId: result.user.id,
      });
      res.cookie("csrf", req.session.csrf, cookieOptions).json({
        ...userResponse(result.user),
        permissions: permissionsFor(result.user.role),
      });
    },
  );

  router.use(async (req, res, next) => {
    const { userId, issuedAt, csrf } = req.session;
    const user =
      userId && issuedAt && Date.now() - issuedAt < absolute
        ? await users.get(userId)
        : undefined;
    if (
      !user ||
      user.credential_version !== (req.session.credentialVersion ?? 0)
    ) {
      if (userId)
        await new Promise<void>((resolve, reject) =>
          req.session.destroy((error) => (error ? reject(error) : resolve())),
        );
      res.status(401).json({
        error: { code: "UNAUTHENTICATED", message: "Sign in required" },
      });
      return;
    }
    if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
      const header = Buffer.from(req.get("X-CSRF-Token") ?? "");
      const expected = Buffer.from(csrf ?? "");
      const cookieValue = req.headers.cookie
        ?.split(";")
        .map((value) => value.trim())
        .find((value) => value.startsWith("csrf="))
        ?.slice(5);
      if (
        !expected.length ||
        cookieValue !== csrf ||
        header.length !== expected.length ||
        !timingSafeEqual(header, expected)
      ) {
        res.status(403).json({
          error: { code: "FORBIDDEN", message: "Invalid CSRF token" },
        });
        return;
      }
    }
    res.locals.user = user;
    res.locals.permissions = permissionsFor(user.role);
    next();
  });
  router.use(
    rateLimit({
      windowMs: 60_000,
      limit: 300,
      keyGenerator: (_req, res) => res.locals.user.id,
      message: {
        error: { code: "RATE_LIMITED", message: "Too many requests" },
      },
    }),
  );
  router.use((req, res, next) => {
    if (
      ["GET", "HEAD", "OPTIONS"].includes(req.method) ||
      validateEmpty(req.query, res, "Check the query fields")
    )
      next();
  });
  router.use(parseJson);
  router.get("/auth/me", (req, res) => {
    if (!validateEmpty(req.query, res, "Check the query fields")) return;
    if (!validateSessionRequest(req, res)) return;
    res.json({
      ...userResponse(res.locals.user),
      permissions: res.locals.permissions,
    });
  });
  router.post("/auth/logout", (req, res, next) => {
    if (!validateSessionRequest(req, res)) return;
    const userId = req.session.userId;
    req.session.destroy((error) => {
      if (error) return next(error);
      console.info({
        event: "logout_succeeded",
        requestId: res.get("X-Request-ID"),
        userId,
      });
      res
        .clearCookie("sid", { ...cookieOptions, httpOnly: true })
        .clearCookie("csrf", cookieOptions)
        .sendStatus(204);
    });
  });
  router.use(createLifecycleRoutes(database));
  router.use(createCatalogRoutes(database));
  router.use(createItemImportRoutes(database));
  router.use(createOpeningStockRoutes(database));
  router.use(createReceivingRoutes(database));
  router.use(createStockRoutes(database));
  router.use(createIssueRoutes(database));
  router.use(createStockMovementRoutes(database));
  router.use(createTransactionRoutes(database));
  router.use(createReportRoutes(database));
  return router;
}
