# Event slot confirmation recovery

**Date:** 2026-12-08  
**Page:** assigned events staff workspace, `manage.html`  
**Scope:** Isolated Chromium fixture with synthetic records and API responses. No live hotel data or writes were used.

## Checked flow

- An assigned event enquiry showed only matching venue/date/time/party-size availability.
- The first confirmation returned a synthetic capacity conflict. The enquiry stayed unconfirmed, and the message now tells staff once to refresh availability and choose again.
- Retrying sent the same `p_request_key`. Only after the fixture accepted the second request did the UI show the venue/time as confirmed and the arrangement as confirmed.
- Responsive widths 320, 360, 390, 430, 768, 834, 1024, 1280, 1440 and 1920 px had no overflow. Axe reported zero WCAG 2.1 A/AA findings at 390 px; Chromium reported no page errors.

## Captures

- `event-capacity-conflict-390.png`
- `event-slot-confirmed-390.png`

This verifies the assigned events staff confirmation path using a fixture. It did not contact a guest or reserve a real venue. Live authorization, notification delivery, date/time and capacity acceptance, cancellation/reassignment policy and hotel operator acceptance remain open.
