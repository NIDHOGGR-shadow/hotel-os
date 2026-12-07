# Paid food-order queue visual evidence

**Status:** isolated rendered UI checks passed for the queue component. This is not staff acceptance or design-parity sign-off.

- Browser: headless Chromium using the system browser.
- Viewports: 390, 834 and 1440 CSS px.
- Rendered source: the repository `staff-receipt.js`, `manage.css` and `hotel.css`, in an isolated management-page shell.
- Fixture: one synthetic paid food order for a two-item room delivery, awaiting preparation, with `legacy_review` inventory state. API reads return this fixture only. No authenticated user, live order, database, payment, network write or deployment was used.
- Checks: payment, kitchen, handoff, receipt and ingredient states are visible; the manager review and preparation actions render; no horizontal overflow or page JavaScript errors occurred. The queue actions showed a visible 3 px keyboard focus outline in a manual tab sequence. Axe reported zero violations within the queue panel.
- Related tests: `tests/food-inventory-ui.test.mjs` passed all five tests on the current source tree.
- Limits: no dedicated staff/management Brilliant screen asset was present in the supplied design archive. This does not verify the complete authenticated `manage.html` dashboard, backend-connected permissions, full-workflow keyboard operation or screen-reader behavior, physical devices, or operator acceptance.

Captures:

- `paid-food-orders-390.png`
- `paid-food-orders-834.png`
- `paid-food-orders-1440.png`
