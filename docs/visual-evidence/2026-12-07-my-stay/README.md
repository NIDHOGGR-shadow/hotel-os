# My Stay modification recovery visual evidence

**Date:** 2026-12-07  
**Branch:** `codex/online-food-inventory-ui`  
**Route:** `stay.html`  
**Browser:** headless Chromium with synthetic API responses.

## Covered states

- Declined and expired date-change requests both keep the original confirmed dates visible, state that the original stay remains active and unchanged, and present a new request form.
- Replacement dates returned a synthetic estimate of ₦4,500.00 versus the booked ₦1,500.00. The page described the ₦3,000.00 increase and required the guest to accept that exact estimated total before the submit control enabled.
- The follow-up recovery check sent a reschedule request with replacement dates, reason, accepted estimate and a stable request ID. A simulated 503 preserved those inputs and consent. Retrying reused the same request ID; the API then returned a pending request. The page kept the original confirmed dates, explained that the hotel must approve the request, and hid the new-request form while approval is pending.
- Cancellation requests hide and disable replacement-date and price-estimate controls, preserve the reason after a simulated 503, reuse the same request ID on retry, and remain pending while the original confirmed dates stay visible.
- The arrival handoff check simulated a temporary front-desk API failure and retry with the same request ID. The page stayed at **Confirmed** and showed **Awaiting front desk confirmation** until the API later returned `checked_in` and a resolved arrival handoff; only then did the page show **Checked in** and offer the departure handoff.
- The departure handoff followed the same rule: a failed request retried with the same ID, stayed pending while the reservation remained **Checked in**, and showed **Checked out** only after the API returned a resolved departure handoff.
- My Stay now links directly to the existing private-feedback and complaint-follow-up contact topics. Both query selections were verified at the destination form. The feedback section was checked at 10 widths from 320–1920 px, with no overflow or page errors and zero axe findings at 390 px in linen and graphite.
- Added a contrast-safe solid header and a distinct status panel so the recovery notice is visually separated from profile actions and the new request form.
- Tested widths 320, 360, 390, 430, 768, 834, 1024, 1280, 1440 and 1920 px in declined linen and expired graphite states. No horizontal overflow or JavaScript page errors. Axe reported zero findings at 390 px in either theme.

## Captures

- `my-stay-declined-390-linen.png`
- `my-stay-expired-390-graphite.png`
- `my-stay-price-consent-390-linen.png`
- `date-change-retry-390.png`
- `date-change-pending-390.png`
- `cancellation-retry-390.png`
- `arrival-handoff-pending-390.png`
- `arrival-confirmed-390.png`
- `departure-handoff-pending-390.png`
- `departure-confirmed-390.png`
- `my-stay-feedback-390.png`
- `my-stay-feedback-390-graphite.png`
- `my-stay-feedback-834.png`
- `my-stay-feedback-1440.png`
- `my-stay-profile-390.png`
- `my-stay-profile-390-graphite.png`
- `my-stay-transferred-readonly-390.png`

## Limits

The My Stay API and price quote were intercepted with fixtures. No verified guest data or live change request was used; the pending approval response is synthetic. Feedback links lead to the hotel's existing general enquiry form and are not bound to a verified stay. The current API does not support stay-linked ratings, reply preference, public-review consent or publication destination. This is not live hotel approval, a final quote, a screen-reader or physical-device check, or hotel operator acceptance. Existing backend/user-policy dependencies around approved date-change rules, refunds and personal-data retention remain open.

## Profile and privacy request retry acceptance

An isolated 390 px Chromium fixture verified that a same-tab checkout can show the accountless guest profile, while a transferred read-only access code keeps the profile controls hidden. A contact-change request and a data-access request each received a simulated 503 followed by an accepted retry; both retries reused the original request ID, and the contact-change form retained its entered value after the failure. No real guest information or privacy request was used.

The expanded profile view had no horizontal overflow at 10 widths from 320–1920 px. Axe reported zero WCAG 2.1 AA findings at 390 px in linen and graphite. A changed contact payload received a fresh request ID. Captures show the expanded same-tab profile and the transferred read-only view.

The initial check found that the browser generated a new request ID on every retry even though the server deduplicates these actions by request ID. `guest-stay.js` now preserves a request ID for the same contact-change payload and for each pending data-access/deletion action, then clears it after a confirmed response. Focused UI and browser acceptance passed. The full `npm test` suite passed with 705 tests: 703 passed, 0 failed and 2 production-smoke tests skipped; `node --check guest-stay.js` and `git diff --check` passed.
