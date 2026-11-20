# 01. Product Specification

## 1. Purpose

A web-based inventory system for a clinic to track medical supplies and medicines: what is in stock, where it is, when it expires, and who moved it. The system must be installable on phones, tablets, and desktops as a PWA.

## 2. Goals

- Know current stock levels for every item at any time.
- Prevent stock-outs through low-stock alerts.
- Reduce waste through near-expiry alerts and first-expire-first-out (FEFO) guidance.
- Keep a full audit trail of every stock movement.
- Be simple enough for non-technical staff to use after a short training.

## 3. Non-goals (v1)

- Purchase orders and supplier invoicing
- Multi-branch transfers
- Billing or integration with an EMR/HIS
- Patient records (no patient names or medical histories are stored)
- Offline-first sync (read-only cached views are allowed; see `06-ui-spec.md`)
- Native app store builds (PWA only in v1)

## 4. Users and roles

| Role | Description | Typical person |
|------|-------------|----------------|
| ADMIN | Manages users, items, suppliers, categories, settings | Clinic manager or IT lead |
| MANAGER | Full stock operations, reports, adjustments, approvals | Supply in-charge |
| STAFF | Records receiving, issuing, and disposal | Nurse, midwife, or assistant |
| VIEWER | Read-only access to stock, alerts, and reports | Doctor or auditor |

Permission matrix is defined in `02-functional-requirements.md` (FR-AUTH-003).

## 5. Key concepts

- **Item:** a product the clinic stocks, such as "Paracetamol 500 mg tablet".
- **Batch (lot):** a physical lot of an item with its own batch number and expiry identity. Stock and moving weighted-average cost are tracked per batch; supplier and actual purchase price belong to receipts.
- **Transaction:** an immutable record of a stock change (receive, issue, adjust, dispose, return).
- **Low stock:** total on-hand quantity of an item is at or below its reorder level.
- **Near expiry:** a batch with stock remaining whose expiry date falls within the alert window (default 90 days).
- **FEFO:** when issuing, the system suggests the batch that expires first.

## 6. Scope of v1 by module

1. Authentication and user management
2. Item catalog (items, categories, storage locations)
3. Supplier management
4. Batch receiving
5. Stock issuing
6. Adjustments and disposal
7. Dashboard and alerts
8. Transaction history and audit log
9. Reports and exports
10. CSV import of items and opening stock
11. Barcode/QR scanning (camera and USB scanner)

## 7. Success criteria

- 100% of stock movements appear in the transaction log.
- Staff can issue an item in under 30 seconds from the stock list.
- Low-stock and near-expiry alerts are visible on the dashboard on first load.
- Zero stock-level discrepancies between the system and a physical count caused by the software (measured in the pilot).

The pilot is an operational release for real clinic staff and real inventory,
not a demonstration environment. Data integrity, security, auditability,
backup, and restore requirements are release blockers.

## 8. Glossary

| Term | Meaning |
|------|---------|
| SKU | Clinic-defined unique code for an item |
| Lot / Batch | Manufacturer or supplier lot number |
| FEFO | First expire, first out |
| PAR level | Same as reorder level in this system |
| Disposal | Removal of stock that is expired, damaged, or otherwise unusable |
