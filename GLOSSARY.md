# Clinic Inventory

## Inventory

**Item:** A product the clinic stocks, identified by a clinic-defined SKU.

**Batch:** A physical lot of an item with its own batch number and expiry identity. Stock and moving weighted-average cost are tracked per batch; supplier and actual purchase price belong to receipts. “Lot” and “batch” mean the same thing; use **batch** in product language.

**Transaction:** An immutable record of a stock change. Corrections create another transaction rather than changing the original.

**Receipt:** One immutable, confirmed delivery event with shared supplier, delivery reference, received date, and notes. A receipt contains one or more RECEIVE transactions; corrections are new reversal transactions.

**On-hand quantity:** The current stock derived from the sum of an item's or batch's transactions; it is never an independently editable value.

**Low stock:** An item whose on-hand quantity is greater than zero and at or below its reorder level.

**Near expiry:** A batch with stock remaining whose expiry date falls within the clinic's configured alert window.

**FEFO:** First-expire, first-out allocation, which suggests stock from the eligible batch expiring soonest.

**Disposal:** Removal of unusable stock through a stock-reducing transaction, usually because it is expired, damaged, recalled, or contaminated.

**Expired-batch override:** A MANAGER or ADMIN decision to issue expired stock with a mandatory recorded reason. It is a privileged exception, not a second-person approval.

**Approval threshold:** The larger of the clinic's configured unit threshold and configured percentage of a batch's current on-hand quantity. A proposed adjustment or disposal above this threshold requires a second person.

**Moving weighted-average cost:** A batch's current unit-cost basis after combining the quantity and actual purchase price of every receipt. Stock movements snapshot the applicable cost for reproducible valuation.

## Delivery

**Pilot release:** The first clinic-ready release containing the must-have requirements and release safeguards needed to run the receive, issue, and alert workflows with real inventory.

**Specification pack:** The authoritative product and implementation documents under `specs/clinic-inventory-specs/`. Documents elsewhere are not part of the specification pack unless explicitly incorporated.
