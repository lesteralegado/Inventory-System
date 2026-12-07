/* global AbortSignal, console, fetch, performance, process, URL */
import assert from "node:assert/strict";
import { setTimeout as pause } from "node:timers/promises";

const origin = process.env.PERF_ORIGIN;
assert.match(
  origin ?? "",
  /^http:\/\/(?:127\.0\.0\.1|localhost|pilot-app):\d+$/,
);
assert(process.env.PERF_PASSWORD, "Set the fixture password");
const itemCount = Number(process.env.PERF_ITEM_COUNT);
const transactionCount = Number(process.env.PERF_TRANSACTION_COUNT);
assert(itemCount === 500 || itemCount === 10_000, "Set the fixture item count");
assert(transactionCount === (itemCount === 500 ? 100_000 : 200_000));

const prefix = origin + "/api/v1";
const proxyHeaders = { "X-Forwarded-Proto": "https" };
const concurrency = 4;
const sessions = [];
const readyBy = performance.now() + 30_000;
while (true) {
  const health = await fetch(prefix + "/health", {
    headers: proxyHeaders,
    signal: AbortSignal.timeout(2000),
  }).catch(() => undefined);
  await health?.body?.cancel();
  if (health?.ok) break;
  assert(performance.now() < readyBy, "Fixture API did not become healthy");
  await pause(500);
}
for (let worker = 0; worker < concurrency; worker++) {
  const signedIn = await fetch(prefix + "/auth/login", {
    method: "POST",
    headers: { ...proxyHeaders, "Content-Type": "application/json" },
    body: JSON.stringify({
      email: `performance-${worker + 1}@example.test`,
      password: process.env.PERF_PASSWORD,
    }),
  });
  assert.equal(signedIn.status, 200, "Fixture login failed");
  const session = signedIn.headers
    .getSetCookie()
    .find((cookie) => cookie.startsWith("sid="))
    ?.split(";")[0];
  assert(session, "Fixture login returned no session");
  await signedIn.arrayBuffer();
  sessions.push(session);
}

async function get(path, worker = 0) {
  const response = await fetch(prefix + path, {
    headers: { ...proxyHeaders, Cookie: sessions[worker] },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(path + " returned HTTP " + response.status);
  }
  return response;
}

const neededItem = (await (await get("/items?q=PERF-00001")).json()).data[0];
assert.equal(neededItem.sku, "PERF-00001");

const pageSize = 25;
const batchCount = itemCount === 500 ? 3_000 : 12_000;
const deepPage = (count) => Math.floor(count / pageSize) - 1;
const cases = [
  { name: "items", path: "/items", total: itemCount },
  { name: "stock", path: "/stock", total: itemCount },
  { name: "batches", path: "/stock/batches", total: batchCount },
  { name: "alerts", path: "/alerts" },
  { name: "transactions", path: "/transactions", total: transactionCount },
  {
    name: "items_search",
    path: "/items?q=PERF-00001",
    total: 1,
    matches: (row) => row.id === neededItem.id,
  },
  {
    name: "stock_location",
    path: "/stock?storage_location_id=" + neededItem.storage_location_id,
    total: itemCount / 10,
    matches: (row) =>
      row.storage_location_id === neededItem.storage_location_id,
  },
  {
    name: "batches_expiry",
    path: "/stock/batches?expiring_within_days=7",
  },
  {
    name: "alerts_near_expiry",
    path: "/alerts?type=NEAR_EXPIRY",
    matches: (row) => row.type === "NEAR_EXPIRY",
  },
  {
    name: "transactions_item",
    path: "/transactions?type=ISSUE&item_id=" + neededItem.id,
    matches: (row) => row.item_id === neededItem.id && row.txn_type === "ISSUE",
  },
  {
    name: "stock_deep",
    path: "/stock",
    page: deepPage(itemCount),
    total: itemCount,
  },
  {
    name: "transactions_deep",
    path: "/transactions",
    page: deepPage(transactionCount),
    total: transactionCount,
  },
];

async function timeList({ name, path, page = 1, total, matches }, worker = 0) {
  const url = new URL(prefix + path);
  url.searchParams.set("page_size", String(pageSize));
  url.searchParams.set("page", String(page));
  const begin = performance.now();
  const response = await get(
    url.pathname.slice("/api/v1".length) + url.search,
    worker,
  );
  const { data, meta } = await response.json();
  const elapsed = performance.now() - begin;
  assert.equal(meta.page, page, name);
  assert.equal(meta.page_size, pageSize, name);
  assert(data.length > 0 && data.length <= pageSize, name);
  if (total !== undefined) assert.equal(meta.total, total, name);
  if (matches) assert(data.every(matches), name);
  return elapsed;
}

const sampleCount = 20;
const samples = new Map(cases.map(({ name }) => [name, []]));
const failures = new Map(cases.map(({ name }) => [name, []]));
for (const test of cases) await timeList(test);
for (let round = 0; round < sampleCount; round++) {
  // Rotate the mixed batches so each route shares workers with different peers.
  const shift = round % cases.length;
  const tests = [...cases.slice(shift), ...cases.slice(0, shift)];
  for (let index = 0; index < tests.length; index += concurrency) {
    await Promise.all(
      tests.slice(index, index + concurrency).map(async (test, worker) => {
        try {
          samples.get(test.name).push(await timeList(test, worker));
        } catch (error) {
          failures.get(test.name).push(String(error));
        }
      }),
    );
    await pause(100);
  }
}
const stats = Array.from(samples, ([name, times]) => {
  const sorted = times.toSorted((left, right) => left - right);
  return {
    name,
    successful_samples: times.length,
    p95_ms: times.length
      ? Number(sorted[Math.ceil(times.length * 0.95) - 1].toFixed(1))
      : null,
    max_ms: times.length ? Number(sorted.at(-1).toFixed(1)) : null,
    failures: failures.get(name),
  };
});
console.log(
  JSON.stringify(
    { itemCount, transactionCount, sampleCount, concurrency, stats },
    null,
    2,
  ),
);
if (stats.some(({ p95_ms, failures }) => failures.length || p95_ms >= 300))
  process.exitCode = 1;
