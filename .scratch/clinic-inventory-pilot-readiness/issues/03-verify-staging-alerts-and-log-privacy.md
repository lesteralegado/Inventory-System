# 03: Verify staging alerts and log privacy

**What to build:** A clinic operator receives actionable staging failure notices and can investigate without exposing personal data.

**Blocked by:** None (can start immediately)

**Status:** claimed

- [ ] Verify delivery of an approved health alert and a login-history cleanup failure notification. Link the successful cleanup run already recorded.
- [ ] Verify the 90-day application log retention and separate two-year login-history policy.
- [ ] Use synthetic data to verify staged API, browser and provider records omit credential values, cookies, payloads and patient identifiers while retaining safe diagnostics.

See the [pilot readiness specification](../spec.md).

## Progress

Chromium verified safe browser diagnostics for a synthetic service failure. The reported fields were a fixed category, the HTTP status and a valid request ID when present. Login rejection produced no diagnostic event. The staging notification tests and provider log and retention checks remain open. [Monitoring evidence procedure](../../../docs/qa/pilot-monitoring-acceptance.md)
