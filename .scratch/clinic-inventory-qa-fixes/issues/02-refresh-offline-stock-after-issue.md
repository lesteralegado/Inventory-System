# 02: Refresh offline stock after a confirmed issue

**What to build:** Give staff the refreshed stock snapshot after a confirmed Issue, or clearly show that updated stock is unavailable if the refresh fails.

**Blocked by:** None (can start immediately)

**Status:** resolved

- [x] A confirmed Issue invalidates the old snapshot and fetches fresh authenticated stock. Earlier responses cannot repopulate the stale snapshot.
- [x] Offline users see the new quantity with a timestamp after refresh, or a reconnect message if the refresh could not finish.
- [x] Session recheck, expiry, cross-tab sign-out, and offline write restrictions still work. An ordinary validation rejection preserves an otherwise eligible snapshot.
- [x] Chromium covers success, connection loss before refresh, and delayed responses.

## Answer

Implemented in `8d07d9a` with review follow-up in `7c36cf3`. Chromium verified six remaining units after issuing five from eleven, reconnect guidance before refresh, suppression of late stale reads, and snapshot preservation after a rejected Issue. A late Issue response refreshes the active workspace after reconnect while preserving the stock state of a new session after sign-out.
