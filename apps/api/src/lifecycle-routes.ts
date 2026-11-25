import { Router, type Response } from "express";
import type { Pool } from "pg";
import { z } from "zod";
import { auditAccess } from "./access-audit.js";
import { createLifecycle } from "./lifecycle.js";
import { newPassword } from "./password-policy.js";
import type { User } from "./users.js";

const full_name = z.string().trim().min(1).max(200);
const email = z.email().trim().max(254);
const role = z.enum(["ADMIN", "MANAGER", "STAFF", "VIEWER"]);
const temporary_password = newPassword;
const profile = z
  .strictObject({ full_name: full_name.optional(), email: email.optional() })
  .refine((value) => Object.keys(value).length > 0);
const edit = z
  .strictObject({
    full_name: full_name.optional(),
    role: role.optional(),
    is_active: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0);
const create = z.strictObject({ full_name, email, role, temporary_password });
const reset = z.strictObject({ temporary_password });
const change = z
  .strictObject({
    current_password: z.string().min(1).max(1024),
    new_password: newPassword,
  })
  .refine((body) => body.current_password !== body.new_password, {
    path: ["new_password"],
    message: "Choose a password different from your current password.",
  });

function fail(res: Response, status: number, code: string, message: string) {
  res.status(status).json({ error: { code, message } });
}
function input<T>(
  schema: z.ZodType<T>,
  data: unknown,
  res: Response,
): T | undefined {
  const result = schema.safeParse(data);
  if (result.success) return result.data;
  res.status(400).json({
    error: {
      code: "VALIDATION_ERROR",
      message: "Check the submitted fields",
      details: result.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    },
  });
}
export function userResponse(user: User) {
  const { credential_version: discarded, ...publicUser } = user;
  void discarded;
  return publicUser;
}

export function createLifecycleRoutes(database: Pool) {
  const router = Router();
  const users = createLifecycle(database);
  function send(
    res: Response,
    result: Awaited<ReturnType<typeof users.update>>,
  ) {
    if (result.status === 404) fail(res, 404, "NOT_FOUND", "User not found");
    else if (result.status === 403)
      fail(res, 403, "FORBIDDEN", "Account change rejected");
    else res.json(userResponse(result.user));
  }
  router.post("/auth/change-password", async (req, res) => {
    const body = input(change, req.body, res);
    if (!body) return;
    const user: User = res.locals.user;
    const result = await users.password(
      user.id,
      user.id,
      body.new_password,
      body.current_password,
    );
    if (result.status === 403)
      return fail(res, 403, "FORBIDDEN", "Current password is incorrect.");
    if (result.status !== 200) return send(res, result);
    await new Promise<void>((resolve, reject) =>
      req.session.destroy((error) => (error ? reject(error) : resolve())),
    );
    res.sendStatus(204);
  });
  router.use((_req, res, next) => {
    const user: User = res.locals.user;
    if (!user.must_change_password) return next();
    fail(res, 403, "FORBIDDEN", "Change your temporary password to continue");
  });
  router.get("/auth/privacy-notice", async (req, res) => {
    if (!input(z.strictObject({}), req.query, res)) return;
    const notice = await users.notice();
    if (!notice)
      return fail(res, 503, "INTERNAL_ERROR", "Privacy notice is unavailable");
    res.json(notice);
  });
  router.post("/auth/privacy-notice/acknowledge", async (req, res) => {
    if (!input(z.strictObject({}), req.body ?? {}, res)) return;
    const user: User = res.locals.user;
    if (user.privacy_acknowledged_at) {
      res.json(userResponse(user));
      return;
    }
    send(res, await users.acknowledge(user.id));
  });
  router.patch("/auth/me", async (req, res) => {
    const body = input(profile, req.body, res);
    if (!body) return;
    const user: User = res.locals.user;
    send(res, await users.update(user.id, user.id, body));
  });
  router.use("/users", (_req, res, next) => {
    if (res.locals.permissions.includes("users")) return next();
    fail(res, 403, "FORBIDDEN", "Administrator access required");
  });
  router.param("id", (_req, res, next, value) => {
    if (input(z.uuid(), value, res)) next();
  });
  router.get("/users", async (req, res) => {
    if (!input(z.strictObject({}), req.query, res)) return;
    const entries = (await users.list()).map(userResponse);
    if (req.method === "GET")
      await auditAccess(
        database,
        "users",
        "directory",
        res.locals.user.id,
        req.ip,
      );
    res.json(entries);
  });
  router.post("/users", async (req, res) => {
    const body = input(create, req.body, res);
    if (body)
      res
        .status(201)
        .json(userResponse(await users.create(res.locals.user.id, body)));
  });
  router.patch("/users/:id", async (req, res) => {
    const body = input(edit, req.body, res);
    if (body)
      send(res, await users.update(res.locals.user.id, req.params.id, body));
  });
  router.post("/users/:id/reset-password", async (req, res) => {
    const body = input(reset, req.body, res);
    if (body)
      send(
        res,
        await users.password(
          res.locals.user.id,
          req.params.id,
          body.temporary_password,
        ),
      );
  });
  return router;
}
