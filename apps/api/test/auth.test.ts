import { hash } from "@node-rs/argon2";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";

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
  const app = createApp({
    checkDatabase: async () => true,
    auth: { database, secret: randomUUID(), secure: false },
  });
  const password = "fixture-password-only";

  beforeAll(async () => {
    await admin.query(`CREATE SCHEMA "${schema}"`);
    await database.query(
      await readFile(
        new URL("../drizzle/0000_user_lifecycle.sql", import.meta.url),
        "utf8",
      ),
    );
    await database.query(
      await readFile(
        new URL("../drizzle/0001_item_catalog.sql", import.meta.url),
        "utf8",
      ),
    );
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
    const token =
      cookies
        .find((cookie) => cookie.startsWith("csrf="))
        ?.split(";")[0]
        ?.slice(5) ?? "";
    expect((await agent.get("/api/v1/auth/me")).body).toMatchObject({
      role: "VIEWER",
      permissions: ["view", "export"],
    });
    expect((await agent.post("/api/v1/auth/logout")).status).toBe(403);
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
  });

  it("requires a session on every implemented protected route", async () => {
    expect((await request(app).get("/api/v1/auth/me")).status).toBe(401);
    for (const path of [
      "auth/logout",
      "receipts",
      "issues",
      "adjustments",
      "disposals",
    ]) {
      expect((await request(app).post("/api/v1/" + path)).status).toBe(401);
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
    const created = await administrator
      .post("/api/v1/users")
      .set("X-CSRF-Token", adminCsrf)
      .send({
        full_name: "New employee",
        email: "employee@example.test",
        role: "STAFF",
        temporary_password: password,
      });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      must_change_password: true,
      is_active: true,
    });
    expect(created.body).not.toHaveProperty("credential_version");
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
    const changePassword = (current: string) =>
      employee
        .post("/api/v1/auth/change-password")
        .set("X-CSRF-Token", csrf(temporary))
        .send({ current_password: current, new_password: replacement });
    expect((await changePassword("wrong")).status).toBe(403);
    expect((await changePassword(password)).status).toBe(204);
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

    expect((await resetPassword(created.body.id, "password1234")).status).toBe(
      400,
    );
    const reset = await resetPassword(created.body.id, password);
    expect(reset.status).toBe(200);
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
});
