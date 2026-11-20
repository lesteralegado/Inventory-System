import { hash } from "@node-rs/argon2";
import { randomUUID } from "node:crypto";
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
    await database.query(`CREATE TABLE users (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), full_name text NOT NULL,
      email text NOT NULL UNIQUE, password_hash text NOT NULL, role text NOT NULL,
      is_active boolean NOT NULL DEFAULT true, must_change_password boolean NOT NULL DEFAULT false,
      failed_login_count integer NOT NULL DEFAULT 0, locked_until timestamptz, last_login_at timestamptz
    )`);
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
});
