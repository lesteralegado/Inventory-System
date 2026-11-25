/* global __ENV:readonly */
import http from "k6/http";
import { check, sleep } from "k6";

const endpoints = {
  items: "/items?page_size=25",
  stock: "/stock?page_size=25",
  batches: "/stock/batches?page_size=25",
  alerts: "/alerts?page_size=25",
  transactions: "/transactions?page_size=25",
};

export const options = {
  scenarios: {
    lists: { executor: "shared-iterations", vus: 1, iterations: 40 },
  },
  thresholds: {
    checks: ["rate==1"],
    ...Object.fromEntries(
      Object.keys(endpoints).map((name) => [
        `http_req_duration{name:${name}}`,
        ["p(95)<300"],
      ]),
    ),
  },
};

const origin = __ENV.PERF_ORIGIN;
const api = origin + "/api/v1";

export function setup() {
  if (!/^http:\/\/(?:127\.0\.0\.1|localhost|pilot-app):\d+$/.test(origin))
    throw new Error("Use a local disposable deployment");
  if (!__ENV.PERF_PASSWORD) throw new Error("Set the fixture password");
  const signedIn = http.post(
    api + "/auth/login",
    JSON.stringify({
      email: "performance@example.test",
      password: __ENV.PERF_PASSWORD,
    }),
    {
      headers: {
        "Content-Type": "application/json",
        "X-Forwarded-Proto": "https",
      },
      tags: { name: "login" },
    },
  );
  if (signedIn.status !== 200 || !signedIn.cookies.sid?.[0])
    throw new Error("Fixture login failed");
  return { session: signedIn.cookies.sid[0].value };
}

export default function ({ session }) {
  for (const [name, path] of Object.entries(endpoints)) {
    const response = http.get(api + path, {
      headers: { Cookie: "sid=" + session, "X-Forwarded-Proto": "https" },
      tags: { name },
    });
    check(response, {
      [name + " returns a populated page"]: (result) =>
        result.status === 200 && result.json("data")?.length > 0,
    });
  }
  sleep(1);
}
