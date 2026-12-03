# Clinic Inventory QA fixes

**Status:** ready-for-agent

## Problem Statement

The QA pass on `5802e11` reproduced three failures in otherwise passing workflows. A Receipt for four units committed successfully, but the browser received a simulated error. Retrying created a second Receipt and raised the on-hand quantity to eight. In a separate browser test, issuing five of eleven units succeeded, but going offline immediately afterward still showed eleven. A valid user who opened the app at a different origin from the configured app URL received the same sign-in advice as a user who mistyped a password.

## Solution

Let staff recover the original Receipt when a confirmation response is lost. Once an Issue is confirmed, replace the offline stock snapshot with fresh stock or show that updated stock is unavailable. When sign-in fails because the browser is at the wrong origin, give the user a way to recover by opening the configured application address or contacting the person who configured it.

## User Stories

1. As a staff member receiving a delivery, I want to review the Receipt before confirmation, so that I can catch errors before stock changes.
2. As a staff member whose connection drops at confirmation, I want to retry the same Receipt safely, so that on-hand quantity increases only once.
3. As a staff member whose first request never reached the server, I want the retry to save the Receipt, so that I can finish without entering the delivery again.
4. As a staff member recovering a saved Receipt, I want to see its original reference, lines, and linked transactions, so that I can reopen or print it.
5. As a staff member receiving a second delivery into an existing Batch, I want a separate Receipt, so that both arrivals and their actual purchase costs are recorded.
6. As a staff member correcting an invalid draft, I want field-level errors and a chance to review again, so that valid data can be saved without a partial delivery.
7. As a manager reviewing stock and valuation, I want a retried confirmation to leave the ledger and Batch cost unchanged after the first commit, so that the totals reflect actual deliveries.
8. As a manager investigating two concurrent submissions of one confirmation, I want one committed Receipt and one set of RECEIVE transactions, so that the ledger remains reconcilable.
9. As a staff member who just issued stock, I want the next offline snapshot to reflect the confirmed Issue, so that I can see the correct on-hand quantity.
10. As a staff member who loses connectivity before stock can refresh, I want a clear unavailable state, so that I can tell that the last confirmed Issue is absent from the old snapshot.
11. As a staff member who reconnects, I want live stock and the normal online controls after the session check, so that I can continue work with current data.
12. As a staff member working offline, I want a timestamp on any cached stock and read-only controls, so that I know when the data was fetched and which actions are available.
13. As a staff member using a shared workstation, I want sign-out to clear offline stock access across tabs, so that other people cannot reopen my snapshot.
14. As a user who opens a local app at the wrong address, I want sign-in to explain the address problem, so that I can find the correct URL without changing my password.
15. As a user who mistypes a password, I want the existing credential feedback and editable email field, so that I can correct the form and try again.
16. As a clinic administrator, I want the origin check, sign-in lockout, and rate limit to continue working, so that clearer feedback preserves our access controls.

## Implementation Decisions

### Receipt confirmation

- Cover FR-RCV-001, FR-RCV-002, FR-RCV-003, FR-RCV-005, and AC-RCV-01 through AC-RCV-04. Treat one reviewed submission as one confirmation attempt. Give it a client-generated opaque identifier and reuse that identifier with the same reviewed data when the outcome is unknown.
- Save the authenticated actor, attempt identifier, submitted data fingerprint, and Receipt association atomically with the Receipt, RECEIVE transactions, and Batch cost updates. A retry of an already committed attempt returns the original Receipt and transaction identities. Concurrent copies of that attempt produce one commit. If the initial request rolled back or never reached the server, the valid retry can commit normally.
- Using the same identifier with different reviewed data returns a conflict and saves nothing. The form keeps the ambiguous confirmation recoverable and distinguishes a retry from confirming a new or corrected delivery. A new confirmation gets a new identifier, so a separate delivery may reuse a Batch or delivery reference.
- Keep the retry identity within the existing tab and signed-in draft lifecycle. Avoid persisting delivery notes or other draft data in browser storage. Continue to enforce session, role, CSRF, validation, and all-or-nothing receiving rules. Preserve the existing response shape and continue accepting requests from callers that omit the optional retry identifier. Those callers get the retry guarantee when they supply and reuse the identifier.
- Respect the moving weighted-average costing ADR. An accepted new delivery adds its own actual cost to the ledger. Returning an already committed Receipt has no effect on on-hand quantity, Batch cost, or transaction history.

### Offline stock after an Issue

- Cover AC-ISS-02 and AC-PWA-02. After a confirmed Issue, immediately stop serving the preceding snapshot in the issuing tab and request fresh stock from the authenticated API. An older request that finishes late must be unable to restore the previous snapshot.
- Show the refreshed quantity and its fetch timestamp if the refresh succeeds. If connectivity drops first or the refresh fails, explain that updated stock is unavailable and ask the user to reconnect. A normal validation rejection leaves a still-valid snapshot available because stock did not change.
- Preserve the first-page snapshot, 30-minute expiry, session recheck, cross-tab sign-out invalidation, and online-only writes. Keep API responses outside the service-worker cache and keep movement drafts independent of stock snapshot refreshes.

### Sign-in feedback

- Cover FR-AUTH-001, FR-AUTH-006, AC-AUTH-01, and AC-AUTH-02. Keep the mismatched-origin response at HTTP 403 and give that specific response a machine-readable reason. The sign-in form uses it to explain how to open the correct application address. Render the guidance through the existing accessible error feedback and keep the email editable.
- Give only the address guidance needed for recovery. Preserve the origin enforcement, generic credential rejection, explicit lockout and rate-limit feedback, and existing service and network error handling.

## Testing Decisions

- Use the approved test boundaries of authenticated HTTP with disposable PostgreSQL and Chromium. Assert responses, visible behavior, and persisted stock or transaction outcomes through the public application interfaces.
- Extend the PostgreSQL-backed receiving tests. Exercise lost acknowledgement followed by replay, simultaneous copies of the same attempt, a changed payload with the same identifier, a rolled-back attempt, and a distinct delivery into the same Batch. Verify original identities on replay and exactly one stock and cost effect per committed confirmation. Existing atomic receiving, Batch reuse, and cost tests are prior art.
- In Chromium, submit a real Receipt to the local API, let it commit, then simulate an error before the browser receives the confirmation. Retry through Receive and verify that the original Receipt opens and the on-hand quantity reflects one delivery. Existing receipt review, print, and connection-loss draft tests are prior art.
- Extend the production-preview stock tests. Start with eleven units, confirm an Issue of five, then exercise both successful refresh and a connection loss before refresh. Verify that offline stock shows six after a successful refresh and the unavailable state otherwise. Cover a delayed older response, reconnect, and existing offline write restrictions. Existing snapshot expiry and cross-tab sign-out tests provide regression coverage.
- Check over HTTP that the mismatched origin still returns 403 with the distinct reason and no session. In Chromium, verify that the address guidance is visible for that response, the email remains editable, and credential and service errors still display their existing guidance. Existing sign-in and session tests are prior art.

## Out of Scope

- Retry protection for other stock movements, offline write queues, cross-device draft recovery, and automatic reversal of historical duplicate Receipts.
- A broader PWA or sign-in redesign, authentication policy changes, performance tuning, and staging or physical-device acceptance. The existing pilot QA tickets track those release checks.

## Further Notes

- The three fixes can be implemented independently. Prioritize Receipt retry safety because it can change recorded inventory and valuation.
- Update the authoritative receiving and authentication API contracts when implementing the new request and response behavior. The specification pack continues to define the core inventory and security requirements.
