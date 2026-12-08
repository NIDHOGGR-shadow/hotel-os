# Facilities repair and completion recovery

**Date:** 2026-12-08  
**Page:** assigned facilities workspace, `manage.html`  
**Scope:** Synthetic Chromium fixture with an assigned room issue and isolated API responses. No live hotel data or writes were used.

## Checked flow

- A failed **Start repair** response retained the work note and left the issue **Awaiting facilities**. The accepted retry changed it to **Facilities in progress**.
- A failed completion response retained the repair note and kept **Mark repair complete** available. The accepted retry removed the resolved issue from the facilities queue. The UI states the room returns to housekeeping and remains unavailable until cleaning/inspection.
- Error copy now uses the backend's retry guidance once, without appending a second refresh instruction.
- Responsive widths 320, 360, 390, 430, 768, 834, 1024, 1280, 1440 and 1920 px had no overflow. Axe reported zero WCAG 2.1 A/AA findings at 390 px; Chromium reported no page errors.

## Captures

- `repair-start-retry-390.png`
- `repair-in-progress-390.png`
- `repair-complete-retry-390.png`
- `repair-resolved-390.png`

This verifies the facilities UI against synthetic responses. It does not verify real repair authorization, guest notification or the following housekeeping/inspection task in live hotel data.
