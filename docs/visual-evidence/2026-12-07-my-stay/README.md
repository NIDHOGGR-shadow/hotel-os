# My Stay modification recovery visual evidence

**Date:** 2026-12-07  
**Branch:** `codex/online-food-inventory-ui`  
**Route:** `stay.html`  
**Browser:** headless Chromium with synthetic API responses.

## Covered states

- Declined and expired date-change requests both keep the original confirmed dates visible, state that the original stay remains active and unchanged, and present a new request form.
- Replacement dates returned a synthetic estimate of ₦4,500.00 versus the booked ₦1,500.00. The page described the ₦3,000.00 increase and required the guest to accept that exact estimated total before the submit control enabled. The request was not submitted.
- Added a contrast-safe solid header and a distinct status panel so the recovery notice is visually separated from profile actions and the new request form.
- Tested widths 320, 360, 390, 430, 768, 834, 1024, 1280, 1440 and 1920 px in declined linen and expired graphite states. No horizontal overflow or JavaScript page errors. Axe reported zero findings at 390 px in either theme.

## Captures

- `my-stay-declined-390-linen.png`
- `my-stay-expired-390-graphite.png`
- `my-stay-price-consent-390-linen.png`

## Limits

The My Stay API and price quote were intercepted with fixtures. No verified guest data was used and no change request was submitted. This is not live hotel approval, a final quote, a screen-reader or physical-device check, or hotel operator acceptance. Existing backend/user-policy dependencies around approved date-change rules, refunds and personal-data retention remain open.
