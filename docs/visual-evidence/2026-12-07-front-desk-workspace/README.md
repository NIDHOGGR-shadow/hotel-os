# Front-desk workspace visual evidence

**Date:** 2026-12-07  
**Branch:** `codex/online-food-inventory-ui`  
**Route:** `manage.html` front-desk workspace  
**Browser:** headless Chromium using synthetic auth/config and read-only API fixtures.

## Acceptance recorded

- Rendered two synthetic reservations, the reservation-approval queue, arrival/departure requests, guest privacy requests, receipt verification and the guest-request inbox.
- Swept 320, 360, 390, 430, 768, 834, 1024, 1280, 1440 and 1920 px. No horizontal overflow occurred.
- Fixed a tablet layout defect where the reservation change/cancellation control was constrained to a narrow side column; the staff reservation card now lays out as a full-width block.
- At 390 px, keyboard focus had a visible 3 px outline, axe reported zero WCAG 2.1 AA findings, and there were no browser page errors.
- No write operations were attempted; the fixture recorded zero blocked writes.

## Captures

- `front-desk-workspace-390.png`
- `front-desk-workspace-834.png`
- `front-desk-workspace-1440.png`

## Limits

The workspace used an invented fixture identity, a synthetic front-desk role, and synthetic reservation records. The browser intercepted the staff configuration, auth identity, and operations API; it did not connect to Supabase or use a real staff account or guest records. This does not establish backend authorization, real staff sign-in, mutation outcomes, screen-reader support, physical-device behavior, operator acceptance, or parity with an approved staff design (none was supplied). The visual sweep includes the front-desk staff route only, not every staff department.
