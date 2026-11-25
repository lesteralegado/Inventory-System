# Pilot performance acceptance

Measured 2026-11-25 on the local Docker Engine using PostgreSQL 15.20 and Node 26.13.1. The HTTP client and production-mode API ran in the container network. The API used the restricted role and the two disposable fixture databases. Neither dataset used clinic data.

## List latency

The build-plan fixture contained 500 items, 3,000 batches, and 100,000 transactions. The architecture fixture contained 10,000 items, 12,000 batches, and 200,000 transactions. The seed spreads items across 10 locations and expiry dates across 365 days. Each case has one warm-up and 20 timed requests across a mix of four concurrent authenticated sessions, with 25 rows per page. Timings include HTTP transfer and JSON parsing. The harness asserts fixture totals and representative filter invariants. [Rehearsal procedure](../pilot-release.md)

| Endpoint or filter | 100,000-transaction p95 (ms) | 200,000-transaction p95 (ms) |
| --- | ---: | ---: |
| Items, first page | 850.1 | 1742.8 |
| Stock, first page | 731.9 | 1692.8 |
| Stock batches, first page | 840.2 | 1790.6 |
| Alerts, first page | 592.5 | 1789.6 |
| Transactions, first page | 653.2 | 687.6 |
| Items, exact fixture SKU search | 729.0 | 758.8 |
| Stock, one location | 890.8 | 258.0 |
| Stock batches, expiry within seven days | 1586.6 | 802.5 |
| Alerts, near expiry | 894.6 | 1274.4 |
| Transactions, one item and ISSUE | 1589.9 | 629.0 |
| Stock, page 19 / 399 | 1588.2 | 1425.7 |
| Transactions, page 3,999 / 7,999 | 1934.7 | 2037.9 |

The 100,000-transaction run had one HTTP 500 each for the near-expiry alert and deep stock cases. The application reported database connection timeouts. These two p95 results use 19 successful observations each. All 240 requests completed on the larger fixture. The larger run followed the narrow history page query change. The local environment exhibited stalls across even selective lookups, so the HTTP record cannot isolate query execution costs. Stock filtered to a single location was the only case below the architecture's 300 ms target on the larger fixture. The list acceptance gate remains open.

### Representative PostgreSQL plans

Run the checked-in plan script through psql with the fixture owner and the history offset set to 99,950 or 199,950. The script uses the restricted role and opens a read-only transaction. The following observations use the larger fixture. [Query plan script](../../scripts/explain-pilot-performance.sql)

- Deep history initially took 2,593.7 ms while an index scan read the full transaction fields for 199,975 candidates before joining the 25 selected records. The revised plan selects IDs and timestamps through an index-only scan before retrieving transaction details. Two sequential pairs after warming measured 116.9 and 67.8 ms for the original and 75.8 and 55.8 ms for the revised query. The offset and exact count still grow with ledger size.
- The history predicate for one SKU and type used the SKU and transaction-item indexes, read 33 ledger candidates, and returned 16 ISSUE records. The representative plan executed in 1.0 ms.
- The location predicate scanned 10,000 catalog items and selected 1,000 at one location. The representative stock plan used the transaction-item index to sum only the 25 selected item balances and executed in 5.6 ms.

## Exports and reports

Three simultaneous transaction CSV GETs on the larger fixture each delivered all 200,000 rows and 53,221,411 bytes. Each download used chunked transfer, opened with the UTF-8 BOM, and escaped a formula-like actor name. First chunks arrived in 253–478 ms, and complete downloads took 17.46–18.63 seconds. PostgreSQL recorded three transaction EXPORT events. The API process peak resident memory rose from 105,888 KiB at health check to 196,068 KiB after the concurrent downloads and report requests. That peak covers the whole API process. The transaction export awaits HTTP backpressure and fetches 500 database rows at a time. [Export benchmark](../../scripts/check-pilot-exports.mjs)

| Authenticated JSON report | Rows | HTTP time (ms) |
| --- | ---: | ---: |
| Valuation | 10,000 | 817 |
| Usage by item | 10,000 | 456 |
| Expiry within 365 days | 12,000 | 625 |

Valuation aggregated batches that needed no historical replay in PostgreSQL and returned a fixture total of 250,402,600 centavos. Report CSVs stream encoded rows and retain their report result arrays in the service. The JSON limits and adjustments at large cardinality remain unmeasured. Release-scale measurements on the intended deployment hardware remain open.

The 28 API tests passed with PostgreSQL, including the history, valuation, transaction CSV formula, and attachment assertions.

## Web assets

The rehearsal image served 250,683 bytes of main JS (79,094 gzip), 458,296 bytes of lazy scanner JS (118,422 gzip), and 27,639 bytes of main CSS (5,838 gzip). These are compressed file-size measurements from the image. The API changes in this rehearsal did not modify the web build.
