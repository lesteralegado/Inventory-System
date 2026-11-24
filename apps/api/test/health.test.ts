import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { createApp } from "../src/app.js";

describe("GET /api/v1/health", () => {
  it("reports application and database health without sensitive details", async () => {
    const app = createApp({ checkDatabase: async () => true });

    const response = await request(app).get("/api/v1/health");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: "ok", db: "ok" });
  });

  it("sets a strict browser policy and assigns its own request IDs", async () => {
    const app = createApp({ checkDatabase: async () => true });
    const first = await request(app)
      .get("/api/v1/health")
      .set("X-Request-Id", "client-supplied");
    const second = await request(app).get("/api/v1/health");
    const policy = first.headers["content-security-policy"];
    expect(policy).toContain("default-src 'self'");
    expect(policy).toContain("img-src 'self' data: blob:");
    expect(policy).toContain("connect-src 'self'");
    expect(policy).toContain("script-src 'self'");
    expect(first.headers["x-content-type-options"]).toBe("nosniff");
    expect(first.headers["x-request-id"]).toMatch(/^[a-f0-9-]{36}$/);
    expect(second.headers["x-request-id"]).not.toBe(
      first.headers["x-request-id"],
    );
  });

  it("logs a failed health check with its request ID and omits sensitive error text", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const app = createApp({
        async checkDatabase() {
          throw new Error("fixture-secret-in-database-error");
        },
      });
      const response = await request(app).get("/api/v1/health");
      expect(response.status).toBe(503);
      expect(log).toHaveBeenCalledWith({
        event: "database_health_check_failed",
        requestId: response.headers["x-request-id"],
      });
      expect(JSON.stringify([log.mock.calls, response.body])).not.toContain(
        "fixture-secret-in-database-error",
      );
    } finally {
      log.mockRestore();
    }
  });

  it("advertises HSTS for HTTPS deployments and omits it on local HTTP", async () => {
    const publicApp = createApp({
      secureTransport: true,
      checkDatabase: async () => true,
    });
    const localApp = createApp({ checkDatabase: async () => true });
    const publicResponse = await request(publicApp).get("/api/v1/health");
    const localResponse = await request(localApp).get("/api/v1/health");
    const maxAge = /\bmax-age=(\d+)/.exec(
      publicResponse.headers["strict-transport-security"] ?? "",
    );
    expect(Number(maxAge?.[1])).toBeGreaterThanOrEqual(15_552_000);
    expect(localResponse.headers["strict-transport-security"]).toBeUndefined();
  });
});
