# Room details visual evidence

**Status:** the room-listing → room-detail → booking route and the detail screen passed isolated browser checks. This is not hotel acceptance or design-parity sign-off.

- Browser: headless Chromium with local static source files and a synthetic catalog response.
- Viewports: overflow sweep at 320, 360, 390, 430, 768, 834, 1024, 1280, 1440 and 1920 CSS px. Captures: listing at 390; detail at 390 in linen and graphite themes, 834 linen and 1440 linen.
- Source: `rooms.html`, `live-room-catalog.js`, `room.html`, `room-detail.js`, `room-detail.css`, `hotel.css` and `site-shell.css`.
- Fixture: one synthetic room type with capacity, NGN nightly rate and two illustrative room images. No hotel catalog API, guest data, availability lookup, checkout, database, payment or deployment was used.
- Checks: room details link opens the selected room; “Check availability” carries the same room ID into booking; the gallery keyboard control changes the main image and caption; keyboard focus is visible with a 3 px outline; axe reported zero violations in the detail region; neither rooms listing nor detail page had horizontal overflow across the 10-width sweep and no page JavaScript errors occurred.
- Tests: `tests/room-detail.test.mjs` covers catalog-backed rendering, safe error and empty-photo states, gallery selection, and both routes.
- Backend dependency: the public catalog provides name, capacity, nightly rate and photos but no room description, bed configuration, amenities or policies. The UI does not invent those details. Those fields need approved property content and an authorized catalog contract.
- Limits: screenshot photos are illustrative fixture assets, not verified Hotel photography. No live API, screen-reader, physical-device, full workflow keyboard, hotel operator or design-reference acceptance is claimed.

Captures:

- `rooms-listing-390.png`
- `room-detail-390-linen.png`
- `room-detail-390-graphite.png`
- `room-detail-834-linen.png`
- `room-detail-1440-linen.png`
