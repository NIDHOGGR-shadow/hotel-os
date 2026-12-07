# Facilities workspace visual evidence

**Date:** 2026-12-07  
**Branch:** `codex/online-food-inventory-ui`  
**Route:** `manage.html` facilities workspace  
**Browser:** headless Chromium using synthetic auth and read-only API fixtures.

## Acceptance recorded

- Rendered an assigned open maintenance issue with its property room number, fault description, assigned technician, work-note field and “Start repair” action.
- Fixed the old display that showed the final six characters of a room UUID in place of the room number. The staff route now reads the property-scoped room list and resolves each issue to its room number; manager dispatch uses the same mapping.
- Swept 320, 360, 390, 430, 768, 834, 1024, 1280, 1440 and 1920 px. No horizontal overflow occurred.
- At 390 px, keyboard focus had a visible 3 px outline; axe reported zero WCAG 2.1 AA findings; there were no browser page errors.
- No write operations were attempted; the fixture recorded zero blocked writes.

## Captures

- `facilities-workspace-390.png`
- `facilities-workspace-834.png`
- `facilities-workspace-1440.png`

## Limits

The browser used a synthetic facilities identity, room and fault. Configuration, auth and API reads were intercepted; no real staff account, database record or mutation was used. This does not establish live authorization, repair transitions, housekeeping handoff, screen-reader support, physical-device behavior or operator acceptance. No dedicated facilities design frame was supplied.
