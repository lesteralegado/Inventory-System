/* global AbortSignal, console, fetch, performance, process, TextDecoder */
import assert from "node:assert/strict";

const origin = process.env.PERF_ORIGIN;
assert.match(
  origin ?? "",
  /^http:\/\/(?:127\.0\.0\.1|localhost|pilot-app):\d+$/,
);
assert(process.env.PERF_PASSWORD, "Set the fixture password");
const transactions = Number(process.env.PERF_TRANSACTION_COUNT);
assert(
  [100_000, 200_000].includes(transactions),
  "Set the fixture transaction count",
);
const adjustments = Number(process.env.PERF_ADJUSTMENT_COUNT ?? 0);
assert(
  adjustments === 0 || adjustments === 50_000,
  "Use the standard fixture or the 50,000-adjustment fixture",
);

const prefix = origin + "/api/v1";
const proxyHeaders = { "X-Forwarded-Proto": "https" };
const login = await fetch(prefix + "/auth/login", {
  method: "POST",
  headers: { ...proxyHeaders, "Content-Type": "application/json" },
  body: JSON.stringify({
    email: "performance@example.test",
    password: process.env.PERF_PASSWORD,
  }),
});
assert.equal(login.status, 200, "Fixture login failed");
const session = login.headers
  .getSetCookie()
  .find((cookie) => cookie.startsWith("sid="));
assert(session, "Fixture login returned no session");
await login.arrayBuffer();
const headers = { ...proxyHeaders, Cookie: session.split(";")[0] };

async function request(path) {
  const response = await fetch(prefix + path, {
    headers,
    signal: AbortSignal.timeout(60_000),
  });
  assert.equal(response.status, 200, path);
  return response;
}

async function download(path, name, firstColumns, expectedRows) {
  const start = performance.now();
  const response = await request(path);
  assert.equal(response.headers.get("content-type"), "text/csv; charset=utf-8");
  assert(
    response.headers.get("content-disposition")?.includes(`${name}.csv`),
    "Expected a CSV attachment",
  );
  assert.equal(response.headers.get("transfer-encoding"), "chunked");
  const decoder = new TextDecoder("utf-8", { ignoreBOM: true });
  let bytes = 0;
  let lines = 0;
  let preview = "";
  let tail = "";
  let firstChunk;
  for await (const chunk of response.body) {
    if (firstChunk === undefined) firstChunk = performance.now() - start;
    bytes += chunk.byteLength;
    const text = decoder.decode(chunk, { stream: true });
    lines += text.split("\n").length - 1;
    if (preview.length < 1_024) preview = (preview + text).slice(0, 1_024);
    if (name === "adjustments") tail = (tail + text).slice(-1_024);
  }
  assert(preview.startsWith("\uFEFF" + firstColumns));
  assert(
    preview.includes('"\'=SUM(1,2)"'),
    "Expected escaped synthetic formula",
  );
  assert.equal(lines, expectedRows + 1);
  if (name === "adjustments")
    assert.equal(tail.match(/^"reason_total",/gm)?.length, 2);
  return {
    bytes,
    rows: lines - 1,
    first_chunk_ms: Math.round(firstChunk),
    total_ms: Math.round(performance.now() - start),
  };
}

const downloads = await Promise.all(
  Array.from({ length: 3 }, () =>
    download(
      "/export/transactions.csv",
      "transactions",
      "id,occurred_at,txn_type,",
      transactions,
    ),
  ),
);
const reports = [];
for (const [name, query] of [
  ["valuation", "as_of=2099-01-01"],
  ["usage", "from=2020-01-01&to=2099-01-01&group_by=item"],
  ["expiry", "within_days=365"],
]) {
  const start = performance.now();
  const response = await request("/reports/" + name + "?" + query);
  const { data, total_value_centavos } = await response.json();
  assert(data.length > 0, name);
  reports.push({
    name,
    rows: data.length,
    total_value_centavos,
    total_ms: Math.round(performance.now() - start),
  });
}
const adjustmentCsv = adjustments
  ? await download(
      "/export/reports/adjustments.csv?from=2020-01-01&to=2099-01-01",
      "adjustments",
      "row_type,item_id,sku,",
      adjustments + 2,
    )
  : undefined;
console.log(JSON.stringify({ downloads, reports, adjustmentCsv }, null, 2));
