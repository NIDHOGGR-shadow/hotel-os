# Event and facility calendar

**Date:** 2026-12-08  
**Page:** manager workspace, Guest inbox → Event and facilities calendar  
**Scope:** Synthetic read-only Chromium fixture. No live hotel data or backend writes were used.

## Checked states

- Manager view displays a facility resource with partially reserved appointment capacity and an event venue at full capacity.
- Facility and event resources appear distinctly in the availability selector. Selecting an event disables the concurrent appointment-capacity field; selecting a facility enables and requires it.
- Responsive widths 320, 360, 390, 430, 768, 834, 1024, 1280, 1440 and 1920 px had no horizontal overflow.
- Axe reported zero WCAG 2.1 A/AA findings at 390 px. Chromium reported no page errors. The fixture sent only the `daily_reconciliation` and `list_guest_privacy_requests` read actions; mutation actions were disabled and none were attempted.

## Captures

- `manager-calendar-390.png`
- `manager-calendar-834.png`
- `manager-calendar-1440.png`

This verifies the manager calendar display and form state only. Authenticated hotel use, actual resource creation, staff slot confirmation, event cancellation/reassignment and full operator acceptance remain open.
