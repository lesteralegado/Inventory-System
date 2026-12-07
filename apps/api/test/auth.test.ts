import { hash } from "@node-rs/argon2";
import { randomUUID } from "node:crypto";
import pg from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { initializeTestSchema } from "./postgres-fixtures.js";

function cookieValue(cookies: readonly string[], name: string) {
  const prefix = name + "=";
  const cookie = cookies.find((value) => value.startsWith(prefix));
  if (!cookie) throw new Error("Missing " + name + " cookie");
  return cookie.split(";", 1)[0]!.slice(prefix.length);
}

it("rejects an unauthenticated request for the current user", async () => {
  const response = await request(
    createApp({ checkDatabase: async () => true }),
  ).get("/api/v1/auth/me");
  expect(response.status).toBe(401);
});

const databaseUrl = process.env.TEST_DATABASE_URL;
describe.skipIf(!databaseUrl)("PostgreSQL-backed authentication", () => {
  const schema = "auth_test_" + randomUUID().replaceAll("-", "");
  const admin = new pg.Pool({ connectionString: databaseUrl });
  const database = new pg.Pool({
    connectionString: databaseUrl,
    options: "-c search_path=" + schema,
  });
  const applicationDatabase = new pg.Pool({
    connectionString: databaseUrl,
    options: "-c search_path=" + schema + " -c role=inventory_app",
  });
  const createTestApp = () =>
    createApp({
      checkDatabase: async () => true,
      auth: {
        database: applicationDatabase,
        secret: randomUUID(),
        secure: false,
      },
    });
  const app = createTestApp();
  const password = "fixture-password-only";

  beforeAll(async () => {
    await initializeTestSchema(database, schema);
    await database.query(
      "INSERT INTO settings (id, clinic_name, dpo_name, dpo_email) VALUES (1, 'Test clinic', 'Clinic DPO', 'dpo@example.test')",
    );
    for (const email of ["viewer@example.test", "lock@example.test"]) {
      await database.query(
        "INSERT INTO users (full_name, email, password_hash, role) VALUES ($1,$2,$3,'VIEWER')",
        ["Clinic viewer", email, await hash(password)],
      );
    }
  });
  afterAll(async () => {
    await applicationDatabase.end();
    await database.end();
    try {
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    } finally {
      await admin.end();
    }
  });

  it("signs in a viewer, enforces CSRF and permissions, and revokes the session on logout", async () => {
    const agent = request.agent(app);
    const signedIn = await agent
      .post("/api/v1/auth/login")
      .send({ email: "viewer@example.test", password });
    expect(signedIn.status).toBe(200);
    const cookies = signedIn.headers["set-cookie"] as unknown as string[];
    expect(cookies.find((cookie) => cookie.startsWith("sid="))).toContain(
      "HttpOnly",
    );
    const token = cookieValue(cookies, "csrf");
    const logoutPath = "/api/v1/auth/logout";
    const malformed = "{";
    await request(app)
      .post(logoutPath)
      .type("json")
      .send(malformed)
      .expect(401);
    await agent.post(logoutPath).type("json").send(malformed).expect(403);
    await agent
      .post(logoutPath)
      .set("X-CSRF-Token", "invalid")
      .type("json")
      .send(malformed)
      .expect(403);
    await agent
      .post(logoutPath)
      .set("X-CSRF-Token", token)
      .type("json")
      .send(malformed)
      .expect(400);
    expect((await agent.get("/api/v1/auth/me")).body).toMatchObject({
      role: "VIEWER",
      permissions: ["view", "export"],
    });
    await agent.get("/api/v1/auth/me?unexpected=1").expect(400);
    const badLogout = await agent
      .post("/api/v1/auth/logout")
      .set("X-CSRF-Token", token)
      .send({ unexpected: true })
      .expect(400);
    expect(badLogout.body.error.code).toBe("VALIDATION_ERROR");
    await agent.get("/api/v1/auth/me").send({ unexpected: true }).expect(400);
    await agent
      .post("/api/v1/auth/logout")
      .set("X-CSRF-Token", token)
      .type("text/plain")
      .send("unexpected")
      .expect(415);
    await agent
      .post("/api/v1/auth/logout?unexpected=1")
      .set("X-CSRF-Token", token)
      .expect(400);
    await agent.get("/api/v1/auth/me").expect(200);
    expect((await agent.post("/api/v1/auth/logout")).status).toBe(403);
    expect(
      (
        await agent
          .post("/api/v1/auth/logout")
          .set("X-CSRF-Token", (token[0] === "0" ? "1" : "0") + token.slice(1))
      ).status,
    ).toBe(403);
    for (const path of ["receipts", "issues", "adjustments"]) {
      expect(
        (await agent.post("/api/v1/" + path).set("X-CSRF-Token", token)).status,
      ).toBe(403);
    }
    expect(
      (await agent.post("/api/v1/auth/logout").set("X-CSRF-Token", token))
        .status,
    ).toBe(204);
    expect((await agent.get("/api/v1/auth/me")).status).toBe(401);
  });

  it("reports an origin mismatch without signing the user in", async () => {
    vi.stubEnv("APP_URL", "http://127.0.0.1:5174");
    try {
      const agent = request.agent(createTestApp());
      const response = await agent
        .post("/api/v1/auth/login")
        .set("Origin", "http://localhost:5174")
        .send({ email: "viewer@example.test", password })
        .expect(403);
      expect(response.body.error.code).toBe("ORIGIN_MISMATCH");
      expect(response.headers["set-cookie"]).toBeUndefined();
      await agent.get("/api/v1/auth/me").expect(401);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("locks an account after five incorrect passwords", async () => {
    for (let attempt = 0; attempt < 5; attempt++) {
      expect(
        (
          await request(app)
            .post("/api/v1/auth/login")
            .send({ email: "lock@example.test", password: "incorrect" })
        ).status,
      ).toBe(401);
    }
    expect(
      (
        await request(app)
          .post("/api/v1/auth/login")
          .send({ email: "lock@example.test", password })
      ).status,
    ).toBe(423);
    const { rows } = await database.query(
      "SELECT outcome FROM login_history WHERE user_id = (SELECT id FROM users WHERE email = $1) ORDER BY id",
      ["lock@example.test"],
    );
    expect(rows.map(({ outcome }) => outcome)).toEqual([
      "rejected",
      "rejected",
      "rejected",
      "rejected",
      "account_locked",
      "locked_rejection",
    ]);
    for (const operation of [
      "SELECT * FROM login_history",
      "UPDATE login_history SET outcome = 'accepted'",
      "DELETE FROM login_history",
    ]) {
      await expect(applicationDatabase.query(operation)).rejects.toMatchObject({
        code: "42501",
      });
    }
  });

  it("records authentication outcomes without logging credentials or tokens", async () => {
    const totpSecret = "fixture-totp-secret";
    await database.query("UPDATE users SET totp_secret = $1 WHERE email = $2", [
      totpSecret,
      "viewer@example.test",
    ]);
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const auditApp = createApp({
        checkDatabase: async () => true,
        auth: {
          database: applicationDatabase,
          secret: randomUUID(),
          secure: false,
        },
      });
      const agent = request.agent(auditApp);
      const rejected = await agent.post("/api/v1/auth/login").send({
        email: "viewer@example.test",
        password: "fixture-wrong-password",
      });
      expect(rejected.status).toBe(401);

      const accepted = await agent
        .post("/api/v1/auth/login")
        .send({ email: "viewer@example.test", password });
      expect(accepted.status).toBe(200);
      const cookies = accepted.headers["set-cookie"] as unknown as string[];
      const sid = cookieValue(cookies, "sid");
      const csrf = cookieValue(cookies, "csrf");
      const logout = await agent
        .post("/api/v1/auth/logout")
        .set("X-CSRF-Token", csrf);
      expect(logout.status).toBe(204);
      const history = await database.query(
        "SELECT * FROM login_history WHERE request_id = ANY($1::uuid[]) ORDER BY id",
        [[rejected.headers["x-request-id"], accepted.headers["x-request-id"]]],
      );
      expect(history.rows).toMatchObject([
        {
          outcome: "rejected",
          user_id: accepted.body.id,
          request_id: rejected.headers["x-request-id"],
          occurred_at: expect.any(Date),
        },
        {
          outcome: "accepted",
          user_id: accepted.body.id,
          request_id: accepted.headers["x-request-id"],
          occurred_at: expect.any(Date),
        },
      ]);
      const recorded = JSON.stringify([
        log.mock.calls,
        errors.mock.calls,
        rejected.body,
        accepted.body,
        logout.body,
        history.rows,
      ]);
      const signedSid = decodeURIComponent(sid);
      const sessionId = /^s:([^.]+)\./.exec(signedSid)?.[1];
      expect(Boolean(sessionId)).toBe(true);
      for (const secret of [
        password,
        "fixture-wrong-password",
        totpSecret,
        sid,
        signedSid,
        sessionId!,
        csrf,
      ]) {
        expect(recorded.includes(secret)).toBe(false);
      }
      expect(log.mock.calls).toEqual([
        [
          {
            event: "login_rejected",
            requestId: rejected.headers["x-request-id"],
          },
        ],
        [
          {
            event: "login_succeeded",
            requestId: accepted.headers["x-request-id"],
            userId: accepted.body.id,
          },
        ],
        [
          {
            event: "logout_succeeded",
            requestId: logout.headers["x-request-id"],
            userId: accepted.body.id,
          },
        ],
      ]);
    } finally {
      log.mockRestore();
      errors.mockRestore();
    }
  });

  it("requires a session on every implemented protected route", async () => {
    const id = randomUUID();
    const catalogues = [
      "categories",
      "storage-locations",
      "suppliers",
      "items",
    ];
    const imports = ["import/items", "import/opening-stock"];
    const reports = ["valuation", "usage", "expiry", "adjustments"];
    const routes = {
      get: [
        "auth/me",
        "auth/privacy-notice",
        "users",
        ...catalogues,
        "items/lookup",
        "items/identity",
        `items/${id}`,
        `items/${id}/issue-suggestion`,
        `items/${id}/batches`,
        `receipts/${id}`,
        `batches/${id}`,
        ...imports.map((path) => path + "/template"),
        "stock",
        "stock/batches",
        "alerts",
        "dashboard",
        "settings",
        "approvals",
        "transactions",
        "transactions/options",
        `transactions/${id}`,
        "reports/categories",
        ...reports.map((name) => "reports/" + name),
        ...reports.map((name) => "export/reports/" + name + ".csv"),
        "export/transactions.csv",
        "export/items.csv",
        "export/stock.csv",
      ],
      post: [
        "auth/logout",
        "auth/change-password",
        "auth/privacy-notice/acknowledge",
        "users",
        `users/${id}/reset-password`,
        ...catalogues,
        `items/${id}/deactivate`,
        ...imports.map((path) => path + "/preview"),
        ...imports.map((path) => path + "/" + id + "/commit"),
        "receipts",
        "issues",
        "adjustments",
        "disposals",
        `approvals/${id}/approve`,
        `approvals/${id}/reject`,
        `transactions/${id}/reverse`,
      ],
      patch: [
        "auth/me",
        `users/${id}`,
        "settings",
        ...catalogues.map((path) => path + "/" + id),
      ],
      delete: [`categories/${id}`],
    } as const;
    const client = request(app);
    for (const method of Object.keys(routes) as (keyof typeof routes)[]) {
      for (const path of routes[method]) {
        const response = await client[method]("/api/v1/" + path);
        expect(response.status, method.toUpperCase() + " /" + path).toBe(401);
      }
    }
  });

  it("rejects sessions beyond either lifetime", async () => {
    for (const expiry of [
      "UPDATE session SET expire = now() - interval '1 second'",
      "UPDATE session SET sess = jsonb_set(sess::jsonb, '{issuedAt}', '0')::json",
    ]) {
      const agent = request.agent(app);
      expect(
        (
          await agent
            .post("/api/v1/auth/login")
            .send({ email: "viewer@example.test", password })
        ).status,
      ).toBe(200);
      await database.query(expiry);
      expect((await agent.get("/api/v1/auth/me")).status).toBe(401);
    }
  });

  it("rejects a viewer trying to list users", async () => {
    const agent = request.agent(app);
    expect(
      (
        await agent
          .post("/api/v1/auth/login")
          .send({ email: "viewer@example.test", password })
      ).status,
    ).toBe(200);
    expect((await agent.get("/api/v1/users")).status).toBe(403);
    const denied = await database.query(
      "SELECT id FROM audit_log WHERE entity='users' AND entity_id='directory' AND action='ACCESS'",
    );
    expect(denied.rowCount).toBe(0);
  });

  it("rejects unexpected login query fields before checking credentials", async () => {
    const loginApp = createApp({
      checkDatabase: async () => true,
      auth: {
        database: applicationDatabase,
        secret: randomUUID(),
        secure: false,
      },
    });
    const response = await request(loginApp)
      .post("/api/v1/auth/login?unexpected=1")
      .send({ email: "viewer@example.test", password })
      .expect(400);
    expect(response.body.error.details).toEqual([
      { path: "unexpected", message: "Unexpected field" },
    ]);
    expect(response.headers["set-cookie"]).toBeUndefined();
  });

  it("enforces each restricted route group for the disallowed roles", async () => {
    const roleApp = createApp({
      checkDatabase: async () => true,
      auth: {
        database: applicationDatabase,
        secret: randomUUID(),
        secure: false,
      },
    });
    const id = randomUUID();
    const catalog = ["categories", "storage-locations", "suppliers", "items"];
    const imports = ["import/items", "import/opening-stock"];
    const reports = ["valuation", "usage", "expiry", "adjustments"];
    const adminOnly = [
      ["get", "users"],
      ["post", "users"],
      ["patch", `users/${id}`],
      ["post", `users/${id}/reset-password`],
      ["patch", "settings"],
    ] as const;
    const managerOnly = [
      ["get", "items/identity"],
      ["post", `items/${id}/deactivate`],
      ["delete", `categories/${id}`],
      ["post", "adjustments"],
      ["post", "disposals"],
      ["get", "approvals"],
      ["post", `approvals/${id}/approve`],
      ["post", `approvals/${id}/reject`],
      ["post", `transactions/${id}/reverse`],
      ...catalog.flatMap((name) => [
        ["post", name] as const,
        ["patch", `${name}/${id}`] as const,
      ]),
      ...imports.flatMap((path) => [
        ["get", path + "/template"] as const,
        ["post", path + "/preview"] as const,
        ["post", path + "/" + id + "/commit"] as const,
      ]),
    ] as const;
    const deniedByRole = {
      MANAGER: adminOnly,
      STAFF: [
        ...adminOnly,
        ...managerOnly,
        ["get", "reports/adjustments"],
        ...reports.flatMap((name) => [
          ["get", "export/reports/" + name + ".csv"] as const,
          ["get", "reports/" + name + "?format=csv"] as const,
        ]),
        ...["transactions", "items", "stock"].map(
          (name) => ["get", "export/" + name + ".csv"] as const,
        ),
      ],
      VIEWER: [
        ...adminOnly,
        ...managerOnly,
        ["post", "receipts"],
        ["post", "issues"],
      ],
    } as const;
    const passwordHash = await hash(password);
    for (const role of ["MANAGER", "STAFF", "VIEWER"] as const) {
      const email = `permission-${role.toLowerCase()}@example.test`;
      await database.query(
        "INSERT INTO users (full_name,email,password_hash,role) VALUES ($1,$2,$3,$4)",
        ["Permission fixture", email, passwordHash, role],
      );
      const agent = request.agent(roleApp);
      const login = await agent
        .post("/api/v1/auth/login")
        .send({ email, password })
        .expect(200);
      const csrf = cookieValue(
        login.headers["set-cookie"] as unknown as string[],
        "csrf",
      );
      for (const [method, path] of deniedByRole[role]) {
        const response = await agent[method]("/api/v1/" + path).set(
          "X-CSRF-Token",
          csrf,
        );
        expect(response.status, `${role} ${method} /${path}`).toBe(403);
      }
    }
  });

  it("manages catalog references, preserves item identities, and hides inactive items from lookup", async () => {
    const catalogApp = createApp({
      checkDatabase: async () => true,
      auth: { database, secret: randomUUID(), secure: false },
    });
    await database.query(
      "INSERT INTO users (full_name, email, password_hash, role) VALUES ($1,$2,$3,'MANAGER')",
      ["Catalog manager", "catalog@example.test", await hash(password)],
    );
    const manager = request.agent(catalogApp);
    const viewer = request.agent(catalogApp);
    const signIn = async (agent: typeof manager, email: string) => {
      const result = await agent
        .post("/api/v1/auth/login")
        .send({ email, password });
      expect(result.status).toBe(200);
      const cookies = result.headers["set-cookie"] as unknown as string[];
      return cookies
        .find((cookie) => cookie.startsWith("csrf="))!
        .split(";")[0]!
        .slice(5);
    };
    const token = await signIn(manager, "catalog@example.test");
    const viewerToken = await signIn(viewer, "viewer@example.test");
    const post = (path: string, payload: object) =>
      manager
        .post("/api/v1/" + path)
        .set("X-CSRF-Token", token)
        .send(payload);
    const category = await post("categories", { name: "Clinic medicines" });
    expect(category.status).toBe(201);
    expect(
      (
        await viewer
          .post("/api/v1/categories")
          .set("X-CSRF-Token", viewerToken)
          .send({ name: "Denied" })
      ).status,
    ).toBe(403);
    const storage = await post("storage-locations", {
      code: "A-1",
      name: "Cabinet",
    });
    expect(storage.status).toBe(201);
    const supplier = await post("suppliers", {
      name: "Clinic supplier",
      phone: "555-0123",
    });
    expect(supplier.status).toBe(201);
    const payload = {
      sku: "  MED-01  ",
      barcode: "  Ab123  ",
      name: "Pain relief",
      generic_name: "Paracetamol",
      category_id: category.body.id,
      unit: "tablet",
      reorder_level: 4,
      storage_location_id: storage.body.id,
      has_expiry: true,
      is_controlled: false,
    };
    const item = await post("items", payload);
    expect(item.status).toBe(201);
    expect(item.body).toMatchObject({
      sku: "MED-01",
      barcode: "Ab123",
      on_hand: 0,
    });
    const duplicateSku = await post("items", {
      ...payload,
      sku: "med-01",
      barcode: "another",
    });
    expect(duplicateSku.status).toBe(400);
    expect(duplicateSku.body.error.details).toEqual([
      expect.objectContaining({ path: "sku" }),
    ]);
    const duplicateBarcode = await post("items", { ...payload, sku: "MED-02" });
    expect(duplicateBarcode.status).toBe(400);
    expect(duplicateBarcode.body.error.details).toEqual([
      expect.objectContaining({ path: "barcode" }),
    ]);
    expect(
      (await post("items", { ...payload, sku: "MED-02", barcode: "ab123" }))
        .status,
    ).toBe(201);
    for (const q of ["PAIN", "para", "med-01", "ICINE"]) {
      const result = await viewer.get("/api/v1/items").query({ q });
      expect(result.body.data).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: item.body.id })]),
      );
    }
    const lookup = (code: string) =>
      viewer.get("/api/v1/items/lookup").query({ code });
    expect((await lookup(" med-01 ")).body.id).toBe(item.body.id);
    expect((await lookup(" Ab123 ")).body.id).toBe(item.body.id);
    expect((await lookup("AB123")).status).toBe(404);
    expect(
      (
        await post("items", {
          ...payload,
          name: "Matching code",
          sku: "Ab123",
          barcode: null,
        })
      ).status,
    ).toBe(201);
    expect((await lookup("Ab123")).status).toBe(409);
    const identityPath = "/api/v1/items/identity";
    expect(
      (await viewer.get(identityPath).query({ field: "sku", value: "MED-01" }))
        .status,
    ).toBe(403);
    const itemPath = "/api/v1/items/" + item.body.id;
    expect(
      (
        await manager
          .patch(itemPath)
          .set("X-CSRF-Token", token)
          .send({ name: "Updated name" })
      ).status,
    ).toBe(200);
    expect(
      (
        await manager
          .delete("/api/v1/categories/" + category.body.id)
          .set("X-CSRF-Token", token)
      ).status,
    ).toBe(409);
    expect(
      (await post("items/" + item.body.id + "/deactivate", {})).status,
    ).toBe(200);
    expect((await lookup("MED-01")).status).toBe(404);
    expect(
      (
        await manager
          .get(identityPath)
          .query({ field: "sku", value: " med-01 " })
      ).body,
    ).toEqual({ unavailable: true });
    expect(
      (
        await manager
          .get(identityPath)
          .query({ field: "sku", value: "med-01", item_id: item.body.id })
      ).body,
    ).toEqual({ unavailable: false });
    expect(
      (await viewer.get("/api/v1/items").query({ q: "MED-01" })).body.data,
    ).toEqual([]);
    expect(
      (
        await viewer
          .get("/api/v1/items")
          .query({ q: "MED-01", include_inactive: "true" })
      ).body.data,
    ).toEqual([
      expect.objectContaining({ id: item.body.id, is_active: false }),
    ]);
    expect((await viewer.get(itemPath)).body).toMatchObject({
      is_active: false,
      batches: [],
      transactions: [],
    });
    const { rows } = await database.query(
      "SELECT action, before_data, after_data FROM audit_log WHERE entity='items' AND entity_id=$1 ORDER BY id",
      [item.body.id],
    );
    expect(rows).toMatchObject([
      {
        action: "CREATE",
        before_data: null,
        after_data: { name: "Pain relief", category_id: category.body.id },
      },
      {
        action: "UPDATE",
        before_data: { name: "Pain relief", sku: "MED-01" },
        after_data: { name: "Updated name", sku: "MED-01" },
      },
      {
        action: "DEACTIVATE",
        before_data: { is_active: true },
        after_data: { is_active: false },
      },
    ]);
  });

  it("forces a password change, records privacy and profile updates, and revokes access after reset and deactivation", async () => {
    const lifecycleApp = createApp({
      checkDatabase: async () => true,
      auth: { database, secret: randomUUID(), secure: false },
    });
    await database.query(
      "INSERT INTO users (full_name, email, password_hash, role) VALUES ($1,$2,$3,'ADMIN')",
      ["Clinic admin", "admin@example.test", await hash(password)],
    );
    const administrator = request.agent(lifecycleApp);
    const employee = request.agent(lifecycleApp);
    const login = (agent: typeof employee, email: string, credential: string) =>
      agent.post("/api/v1/auth/login").send({ email, password: credential });
    const csrf = (response: Awaited<ReturnType<typeof login>>) => {
      const cookies = response.headers["set-cookie"] as unknown as string[];
      return cookies
        .find((value) => value.startsWith("csrf="))!
        .split(";")[0]!
        .slice(5);
    };
    const adminLogin = await login(
      administrator,
      "admin@example.test",
      password,
    );
    expect(adminLogin.status).toBe(200);
    const adminCsrf = csrf(adminLogin);
    const adminPatch = (id: string, data: object) =>
      administrator
        .patch("/api/v1/users/" + id)
        .set("X-CSRF-Token", adminCsrf)
        .send(data);
    expect(
      (await adminPatch(adminLogin.body.id.toUpperCase(), { role: "VIEWER" }))
        .status,
    ).toBe(403);
    const resetPassword = (id: string, temporary_password: string) =>
      administrator
        .post("/api/v1/users/" + id + "/reset-password")
        .set("X-CSRF-Token", adminCsrf)
        .send({ temporary_password });
    expect(
      (await resetPassword(adminLogin.body.id.toUpperCase(), password)).status,
    ).toBe(403);
    const createEmployee = (temporary_password: string) =>
      administrator.post("/api/v1/users").set("X-CSRF-Token", adminCsrf).send({
        full_name: "New employee",
        email: "employee@example.test",
        role: "STAFF",
        temporary_password,
      });
    const commonPassword = "112233445566";
    await createEmployee("  password  ").expect(400);
    const rejected = await createEmployee(commonPassword).expect(400);
    expect(rejected.body.error.details).toContainEqual({
      path: "temporary_password",
      message: "Choose a less common password",
    });
    const created = await createEmployee(password);
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      must_change_password: true,
      is_active: true,
    });
    expect(created.body).not.toHaveProperty("credential_version");
    const expectStoredPasswordPolicy = async () => {
      const { rows } = await database.query<{ policy: string }>(
        `SELECT concat_ws('$', split_part(password_hash, '$', 2),
                  split_part(password_hash, '$', 3), split_part(password_hash, '$', 4)) AS policy
         FROM users WHERE id=$1`,
        [created.body.id],
      );
      expect(rows).toEqual([{ policy: "argon2id$v=19$m=19456,t=2,p=1" }]);
    };
    await expectStoredPasswordPolicy();
    expect((await administrator.get("/api/v1/users")).body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: created.body.id }),
      ]),
    );
    expect((await adminPatch(created.body.id, { role: "VIEWER" })).status).toBe(
      200,
    );

    const temporary = await login(employee, "employee@example.test", password);
    expect(temporary.status).toBe(200);
    const employeePatch = (token: string, data: object) =>
      employee.patch("/api/v1/auth/me").set("X-CSRF-Token", token).send(data);
    expect(
      (await employeePatch(csrf(temporary), { full_name: "Updated employee" }))
        .status,
    ).toBe(403);
    expect((await employee.get("/api/v1/auth/privacy-notice")).status).toBe(
      403,
    );
    const replacement = "a-new-fixture-password";
    const changePassword = (current: string, newPassword = replacement) =>
      employee
        .post("/api/v1/auth/change-password")
        .set("X-CSRF-Token", csrf(temporary))
        .send({ current_password: current, new_password: newPassword });
    await changePassword(password, commonPassword).expect(400);
    const incorrect = await changePassword("wrong");
    expect(incorrect.status).toBe(403);
    expect(incorrect.body.error.message).toBe("Current password is incorrect.");
    const reused = await employee
      .post("/api/v1/auth/change-password")
      .set("X-CSRF-Token", csrf(temporary))
      .send({ current_password: password, new_password: password });
    expect(reused.status).toBe(400);
    expect(reused.body.error.details).toContainEqual({
      path: "new_password",
      message: "Choose a password different from your current password.",
    });
    expect((await changePassword(password)).status).toBe(204);
    await expectStoredPasswordPolicy();
    expect((await employee.get("/api/v1/auth/me")).status).toBe(401);
    const active = await login(employee, "employee@example.test", replacement);
    expect(active.status).toBe(200);
    expect((await employee.get("/api/v1/auth/privacy-notice")).body).toEqual({
      dpo_name: "Clinic DPO",
      dpo_email: "dpo@example.test",
    });
    const acknowledge = () =>
      employee
        .post("/api/v1/auth/privacy-notice/acknowledge")
        .set("X-CSRF-Token", csrf(active));
    expect((await acknowledge()).body.privacy_acknowledged_at).toEqual(
      expect.any(String),
    );
    expect((await acknowledge()).status).toBe(200);
    await employeePatch(csrf(active), {
      id: adminLogin.body.id,
      full_name: "Other account name",
    }).expect(400);
    await administrator
      .get("/api/v1/auth/me")
      .expect(200)
      .expect(({ body }) => {
        expect(body.full_name).toBe("Clinic admin");
      });
    expect(
      (await employeePatch(csrf(active), { email: "VIEWER@example.test" }))
        .status,
    ).toBe(409);
    const profile = await employeePatch(csrf(active), {
      full_name: "Updated employee",
      email: "updated@example.test",
    });
    expect(profile.status).toBe(200);
    expect(profile.body.email).toBe("updated@example.test");

    await resetPassword(created.body.id, "password1234").expect(400);
    await resetPassword(created.body.id, commonPassword).expect(400);
    const reset = await resetPassword(created.body.id, password);
    expect(reset.status).toBe(200);
    await expectStoredPasswordPolicy();
    expect((await employee.get("/api/v1/auth/me")).status).toBe(401);
    expect(
      (await login(employee, "updated@example.test", replacement)).status,
    ).toBe(401);
    expect(
      (await login(employee, "updated@example.test", password)).body
        .must_change_password,
    ).toBe(true);
    expect(
      (await adminPatch(created.body.id, { is_active: false })).status,
    ).toBe(200);
    expect((await employee.get("/api/v1/auth/me")).status).toBe(401);
    expect(
      (await login(employee, "updated@example.test", password)).status,
    ).toBe(401);

    const { rows } = await database.query(
      "SELECT action, before_data, after_data, performed_by FROM audit_log WHERE entity_id = $1 ORDER BY id",
      [created.body.id],
    );
    expect(rows.map((row) => row.action)).toEqual([
      "CREATE",
      "UPDATE",
      "PASSWORD_CHANGE",
      "PRIVACY_ACKNOWLEDGE",
      "UPDATE",
      "PASSWORD_CHANGE",
      "DEACTIVATE",
    ]);
    expect(rows[4]).toMatchObject({
      performed_by: created.body.id,
      before_data: { email: "employee@example.test" },
      after_data: { email: "updated@example.test" },
    });
    expect(JSON.stringify(rows)).not.toMatch(/password_hash|fixture-password/);
    await expect(database.query("DELETE FROM audit_log")).rejects.toMatchObject(
      { code: "42501" },
    );
  });

  it("shows ledger stock and matching dashboard alerts as the expiry window changes", async () => {
    const stockApp = createApp({
      checkDatabase: async () => true,
      auth: {
        database: applicationDatabase,
        secret: randomUUID(),
        secure: false,
      },
    });
    const agent = request.agent(stockApp);
    await database.query(
      "INSERT INTO users (full_name,email,password_hash,role) VALUES ('Stock admin','stock-admin@example.test',$1,'ADMIN')",
      [await hash(password)],
    );
    const item = (
      await database.query(
        "INSERT INTO items (sku,name,category_id,unit,reorder_level) SELECT 'STK-8','Stock fixture',id,'piece',10 FROM categories WHERE name='Medicines' RETURNING id",
      )
    ).rows[0];
    const { expiry } = (
      await database.query(
        "SELECT ((now() AT TIME ZONE 'Asia/Manila')::date + 60)::text AS expiry",
      )
    ).rows[0];
    const login = await agent
      .post("/api/v1/auth/login")
      .send({ email: "stock-admin@example.test", password });
    expect(login.status).toBe(200);
    const csrf = (login.headers["set-cookie"] as unknown as string[])
      .find((value) => value.startsWith("csrf="))!
      .split(";")[0]!
      .slice(5);
    await agent
      .post("/api/v1/receipts")
      .set("X-CSRF-Token", csrf)
      .send({
        lines: [
          {
            item_id: item.id,
            batch_number: "STK-60",
            expiry_date: expiry,
            quantity: 8,
            unit_cost_centavos: 100,
          },
        ],
      })
      .expect(201);
    const stock = await agent.get("/api/v1/stock?q=STK-8").expect(200);
    expect(stock.body.data).toEqual([
      expect.objectContaining({
        item_id: item.id,
        on_hand: 8,
        status: "LOW",
        batch_count: 1,
        nearest_expiry: expiry,
      }),
    ]);
    const batches = await agent
      .get("/api/v1/stock/batches?expired=false&expiring_within_days=60")
      .expect(200);
    expect(batches.body.data).toContainEqual(
      expect.objectContaining({
        item_id: item.id,
        on_hand: 8,
        expiry_date: expiry,
      }),
    );
    const dashboard = (await agent.get("/api/v1/dashboard").expect(200)).body;
    const transactionId = dashboard.transactions[0].id;
    for (const path of [
      "/dashboard",
      "/settings",
      "/transactions/options",
      `/transactions/${transactionId}`,
      "/reports/categories",
    ]) {
      await agent.get("/api/v1" + path).expect(200);
      const response = await agent.get("/api/v1" + path + "?unknown=1");
      expect(response.status, path).toBe(400);
      expect(response.body.error.code).toBe("VALIDATION_ERROR");
    }
    await agent.get("/api/v1/users").expect(200);
    await agent.get("/api/v1/reports/expiry?within_days=60").expect(200);
    await agent.get("/api/v1/export/stock.csv").expect(200);
    await agent.head(`/api/v1/transactions/${transactionId}`).expect(200);
    const accessAndExport = await database.query(
      `SELECT entity, entity_id, action, before_data, after_data
       FROM audit_log WHERE performed_by=$1 AND action IN ('ACCESS', 'EXPORT')
       ORDER BY id`,
      [login.body.id],
    );
    expect(accessAndExport.rows).toEqual(
      [
        ["transactions", transactionId, "ACCESS"],
        ["users", "directory", "ACCESS"],
        ["reports", "expiry", "ACCESS"],
        ["exports", "stock", "EXPORT"],
      ].map(([entity, entity_id, action]) => ({
        entity,
        entity_id,
        action,
        before_data: null,
        after_data: null,
      })),
    );
    const filtered = await agent
      .get("/api/v1/export/stock.csv?q=STK-8&status=LOW")
      .expect(200);
    expect(filtered.text.trim().split(/\r?\n/)).toHaveLength(2);
    expect(filtered.text).toContain(item.id);
    const empty = await agent
      .get("/api/v1/export/stock.csv?q=STK-8&status=OUT")
      .expect(200);
    expect(empty.text.trim().split(/\r?\n/)).toHaveLength(1);
    await agent.get("/api/v1/export/stock.csv?page=1").expect(400);
    for (const type of ["LOW", "OUT", "NEAR_EXPIRY", "EXPIRED_WITH_STOCK"]) {
      const alerts = (
        await agent.get(`/api/v1/alerts?type=${type}`).expect(200)
      ).body;
      expect(dashboard.counts[type]).toBe(alerts.meta.total);
    }
    expect(dashboard.alerts).toContainEqual(
      expect.objectContaining({ type: "NEAR_EXPIRY", item_id: item.id }),
    );
    expect(dashboard.transactions[0]).toMatchObject({
      item_id: item.id,
      txn_type: "RECEIVE",
      qty_change: 8,
    });
    await agent
      .patch("/api/v1/settings")
      .set("X-CSRF-Token", csrf)
      .send({ near_expiry_days: 30 })
      .expect(200);
    const invalidQuery = await agent
      .patch("/api/v1/settings?unknown=1")
      .set("X-CSRF-Token", csrf)
      .send({ near_expiry_days: 90 })
      .expect(400);
    expect(invalidQuery.body.error).toMatchObject({
      code: "VALIDATION_ERROR",
      details: [{ path: "unknown", message: "Unexpected field" }],
    });
    const oversized = await agent
      .patch("/api/v1/settings")
      .set("X-CSRF-Token", csrf)
      .send({ clinic_name: "x".repeat(128 * 1024) })
      .expect(413)
      .expect("Content-Type", /json/);
    expect(oversized.body.error).toEqual({
      code: "VALIDATION_ERROR",
      message: "Request body is too large",
    });
    const updated = (
      await agent.get("/api/v1/alerts?type=NEAR_EXPIRY").expect(200)
    ).body;
    expect(updated.data).not.toContainEqual(
      expect.objectContaining({ item_id: item.id }),
    );
    const settings = await agent.get("/api/v1/settings").expect(200);
    expect(settings.body).toMatchObject({
      near_expiry_days: 30,
      currency: "PHP",
    });
    await agent
      .patch("/api/v1/settings")
      .set("X-CSRF-Token", csrf)
      .send({ currency: "USD" })
      .expect(400);
    const viewer = request.agent(stockApp);
    const viewerLogin = await viewer
      .post("/api/v1/auth/login")
      .send({ email: "viewer@example.test", password })
      .expect(200);
    const viewerCsrf = (
      viewerLogin.headers["set-cookie"] as unknown as string[]
    )
      .find((value) => value.startsWith("csrf="))!
      .split(";")[0]!
      .slice(5);
    await viewer
      .patch("/api/v1/settings")
      .set("X-CSRF-Token", viewerCsrf)
      .send({ near_expiry_days: 90 })
      .expect(403);
    await agent
      .post("/api/v1/items/" + item.id + "/deactivate")
      .set("X-CSRF-Token", csrf)
      .send({})
      .expect(200);
    await agent
      .patch("/api/v1/settings")
      .set("X-CSRF-Token", csrf)
      .send({ near_expiry_days: 90 })
      .expect(200);
    const inactiveAlerts = await agent
      .get("/api/v1/alerts?type=NEAR_EXPIRY")
      .expect(200);
    expect(inactiveAlerts.body.data).toContainEqual(
      expect.objectContaining({ item_id: item.id }),
    );
    const inactiveStock = await agent.get("/api/v1/stock?q=STK-8").expect(200);
    expect(inactiveStock.body.data).toEqual([]);
  });

  it("recovers the same receipt and ledger entries when confirmation is retried", async () => {
    const email = "receipt-retry@example.test";
    await database.query(
      "INSERT INTO users (full_name,email,password_hash,role) VALUES ('Receiving clerk',$1,$2,'STAFF')",
      [email, await hash(password)],
    );
    const {
      rows: [item],
    } = await database.query<{ id: string }>(
      "INSERT INTO items (sku,name,category_id,unit) SELECT 'RETRY','Receipt retry item',id,'piece' FROM categories WHERE name='Medicines' RETURNING id",
    );
    const receiver = request.agent(createTestApp());
    const login = await receiver
      .post("/api/v1/auth/login")
      .send({ email, password })
      .expect(200);
    const csrf = cookieValue(
      login.headers["set-cookie"] as unknown as string[],
      "csrf",
    );
    const line = {
      item_id: item!.id,
      batch_number: "RETRY",
      expiry_date: "2099-01-01",
      quantity: 4,
      unit_cost_centavos: 1250,
    };
    const delivery = {
      confirmation_id: randomUUID(),
      delivery_reference: "DR-RETRY",
      lines: [line],
    };
    const confirm = (confirmation: Record<string, unknown>) =>
      receiver
        .post("/api/v1/receipts")
        .set("X-CSRF-Token", csrf)
        .send(confirmation);

    const [{ body: original }, { body: concurrent }] = await Promise.all([
      confirm(delivery).expect(201),
      confirm(delivery).expect(201),
    ]);
    expect(concurrent).toEqual(original);
    const { body: recovered } = await confirm(delivery).expect(201);
    expect(recovered).toEqual(original);
    expect(recovered).not.toHaveProperty("confirmation_id");
    expect(recovered).not.toHaveProperty("confirmation_fingerprint");

    await receiver.post("/api/v1/receipts").send(delivery).expect(403);
    const changed = await confirm({
      ...delivery,
      lines: [{ ...line, quantity: 5 }],
    }).expect(409);
    expect(changed.body.error).toMatchObject({
      code: "CONFLICT",
      details: [{ path: "confirmation_id" }],
    });

    const batchPath = "/api/v1/batches/" + original.lines[0].batch_id;
    const secondDelivery = {
      ...delivery,
      confirmation_id: randomUUID(),
      lines: [{ ...line, quantity: 2, unit_cost_centavos: 650 }],
    };
    const rejected = await confirm({
      ...secondDelivery,
      lines: [...secondDelivery.lines, { ...line, expiry_date: "2099-02-02" }],
    }).expect(409);
    expect(rejected.body.error.details).toMatchObject([
      { path: "lines.1.expiry_date" },
    ]);
    expect((await receiver.get(batchPath).expect(200)).body).toMatchObject({
      on_hand: 4,
      weighted_average_cost_centavos: 1250,
    });

    const { body: another } = await confirm(secondDelivery).expect(201);
    expect(another.id).not.toBe(original.id);
    expect(another.lines[0]).toMatchObject({
      batch_id: original.lines[0].batch_id,
      unit_cost_centavos: 650,
    });
    expect((await confirm(delivery).expect(201)).body).toEqual(original);
    expect((await receiver.get(batchPath).expect(200)).body).toMatchObject({
      on_hand: 6,
      weighted_average_cost_centavos: 1050,
    });

    const { body: history } = await receiver
      .get("/api/v1/transactions")
      .query({ item_id: item!.id, type: "RECEIVE" })
      .expect(200);
    expect(history.data).toHaveLength(2);
    expect(history.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: original.lines[0].transaction_id }),
        expect.objectContaining({ id: another.lines[0].transaction_id }),
      ]),
    );
  });

  it("receives all lines atomically, reuses batches, and keeps original unit costs", async () => {
    const receivingApp = createApp({
      checkDatabase: async () => true,
      auth: {
        database: applicationDatabase,
        secret: randomUUID(),
        secure: false,
      },
    });
    const person = (
      await database.query(
        "INSERT INTO users (full_name,email,password_hash,role) VALUES ('Receiver','receiver@example.test',$1,'STAFF') RETURNING id",
        [await hash(password)],
      )
    ).rows[0];
    const item = (
      await database.query(
        "INSERT INTO items (sku,name,category_id,unit) SELECT 'RECEIVE-1','Receiving item',id,'piece' FROM categories WHERE name='Medicines' RETURNING id",
      )
    ).rows[0];
    const supplier = (
      await database.query(
        "INSERT INTO suppliers (name) VALUES ('Receiving supplier') RETURNING id",
      )
    ).rows[0];
    const receiver = request.agent(receivingApp);
    const login = await receiver
      .post("/api/v1/auth/login")
      .send({ email: "receiver@example.test", password });
    expect(login.status).toBe(200);
    const cookies = login.headers["set-cookie"] as unknown as string[];
    const csrf = cookies
      .find((cookie) => cookie.startsWith("csrf="))!
      .split(";")[0]!
      .slice(5);
    const receipt = {
      delivery_reference: "DR-1",
      supplier_id: supplier.id,
      received_on: "2025-04-30",
      notes: "Local delivery",
    };
    const line = {
      item_id: item.id,
      batch_number: "  CL-1  ",
      expiry_date: "2099-01-01",
      quantity: 2,
      unit_cost_centavos: 100,
    };
    const receive = (lines: object[]) =>
      receiver
        .post("/api/v1/receipts")
        .set("X-CSRF-Token", csrf)
        .send({ ...receipt, lines });
    const invalid = await receive([
      line,
      { ...line, batch_number: "CL-2" },
      { ...line, batch_number: "CL-3", expiry_date: "2000-01-01" },
    ]);
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.details).toEqual([
      expect.objectContaining({ path: "lines.2.expiry_date" }),
    ]);
    expect((await receiver.get("/api/v1/items/" + item.id)).body).toMatchObject(
      { on_hand: 0, batches: [] },
    );
    const created = await receive([
      line,
      { ...line, batch_number: "CL-2" },
      { ...line, batch_number: "CL-3" },
    ]);
    expect(created.status).toBe(201);
    expect(created.body.lines).toHaveLength(3);
    expect(
      new Set(
        created.body.lines.map((entry: { batch_id: string }) => entry.batch_id),
      ).size,
    ).toBe(3);
    const receiptPath = "/api/v1/receipts/" + created.body.id;
    expect((await receiver.get(receiptPath)).body).toMatchObject({
      ...receipt,
      received_by: person.id,
      lines: [
        { batch_number: "CL-1", unit_cost_centavos: 100 },
        { batch_number: "CL-2" },
        { batch_number: "CL-3" },
      ],
    });
    for (const path of [
      receiptPath,
      "/api/v1/batches/" + created.body.lines[0].batch_id,
    ]) {
      await receiver.get(path).expect(200);
      const response = await receiver.get(path + "?unknown=1").expect(400);
      expect(response.body.error.code).toBe("VALIDATION_ERROR");
      expect(response.body.error.details).toContainEqual({
        path: "unknown",
        message: "Unexpected field",
      });
    }
    const differentExpiry = await receive([
      { ...line, batch_number: "ROLLED-BACK" },
      { ...line, batch_number: "cl-1", expiry_date: "2099-02-01" },
    ]);
    expect(differentExpiry.status).toBe(409);
    expect(differentExpiry.body.error.details).toEqual([
      expect.objectContaining({ path: "lines.1.expiry_date" }),
    ]);
    expect(
      (await receiver.get("/api/v1/items/" + item.id + "/batches")).body,
    ).toHaveLength(3);
    const repeated = await receive([
      { ...line, batch_number: "cl-1", quantity: 1, unit_cost_centavos: 200 },
    ]);
    expect(repeated.status).toBe(201);
    expect(repeated.body.lines[0]).toMatchObject({
      batch_id: created.body.lines[0].batch_id,
      unit_cost_centavos: 200,
    });
    const batch = (
      await receiver.get("/api/v1/batches/" + repeated.body.lines[0].batch_id)
    ).body;
    expect(batch).toMatchObject({
      batch_number: "CL-1",
      on_hand: 3,
      weighted_average_cost_centavos: 133,
    });
    expect(
      (await receiver.get(receiptPath)).body.lines[0].unit_cost_centavos,
    ).toBe(100);
    expect((await receiver.get("/api/v1/items/" + item.id)).body).toMatchObject(
      { on_hand: 7, status: "OK" },
    );
    const concurrent = await Promise.all([
      receive([
        { ...line, batch_number: "CL-2", quantity: 1, unit_cost_centavos: 400 },
      ]),
      receive([
        { ...line, batch_number: "cl-2", quantity: 1, unit_cost_centavos: 400 },
      ]),
    ]);
    expect(concurrent.map((response) => response.status)).toEqual([201, 201]);
    expect(
      (await receiver.get("/api/v1/batches/" + created.body.lines[1].batch_id))
        .body,
    ).toMatchObject({ on_hand: 4, weighted_average_cost_centavos: 250 });
    for (const table of ["transactions", "receipts", "audit_log"]) {
      await expect(
        applicationDatabase.query(`DELETE FROM ${table} WHERE false`),
      ).rejects.toMatchObject({
        code: "42501",
        message: expect.stringContaining("permission denied"),
      });
      await expect(
        applicationDatabase.query(`UPDATE ${table} SET id = id WHERE false`),
      ).rejects.toMatchObject({
        code: "42501",
        message: expect.stringContaining("permission denied"),
      });
      await expect(
        database.query(`DELETE FROM ${table} WHERE false`),
      ).rejects.toMatchObject({
        code: "42501",
        message: expect.stringContaining("append-only"),
      });
      await expect(
        database.query(`UPDATE ${table} SET id = id WHERE false`),
      ).rejects.toMatchObject({
        code: "42501",
        message: expect.stringContaining("append-only"),
      });
    }
    await expect(
      applicationDatabase.query(
        "UPDATE batches SET expiry_date = DATE '2099-02-01' WHERE id=$1",
        [created.body.lines[0].batch_id],
      ),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      applicationDatabase.query(
        `INSERT INTO transactions (txn_type, item_id, batch_id, qty_change, unit_cost_centavos, receipt_id, receipt_line, performed_by)
       VALUES ('RECEIVE',$1,$2,1,100,$3,3,$4)`,
        [item.id, created.body.lines[0].batch_id, created.body.id, person.id],
      ),
    ).rejects.toMatchObject({ code: "23514" });
    expect(
      (
        await receiver
          .patch("/api/v1/transactions/" + created.body.lines[0].transaction_id)
          .set("X-CSRF-Token", csrf)
          .send({ quantity: 100 })
      ).status,
    ).toBe(404);
  });
});
