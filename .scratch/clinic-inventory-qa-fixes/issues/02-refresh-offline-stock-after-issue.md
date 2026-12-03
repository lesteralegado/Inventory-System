# 02: Refresh offline stock after a confirmed issue

**What to build:** Give staff the refreshed stock snapshot after a confirmed Issue, or clearly show that updated stock is unavailable if the refresh fails.

**Blocked by:** None (can start immediately)

**Status:** claimed

- [ ] A confirmed Issue invalidates the old snapshot and fetches fresh authenticated stock. Earlier responses cannot repopulate the stale snapshot.
- [ ] Offline users see the new quantity with a timestamp after refresh, or a reconnect message if the refresh could not finish.
- [ ] Session recheck, expiry, cross-tab sign-out, and offline write restrictions still work. An ordinary validation rejection preserves an otherwise eligible snapshot.
- [ ] Chromium covers success, connection loss before refresh, and delayed responses.
