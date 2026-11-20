# 02: Add multi-item issue slips

**What to build:** Let staff issue several items under one destination and reference while preserving per-item FEFO, validation, and atomicity.

**Blocked by:** Pilot ticket 09: Issue stock safely with FEFO.

**Status:** ready-for-agent

- [ ] Users can review several requested items and all resulting batch splits before confirmation.
- [ ] Every item commits in one database transaction or none do.
- [ ] Controlled, expired, insufficient, and concurrent-stock rules remain enforced per line.

