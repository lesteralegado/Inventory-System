import assert from "node:assert/strict";
import console from "node:console";
import { randomUUID } from "node:crypto";
import process from "node:process";
import { performance } from "node:perf_hooks";

const { PERF_ORIGIN: origin, PERF_PASSWORD: password } = process.env;
assert(/^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/.test(origin ?? ""));
assert(password, "Set the isolated fixture password");

let cookie = "";
let csrf = "";
async function api(path, status, body) {
  const response = await globalThis.fetch(origin + "/api/v1" + path, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Forwarded-Proto": "https",
      ...(cookie ? { Cookie: cookie, "X-CSRF-Token": csrf } : {}),
    },
    body: JSON.stringify(body),
    redirect: "error",
    signal: globalThis.AbortSignal.timeout(10_000),
  });
  assert.equal(response.status, status, path);
  return response;
}

const login = await api("/auth/login", 200, {
  email: "performance@example.test",
  password,
});
const cookies = login.headers
  .getSetCookie()
  .map((value) => value.split(";")[0]);
const session = cookies.find((value) => value.startsWith("sid="));
const csrfCookie = cookies.find((value) => value.startsWith("csrf="));
assert(session && csrfCookie, "Expected a session and CSRF cookie");
cookie = [session, csrfCookie].join("; ");
csrf = csrfCookie.slice("csrf=".length);
await login.body?.cancel();

const stockPath = "/stock?q=PERF-00001";
const getStock = async () => {
  const { data } = await (await api(stockPath, 200)).json();
  const item = data.find(({ sku }) => sku === "PERF-00001");
  assert(item, "Expected the synthetic fixture item");
  return item;
};
const initial = await getStock();
const receipt = await (
  await api("/receipts", 201, {
    lines: [
      {
        item_id: initial.item_id,
        batch_number: "SMOKE-" + randomUUID(),
        expiry_date: new Date(Date.now() + 366 * 86_400_000)
          .toISOString()
          .slice(0, 10),
        quantity: 2,
        unit_cost_centavos: 100,
      },
    ],
  })
).json();
const { batch_id, transaction_id } = receipt.lines[0];
assert.equal((await getStock()).on_hand, initial.on_hand + 2);

const start = performance.now();
const item = await getStock();
const issue = await (
  await api("/issues", 201, {
    destination: "Pilot fixture",
    lines: [{ item_id: item.item_id, batch_id, quantity: 1 }],
    expected_allocation: [{ batch_id, take: 1 }],
  })
).json();
const issueMs = Math.round(performance.now() - start);
assert(issueMs < 30_000, "Issuing from stock exceeded 30 seconds");
assert.equal((await getStock()).on_hand, initial.on_hand + 1);

const { data: history } = await (
  await api("/transactions?batch_id=" + batch_id, 200)
).json();
assert(
  history.some(
    ({ id, txn_type }) => id === transaction_id && txn_type === "RECEIVE",
  ),
  "Expected the receipt transaction in history",
);
assert(
  Array.isArray(issue) && issue.length === 1,
  "Expected one issue transaction",
);
assert(
  history.some(
    ({ txn_type, qty_change }) => txn_type === "ISSUE" && qty_change === -1,
  ),
);

const dashboard = await (await api("/dashboard", 200)).json();
for (const type of ["OUT", "LOW", "NEAR_EXPIRY", "EXPIRED_WITH_STOCK"]) {
  const { meta } = await (await api("/alerts?type=" + type, 200)).json();
  assert.equal(meta.total, dashboard.counts[type], type);
}
console.log(
  `Local fixture passed receive, issue, alerts, and history. Issue HTTP flow took ${issueMs} ms.`,
);
