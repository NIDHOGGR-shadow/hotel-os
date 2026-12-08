# Housekeeping maintenance escalation

**Date:** 2026-12-08  
**Page:** manager overview, maintenance follow-up queue in `manage.html`  
**Scope:** Synthetic Chromium fixture with isolated staff and room data. No live hotel data or writes were used.

## Checked flow

- A manager inspection with a maintenance outcome required a note. A simulated API failure kept the inspection in place; the accepted retry created a maintenance issue and showed it as **Awaiting facilities**.
- The first assignment response failed but retained the selected synthetic facilities staff member. The retry removed duplicate refresh guidance and the accepted response showed the new assignee on the refreshed card.
- The first responsive pass found the issue card overflowed at 768–1280 px because its work note, textarea and action remained in a two-column manager record. The dispatch, inspection and maintenance list cards now use a stacked layout. Retest at 320, 360, 390, 430, 768, 834, 1024, 1280, 1440 and 1920 px found no page overflow.
- Axe reported zero WCAG 2.1 A/AA findings at 390 and 1920 px. Chromium reported no page errors.

## Captures

- `maintenance-retry-390.png`
- `maintenance-pending-390.png`
- `maintenance-assignment-retry-390.png`
- `maintenance-assigned-390.png`

This verifies manager escalation and assignment with synthetic responses. It does not verify facilities staff repair progress or completion, live authorization, property maintenance policy, room re-cleaning or operator/device acceptance.
