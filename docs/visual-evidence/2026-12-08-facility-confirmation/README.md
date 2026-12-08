# Facility appointment confirmation recovery

**Date:** 2026-12-08  
**Page:** assigned facilities staff workspace, `manage.html`  
**Scope:** Isolated Chromium fixture with synthetic records and API responses. No live hotel data or writes were used.

## Checked flow

- Assigned facilities staff saw only a matching facility appointment slot with remaining capacity for the requested date, time and participant count.
- A simulated capacity conflict kept the request unconfirmed. Retrying reused the same idempotency key; only the accepted fixture response rendered the confirmed facility and appointment time.
- Responsive widths 320, 360, 390, 430, 768, 834, 1024, 1280, 1440 and 1920 px had no overflow. Axe reported zero WCAG 2.1 A/AA findings at 390 px; Chromium reported no page errors.

## Captures

- `facility-capacity-conflict-390.png`
- `facility-slot-confirmed-390.png`

This verifies the assigned facilities staff path using a synthetic fixture. It did not contact a guest or reserve live capacity. Property schedules, guest notification and operator acceptance remain open.
