# 03: Verify staging alerts and log privacy

**What to build:** A clinic operator receives actionable staging failure notices and can investigate without exposing personal data.

**Type:** task

**Blocked by:** None (can start immediately)

**Status:** ready-for-human

- [ ] Verify delivery of an approved health alert and a login-history cleanup failure notification. Link the successful cleanup run already recorded.
- [ ] Verify the 90-day application log retention and separate two-year login-history policy.
- [ ] Use synthetic data to verify staged API, browser and provider records omit credential values, cookies, payloads and patient identifiers while retaining safe diagnostics.

See the [pilot readiness specification](../spec.md).

## Comments

The browser sends the HTTP status and an optional valid request ID to the same-origin diagnostics intake without cookies. The API validates the fields and logs a fixed event category. Ordinary sign-in rejection produces no diagnostic. The staging notification tests and provider log and retention checks remain open. [Monitoring evidence procedure](../../../docs/qa/pilot-monitoring-acceptance.md)
