# Staff sign-in visual evidence

**Date:** 2026-12-07  
**Branch:** `codex/online-food-inventory-ui`  
**Route:** `manage.html` (unauthenticated)  
**Browser:** headless Chromium; synthetic `staff-config` response and no session or credentials supplied.

## Acceptance recorded

- Rendered the existing staff sign-in screen at 320, 360, 390, 430, 768, 834, 1024, 1280, 1440 and 1920 px. No horizontal overflow occurred.
- Checked linen at 390, 834 and 1440 px and graphite at 390 px. Axe reported zero violations at 390 px in both themes.
- Focused the email field from the keyboard; the focus indicator was visible with a 3 px outline.
- No browser page errors occurred.

## Captures

- `staff-login-390-linen.png`
- `staff-login-390-graphite.png`
- `staff-login-834-linen.png`
- `staff-login-1440-linen.png`

## Limits

This is a synthetic, unauthenticated presentation check. The staff configuration was supplied by a fixture and other API calls were intercepted; no real credentials, staff session, backend data, authenticated dashboard, mutation, screen-reader, physical device, or hotel operator acceptance was tested. The frontend assignment's reviewed design set contained no dedicated staff/management frames, so visual parity for this route has no approved reference. Real authentication acceptance depends on an isolated preview configuration and authorized test staff account; broader role-specific screen design and workflow acceptance remain open.
