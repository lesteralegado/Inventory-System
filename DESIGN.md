# Clinic Inventory

## Interface

The workspace follows the structure of a clinic stock ledger. Staff find a product, check its available batches, review the movement, and record it. Managers read the same records to resolve exceptions. Give item identity, quantities, expiry, and the action awaiting confirmation the strongest emphasis on each screen.

## Foundations

Use the custom properties in `apps/web/src/design-system.css`. A paper-colored canvas and horizontal rules group records and filters. A pale sage sidebar shares its outer edge with the clinic name above it. A dark green rule marks the active destination. The dashboard puts linked stock-risk counts above the attention list and recent movements. On larger screens, the two lists sit side by side. Reserve semantic warning and danger colors for actionable conditions and accompany them with text. Set the configured clinic name beside the existing clinic mark. Set page titles in Georgia and controls in the system UI face. Use tabular numerals for comparable figures. The type scale covers page titles, section headings, body text, and supporting labels.

Use the spacing scale to keep labels close to their controls and separate tasks with larger gaps. Rules separate adjacent records. Use a bordered surface for a distinct task such as sign-in and elevation for overlapping menus. Icons accompany visible navigation labels, use a consistent stroke and remain hidden from assistive technology.

## Navigation and layout

Above 640 CSS pixels the role-aware navigation sits to the left. Search starts on the same line as the page title, and account controls share the right edge of the page content. At 640 pixels and below, frequent destinations move to a bottom bar with additional destinations under More. Search and scan remain in the header. Preserve access to profile, sign-out, keyboard navigation, and the skip link at every size.

Keep filter controls together above results. Align comparable quantities and costs. For phone layouts, keep item identity first and label values that move out of their desktop columns. Use real table headers for tabular data and preserve print layouts for receipts and reports.

## Actions and feedback

Use a filled teal button for a primary action, a bordered control for an alternative, and a text action for opening a record. Keep the batch, quantity, and resulting movement visible at confirmation. Explain empty results and error recovery near the affected task. Keep offline timestamps and the read-only state visible with cached stock.

Use visible keyboard focus, 44-pixel minimum touch targets, and explicit text for current, disabled, error, and pending states. Use short color transitions for pointer feedback and respect reduced motion. The product currently ships a light theme.
