import assert from "node:assert/strict";
import console from "node:console";
import process from "node:process";
import { URL } from "node:url";
import { isDeepStrictEqual } from "node:util";

const target = new URL(process.argv[2]);
const local = ["localhost", "127.0.0.1", "[::1]"].includes(target.hostname);
assert(target.protocol === "https:" || (local && target.protocol === "http:"));
assert(!target.username && !target.password && !target.search && !target.hash);
assert.equal(target.pathname, "/");

const endpoints = [
  ["/", 200, "text/html"],
  ["/manifest.webmanifest", 200, "application/"],
  ["/sw.js", 200, "javascript"],
  ["/api/v1/health", 200, "application/json"],
  ["/api/v1/auth/me", 401, "application/json"],
  ["/api/v1/users", 401, "application/json"],
  ["/api/v1/export/stock.csv", 401, "application/json"],
];
const requestIds = new Set();
for (const [path, status, contentType] of endpoints) {
  const response = await globalThis.fetch(new URL(path, target), {
    redirect: "manual",
    signal: globalThis.AbortSignal.timeout(10_000),
  });
  const { headers } = response;
  assert.equal(response.status, status, path);
  assert(headers.get("content-type")?.includes(contentType), path);
  assert.equal(headers.get("x-content-type-options"), "nosniff", path);
  assert.equal(headers.get("x-powered-by"), null, path);
  assert(!headers.has("set-cookie"), `${path} unexpected cookie`);
  const hsts = /\bmax-age=(\d+)/.exec(
    headers.get("strict-transport-security") ?? "",
  );
  assert(Number(hsts?.[1]) >= 15_552_000, `${path} HSTS`);
  const csp = new Set(
    (headers.get("content-security-policy") ?? "")
      .split(";")
      .map((part) => part.trim()),
  );
  for (const directive of [
    "default-src 'self'",
    "script-src 'self'",
    "connect-src 'self'",
    "img-src 'self' data: blob:",
    "object-src 'none'",
    "frame-ancestors 'self'",
  ]) {
    assert(csp.has(directive), `${path} CSP ${directive}`);
  }
  const id = headers.get("x-request-id");
  assert(/^[a-f0-9-]{36}$/.test(id ?? ""), `${path} missing request ID`);
  assert(!requestIds.has(id), `${path} duplicate request ID`);
  requestIds.add(id);
  if (path.startsWith("/api/")) {
    assert.equal(headers.get("cache-control"), "no-store", path);
    const expected =
      status === 200
        ? { status: "ok", db: "ok" }
        : { error: { code: "UNAUTHENTICATED", message: "Sign in required" } };
    assert(
      isDeepStrictEqual(await response.json().catch(() => null), expected),
      `${path} unexpected response body`,
    );
  } else {
    await response.body?.cancel();
  }
  console.log(`${path}: release security checks passed`);
}
