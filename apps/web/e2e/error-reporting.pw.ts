import { expect, test } from "@playwright/test";

test("sign-in reports operational failures without recording private request or response data", async ({
  page,
  context,
}) => {
  const requestId = "b403c7d4-3f14-4f08-9047-88dc3ac24a03";
  const email = "privacy-fixture@example.test";
  const password = "synthetic-sign-in-password";
  const cookie = "synthetic-session-cookie";
  const patientId = "synthetic-patient-id";
  const events: unknown[] = [];
  const reported: unknown[] = [];
  await page.route("**/api/_diagnostics", async (route) => {
    expect(await route.request().headerValue("cookie")).toBeNull();
    reported.push(route.request().postDataJSON());
    await route.fulfill({ status: 204 });
  });
  page.on("console", async (message) => {
    if (message.type() !== "error" || message.args().length === 0) return;
    events.push(
      ...(await Promise.all(message.args().map((arg) => arg.jsonValue()))),
    );
  });
  await context.addCookies([
    { name: "sid", value: cookie, url: "http://127.0.0.1:5174" },
  ]);
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({ status: 401 }),
  );
  let status = 401;
  let responseRequestId = requestId;
  await page.route("**/api/v1/auth/login", async (route) => {
    expect(route.request().postDataJSON()).toEqual({ email, password });
    expect(await route.request().headerValue("cookie")).toContain(cookie);
    await route.fulfill({
      status,
      headers: { "X-Request-ID": responseRequestId },
      json: {
        error: { code: "INTERNAL_ERROR", message: patientId },
      },
    });
  });

  await page.goto("/");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Check your email");
  expect(events).toEqual([]);
  expect(reported).toEqual([]);

  status = 503;
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("service is unavailable");
  await expect
    .poll(() => events)
    .toEqual([{ event: "browser_api_failure", status: 503, requestId }]);

  responseRequestId = patientId;
  await page.getByRole("button", { name: "Retry sign-in" }).click();
  await expect
    .poll(() => events)
    .toEqual([
      { event: "browser_api_failure", status: 503, requestId },
      { event: "browser_api_failure", status: 503 },
    ]);
  await expect
    .poll(() => reported)
    .toEqual([{ status: 503, requestId }, { status: 503 }]);
});
