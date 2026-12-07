# Inventory workspace visual review

Isolated Chromium render of the invitation-only inventory role using synthetic, read-only fixture data. It shows a low stock item, a pending physical count with a variance, supplier entry, draft purchase order controls, and an existing draft order. The fixture blocked every mutation; no supplier, movement, count or purchase-order change was submitted.

Widths 320, 360, 390, 430, 768, 834, 1024, 1280, 1440 and 1920 had no horizontal overflow. At 390 px, axe reported zero WCAG 2.1 A/AA violations, keyboard focus had a visible 3 px outline, and there were no page errors.

This review does not validate real authorization or inventory records. Supplier contact, stock movement, count submission and approval, purchase order submission and receipt still need backend-connected hotel acceptance. Inventory does not send or pay suppliers. Assistive-technology review, staff device testing, operator acceptance and a dedicated approved design frame remain unverified.
