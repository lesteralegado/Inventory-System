# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

The pilot targets an installable progressive web app for phones, tablets, and desktops.

## Users

- Clinic staff, including nurses, midwives, and assistants, receive, issue, and dispose of stock.
- Supply managers oversee stock operations, adjustments, approvals, and reports.
- Administrators manage accounts, catalog records, and settings. Viewers, such as doctors and auditors, have read-only access according to their permissions.

Open decision: whether to prioritize clinic staff or supply managers when their UI needs compete.

## Product Purpose

Clinic Inventory helps staff know what medicines and supplies are available, where they are stored, when they expire, and who moved them. The pilot targets issuing an item from the stock list in under 30 seconds, showing low-stock and near-expiry alerts on the first dashboard load, and recording every stock movement in the transaction log. Physical counts are the pilot check for software-caused discrepancies.

## Positioning

Stock on hand is computed from immutable transactions. The batch is the unit of expiry and cost tracking, and first-expire-first-out guidance directs staff to the earliest-expiring eligible batch when issuing stock.

## Operating Context

Staff work with physical packages, delivery references, batch numbers, and expiry dates. Receiving supports item lookup and batch confirmation, with a review of batch and quantity before saving. The specification treats barcode and QR scanning as first-class input for repeat stock work.

## Capabilities and Constraints

- Apply role permissions to actions and navigation. Use the permission matrix in the functional requirements.
- The pilot covers clinic inventory. Purchasing, supplier invoicing, multi-branch transfers, billing, and patient records are outside its scope.
- The PWA requirements allow labeled, potentially stale read-only data offline. Stock-changing actions require a connection.
- Display dates in the clinic's `Asia/Manila` time zone where applicable and show costs in PHP.

## Brand Commitments

Display the configured clinic name. Use staff terms such as “Receive,” “Issue,” and “Dispose,” and explain unfamiliar inventory terminology when it first appears. Custom branding is outside the pilot scope.

## Evidence on Hand

The [specification pack](specs/clinic-inventory-specs/) is authoritative for pilot scope, workflow, and acceptance criteria. The existing web app and its tests show the implemented sign-in, catalog, and receipt workflows. The pilot targets above are acceptance criteria.

## Product Principles

- Put stock shortages and expiry risks where staff can act on them promptly.
- Keep frequent tasks quick with search, scanning, and short forms.
- Show the batch and quantity before committing stock changes, and preserve a traceable record of each movement.
- Keep workflows understandable after short training and usable on a clinic phone, tablet, or desktop.

## Accessibility & Inclusion

Support widths down to 360 CSS pixels and touch targets of at least 44 by 44 pixels, as specified in the [UI and UX specification](specs/clinic-inventory-specs/06-ui-spec.md).
