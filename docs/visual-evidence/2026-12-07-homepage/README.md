# Public homepage and route visual pass

**Date:** 2026-12-07  
**Branch:** `codex/online-food-inventory-ui`  
**Scope:** Homepage room discovery, public navigation, booking-date search, and a cross-page responsive/axe sweep of the public hotel pages.

## Homepage evidence

- The homepage now renders room cards from `/api/public-catalog`. The name, capacity, image and nightly rate come from the response; detail and availability links preserve its `roomTypeId`.
- Replaced the public sample room cards with the catalog renderer and responsive action links. The existing booking search continues to route to `/book.html` with the selected dates and guest count.
- Fixed the mobile date search position so the fixed navigation no longer covers it. The search uses a single column at 360 px and below.
- Captures: `homepage-320-linen.png`, `homepage-390-linen.png`, and `homepage-1440-linen.png`. The fixture used one synthetic catalog room.
- Tested widths 320, 360, 390, 430, 768, 834, 1024, 1280, 1440 and 1920 px. No horizontal overflow or browser page errors. Axe reported zero findings on the homepage at 390 px. Keyboard focus on the experience action was visible with a solid 3 px outline.

## Public route sweep

The same synthetic catalog/menu fixture was loaded across `/`, `/rooms.html`, `/dining.html`, `/experiences.html`, `/events.html`, `/services.html`, `/gallery.html`, `/contact.html`, `/about.html` and `/offers.html`. Each page had zero horizontal overflow at all 10 widths, zero JavaScript page errors, and zero axe findings at 390 px. This sweep checked page rendering and accessibility rules; it did not complete each form/order/booking interaction.

A stray shell startup diagnostic at the start of `services.html` was removed. The shared light-theme accent was darkened to meet text contrast. Tests now verify public HTML begins with its doctype and contains no shell startup output.

## Limits

Catalog and menu data were synthetic. The hotel has not verified property-specific identity, photography, room descriptions, amenities, facilities, policies, prices or public copy. No real booking/payment, form submission, screen reader, physical device, operator review, landscape, zoom, reduced-motion or backend-connected preview was tested. Existing board photography remains illustrative until the hotel confirms rights and identity through the catalog photo workflow.
