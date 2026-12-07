# Booking summary browser evidence

**Status:** rendered UI checks passed on the source tree used for this change. This is not visual parity sign-off or integrated hotel acceptance.

- Browser: headless Chromium through Playwright.
- Viewports checked: 320, 360, 390, 430, 768, 834, 1024, 1280, 1440 and 1920 CSS px.
- Themes checked: linen and graphite at 390 px; captured summary panels are provided for both.
- Assertions: the selected room, dates, guest count, nightly rate and estimated room total render; the total equals the checkout form's displayed room amount for the fixture; the mobile summary precedes checkout; no horizontal overflow or page errors.
- Test-only service responses: one synthetic King room at NGN 1,000 per night for a two-night stay (one room available). Availability and checkout-readiness requests were served by an ephemeral local HTTP fixture. No guest data, Supabase, payment provider, checkout POST, database write or deployment was used.
- Limit: this verifies rendered behavior with synthetic data only. It does not verify the live API, final server-calculated quote, taxes/fees contract, screen-reader behavior, real devices, or parity against the original Brilliant frames.

Captures:

- `booking-summary-390-linen.png`: phone summary card.
- `booking-summary-390-graphite.png`: phone summary card in graphite theme.
- `booking-summary-834-linen.png`: tablet page.
- `booking-summary-1440-linen.png`: desktop page.
