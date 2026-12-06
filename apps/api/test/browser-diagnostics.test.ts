import request from "supertest";
import { expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";

it("collects allowlisted browser failures without logging private fields", async () => {
  const origin = "https://clinic.example.test";
  const path = "/api/_diagnostics";
  const requestId = "b403c7d4-3f14-4f08-9047-88dc3ac24a03";
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubEnv("APP_URL", origin);
  try {
    const agent = request(createApp({ checkDatabase: async () => true }));
    await agent.post(path).send({ status: 503 }).expect(403);
    await agent
      .post(path)
      .set("Origin", origin)
      .send({ status: 401 })
      .expect(400);
    await agent
      .post(path)
      .set("Origin", origin)
      .send({ status: 503, requestId: "fixture-patient-id" })
      .expect(400);
    await agent
      .post(path)
      .set("Origin", origin)
      .send({ status: 503, requestId, email: "fixture@example.test" })
      .expect(400);
    await agent
      .post(path)
      .set("Origin", origin)
      .set("Cookie", "sid=fixture-cookie")
      .send({ status: 503, requestId })
      .expect(204);
    expect(log.mock.calls).toEqual([
      [{ event: "browser_api_failure", status: 503, requestId }],
    ]);
  } finally {
    vi.unstubAllEnvs();
    log.mockRestore();
  }
});
