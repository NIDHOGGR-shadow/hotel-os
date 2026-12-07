# Booking and payment recovery visual evidence

**Date:** 2026-12-07  
**Branch:** `codex/online-food-inventory-ui`  
**Routes:** `book.html`, `payment-callback.html`  
**Browser:** headless Chromium with Playwright.

## Covered states

- Synthetic availability returned one room for a two-night stay. The page showed the selected room, dates, guests, nightly rate and estimated total; the total matched the checkout form amount.
- An intercepted checkout POST returned a recovery-required conflict. The rendered state linked to payment status and warned that the prior payment/booking remains unresolved before offering a separate booking action. No provider checkout URL was returned or opened.
- Payment callback fixtures rendered (1) payment received while the room remained unconfirmed, (2) a verified confirmed stay, and (3) a declined payment. The pending state explicitly says not to pay a second time and shows the verified fixture receipt.
- The callback route was swept at 320, 360, 390, 430, 768, 834, 1024, 1280, 1440 and 1920 px with no horizontal overflow. Booking and callback axe runs had zero findings; there were no browser page errors.
- Mobile callback action buttons now wrap at a readable width. Two low-contrast labels in the callback receipt header/disclaimer were darkened after the confirmed-state axe run identified them.

## Captures

- `booking-selected-390.png`
- `checkout-recovery-390.png`
- `payment-received-room-pending-390.png`
- `payment-confirmed-390.png`
- `payment-failed-390.png`

## Limits

Every API response was intercepted and synthetic. No payment provider was contacted, no checkout request reached the application server, and no reservation/database state was written. This does not verify provider callbacks or live booking status. Changed-price consent and declined/expired reservation modification states remain open for rendered acceptance. No screen reader, physical device, or hotel operator review was performed.
