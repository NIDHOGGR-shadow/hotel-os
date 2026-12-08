# Facility appointment guest flow

**Date:** 2026-12-08  
**Page:** `services.html?topic=facility_appointment#request-service`  
**Scope:** Isolated Chromium fixture with synthetic guest-enquiry responses. No live hotel data or backend writes were used.

## Checked journeys

- The facility appointment query selection opened the date/time/participant fields and loaded the fixture's hotel-local date minimum (`2026-12-08`).
- A simulated 503 preserved the guest's date and request details. Retrying reused the same idempotency request key and displayed a pending reference, never an unconfirmed booking.
- Private tracking showed the fixture's confirmed resource and time only after the tracking endpoint returned booking details.
- The first responsive pass exposed horizontal overflow from the 64-character private tracking code at 320–430 px and 834–1024 px. `site-shell.css` now wraps that code at arbitrary character boundaries.
- After the fix, widths 320, 360, 390, 430, 768, 834, 1024, 1280, 1440 and 1920 px had no horizontal overflow. Chromium reported no page errors. Axe found zero WCAG 2.1 A/AA findings at 390 px in linen and graphite themes.

## Evidence

- `facility-pending-390-linen.png` — accepted request with pending confirmation and private tracking details.
- `facility-confirmed-390-linen.png` — tracking response with confirmed resource/date/time.
- `facility-form-390-linen.png`
- `facility-form-390-graphite.png`
- `facility-form-834-linen.png`
- `facility-form-1440-linen.png`

This is frontend fixture acceptance only. Live property availability, staff scheduling/confirmation, notification delivery and authenticated hotel acceptance remain separate backend/operator requirements.
