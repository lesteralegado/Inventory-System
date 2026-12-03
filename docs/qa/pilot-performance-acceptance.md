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

The 100,000-transaction run had one HTTP 500 each for the near-expiry alert and deep stock cases. The application reported database connection timeouts. These two p95 results use 19 successful observations each. All 240 requests completed on the larger fixture. The larger run followed the narrow history page query change. The local environment exhibited stalls across even selective lookups, so the HTTP record cannot isolate query execution costs. Stock filtered to a single location was the only case below the architecture's 300 ms target in the initial larger run.

The build-plan fixture repeat on `61cf72f` completed all 240 requests. Seven cases came in below 300 ms p95. The five slower cases were batches at 347.9 ms, transactions at 300.3 ms, near-expiry alerts at 303.6 ms, deep stock at 458.1 ms and deep transactions at 455.5 ms.

### Larger fixture repeat

On 2026-11-26, the production image built from `970c576` passed all 240 HTTP list requests against a fresh 10,000-item, 12,000-batch, 200,000-transaction fixture. The same four-session harness put all 12 p95 measurements below 300 ms. The test ran on local Docker, so staging latency remains unmeasured.

The integrated image at `61cf72f` completed all 240 requests on a new standard fixture. Four cases stayed below 300 ms p95 and eight exceeded it. The earlier passing result and the integrated repeat show that the list latency target still needs repeatable evidence.

| Endpoint or filter | `970c576` p95 (ms) | `61cf72f` p95 (ms) |
| --- | ---: | ---: |
| Items, first page | 126.5 | 243.1 |
| Stock, first page | 125.5 | 250.9 |
| Stock batches, first page | 232.2 | 343.5 |
| Alerts, first page | 223.4 | 378.7 |
| Transactions, first page | 129.8 | 340.6 |
| Items, exact fixture SKU search | 141.9 | 341.8 |
| Stock, one location | 91.0 | 247.4 |
| Stock batches, expiry within seven days | 243.9 | 339.0 |
| Alerts, near expiry | 260.0 | 346.7 |
| Transactions, one item and ISSUE | 84.6 | 193.0 |
| Stock, page 399 | 140.7 | 324.2 |
| Transactions, page 7,999 | 180.0 | 321.5 |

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

Valuation aggregated batches that needed no historical replay in PostgreSQL and returned a fixture total of 250,402,600 centavos. At that point the report CSV service still retained its result arrays while sending encoded rows. Release-scale measurements on the intended deployment hardware remain open.

The 28 API tests passed with PostgreSQL, including the history, valuation, transaction CSV formula, and attachment assertions.

The 2026-11-26 repeat on `970c576` encountered a connection termination after 3.7 MB during one of three simultaneous transaction downloads. A separate run reproduced the interruption with a four-second database pause. The export cursor was sharing the interactive query deadline of two seconds. Commit `ae6c71c` gives cursor commands 15 seconds and shares the three-download limit across transaction, stock, item and report CSVs. The paused download then completed all 200,000 rows. CSV streaming retains at most one cursor page and the HTTP stream buffers at a time, plus one subtotal per category for valuation summary ordering. Adjustment summaries run in PostgreSQL against the same snapshot as the detail rows.

### Integrated export rehearsal

On 2026-11-26 the production image from `61cf72f` ran against a fresh 200,000-transaction fixture that included 50,000 adjustments. It served the web bundle and passed database health checks under the restricted role. All three concurrent transaction CSVs delivered 200,000 rows and 53,794,411 bytes each. First chunks took 97–149 ms and full responses took 6.83–8.17 seconds. The adjustment CSV delivered 50,000 detail rows and two reason summaries in 1.09 seconds. Both export types passed the BOM, formula-escaping and chunked-transfer checks. PostgreSQL recorded exactly three transaction exports and one adjustment export. The API's peak resident memory increased from 114,844 KiB after health to 215,100 KiB after the list and export workloads. The measured peak covers the full process, including interactive JSON reports.

| Authenticated JSON report | Rows | HTTP time (ms) |
| --- | ---: | ---: |
| Valuation | 10,000 | 332 |
| Usage by item | 10,000 | 163 |
| Expiry within 365 days | 12,000 | 222 |

The 29 PostgreSQL API tests passed on the combined cursor changes. Report tests check historical valuation, row order, formula-safe adjustment data, reason totals, permissions, audit records and shared export capacity. The adjusted fixture also completed all 240 list requests, with 2 of 12 cases below 300 ms p95 and the remaining cases at 307.8–525.7 ms. These results use a different transaction mix than the standard list fixture. Staging latency remains unmeasured.

## Web assets

The rehearsal image served 250,683 bytes of main JS (79,094 gzip), 458,296 bytes of lazy scanner JS (118,422 gzip), and 27,639 bytes of main CSS (5,838 gzip). These are compressed file-size measurements from the image. The API changes in this rehearsal did not modify the web build.

## Readiness recheck on 2026-12-03

Migration `0008_aggregate_batch_stock_before_join` sums transactions by batch before joining the batch records. Its covering index supported an index-only scan. In representative PostgreSQL plans the broad batch aggregate took about 137 ms before the change, 74 ms after the view rewrite, and 49 ms with the new index. Comparing the before and after batch and item balances in both directions with `EXCEPT ALL` returned no differences on all three fixtures, including batches with zero on hand.

The HTTP experiments used PostgreSQL 15.20 and the same four-session workload and 20 measured requests per case. The last standard and build-plan repeats used the production image at `8d23c7b`. Earlier repeats applied the same migration SQL and used the baseline image. Each listed run completed all 240 measured requests.

| Fixture | Run | Cases below 300 ms p95 | Slowest p95 |
| --- | --- | ---: | ---: |
| 500 items, 100,000 transactions | Last repeat | 12/12 | 240.6 ms |
| Standard 10,000 items, 200,000 transactions | First | 9/12 | 416.3 ms |
| Standard 10,000 items, 200,000 transactions | Second | 0/12 | 959 ms |
| Standard 10,000 items, 200,000 transactions | Third | 0/12 | 878.3 ms |
| Standard 10,000 items, 200,000 transactions | Fourth | 2/12 | 1,059.9 ms |
| 10,000 items, 200,000 transactions, 50,000 adjustments | First | 12/12 | 175.3 ms |
| 10,000 items, 200,000 transactions, 50,000 adjustments | Second | 12/12 | 160 ms |

The standard fixture failed the repeat-run gate. The last two runs varied across both broad list queries and selective SKU or single-item history lookups. The source of the end-to-end variation remains unverified. The deployment latency target remains open.

The last export run on the adjusted fixture delivered all 200,000 rows and 53,794,411 bytes for each of the three concurrent transaction downloads in 21.2–23.0 seconds. The adjustment CSV returned 50,000 details and two reason summaries. Both export formats passed the BOM and formula-safety checks. Two export rehearsals produced six transaction export audit entries and two adjustment export audit entries. The API process peak was 208,044 KiB. Valuation returned 10,000 rows totaling 192,802,600 centavos. Usage returned 10,000 rows and expiry returned 12,000.

At 360 px on emulated 4G, the Stock view opened in 914 ms and the one-unit Issue workflow completed in 1,796 ms on the standard large fixture and the `8d23c7b` image. This check used a disposable database, and the Issue ran after the list and export measurements. [Browser rehearsal](../../apps/web/e2e/check-pilot-browser.mjs)
