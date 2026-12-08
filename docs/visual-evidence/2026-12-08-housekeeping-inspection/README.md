# Manager room inspection recovery

**Date:** 2026-12-08  
**Page:** manager overview, housekeeping inspection queue in `manage.html`  
**Scope:** Synthetic Chromium fixture with isolated staff and room data. No live hotel data or writes were used.

## Checked flow

- The manager checklist rejects **Approve room ready** until all five inspection items pass; the invalid decision sends no request.
- Re-clean requires an inspection note. An empty note is blocked by form validation.
- A simulated server failure leaves the completed cleaning in the inspection queue and shows a single retry instruction. The accepted retry removes it from inspection and returns the room to **Pending cleaning**, still unavailable.
- The inspection UI had no overflow at widths 320, 360, 390, 430, 768, 834, 1024, 1280, 1440 and 1920 px. Axe reported zero WCAG 2.1 A/AA findings at both 390 and 1920 px; Chromium reported no page errors.
- The 1920 px review found low-contrast sidebar labels. `manage.css` now uses darker label colors meeting 4.5:1 contrast on the white sidebar. The retry message also no longer appends duplicate refresh guidance when the API already provides it.

## Captures

- `inspection-checklist-390.png` — invalid ready decision rejected.
- `inspection-retry-390.png` — temporary API failure, room remains in inspection queue.
- `reclean-pending-390.png` — accepted re-clean, room returns to pending cleaning.

Pass-to-ready and maintenance-escalation outcomes, live authorization, real backend transition acceptance, device/assistive-technology review and hotel operator acceptance remain unverified.
