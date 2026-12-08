# Front-desk arrival handoff recovery

**Date:** 2026-12-08  
**Page:** assigned front-desk workspace, `manage.html`  
**Scope:** Synthetic Chromium fixture with an isolated staff identity and handoff request. No live hotel data or writes were used.

## Checked flow

- An unresolved arrival request showed **Confirm check-in** and **Decline request**.
- A simulated API failure retained the request and both actions. Retrying sent the same decision; the accepted fixture response removed the request from the awaiting-front-desk list.
- Responsive widths 320, 360, 390, 430, 768, 834, 1024, 1280, 1440 and 1920 px had no overflow. Axe reported zero WCAG 2.1 A/AA findings at 390 px; Chromium reported no page errors.

## Captures

- `arrival-decision-retry-390.png`
- `arrival-decision-resolved-390.png`

This verifies the staff decision UI against synthetic responses. It does not establish live check-in, room readiness, real staff authorization or hotel operator acceptance.
