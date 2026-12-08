# Frontend commercial handoff — 8 December 2026

## Decision

Close the frontend implementation workstream for integration and commercial preparation. Samuel has directed that remaining refinements must not delay selling. Defer missing-original-frame comparison and physical handset certification from the frontend handoff; these are not recorded as passes. Continue with the existing working product and honest property-specific onboarding. Do not add speculative features, redesign the interfaces or restart completed work.

Commercial outreach and client discussions may proceed. This decision is NOT approval to promote a release, take guest payments for an unverified property, bypass access controls, or claim that the complete integrated system has passed production acceptance. Confirm each property's real booking, payment configuration and authenticated staff/owner access before activating it. Do not advertise unsupported currencies, provider methods, signed identity issuance, folio checkout, or unverified department capabilities as available.

## Exact integration handoff

Frontend implementation: `f0f6b6d44fca2189c51a7f16866808ca45dc92ad`, preview READY on Vercel at https://hotel-ddiupie3q-eniolasanya37-1362.vercel.app (dpl_8qRHme9uHbqMqSiWptioR3Bg6e63). READY establishes a build/deployment record, not application or authentication acceptance.

Integrated snapshot: `6838ffa8f79a177366b01f2c016fe8e0c42cafb3`. Compared all changed non-documentation blobs in frontend against original baseline 624518f4a3f36e57d461d25952ca99fe97c0ea1e. 35 of 37 exact matches. The other two were inspected line by line: manage.js adds review_food_inventory to the bounded recoverable-write allowlist; staff-food-queue.js adds inventory_status validation, legacy stock-review display and manager/owner confirmation with verified acknowledgements. These are deliberate integrated contract extensions; do not overwrite them with the standalone frontend. All 37 source changes are present or reconciled in this inspected snapshot. Evidence and the exact CSS contrast fix are integrated. No additional source changes are required from this comparison.

Production alias https://hotel-os-livid.vercel.app still resolves to main `0e9262d6ceb40dd6a49a14413dd23b58235b94b2`, READY (dpl_14uLkY77TTACcqL9pq2gm3MEj3zj). The integrated snapshot had no Vercel deployment in the inspected team. Do not describe the standalone frontend preview or the older production alias as the latest combined release.

## Verified scope

- Existing public discovery, booking, guest stay/receipts/support, staff and owner interfaces implemented against the available contracts.
- 847/849 passing frontend Node regression tests with zero failures; the two default-skipped production read-only smoke checks separately passed against the existing production main. No live payment initiated. See FRONTEND_SCANNER_20261208.md, FRONTEND_LIVE_SMOKE_20261208.md and ../qa/frontend-final-browser-20261208/README.md.
- 144 route/theme/viewport layout cases on the earlier frontend tree; 36 automated WCAG-tagged mobile route/theme scans on the final CSS tree, zero reported violations; real browser QR decoding with controlled video input. No full accessibility certification or physical-device claim.
- Owner-facing enquiry page and its fail-closed form/recovery implementation exist at /hotel-os-for-hotels.html. Existing owner-lead regression coverage passed in the recorded frontend run. Direct production enquiry readiness could not be independently retrieved during this handoff; no form submission, fabricated contact or change to verification configuration. Do not promise the online enquiry form is operational without checking readiness.

## Release boundary and ownership

Agent 05/06: exact integrated regression/build, actual authenticated role journeys with authorized isolated property/accounts, deployment and mandatory business/security acceptance. Operator: property branding/room inventory/rates, payment provider and notification configuration, and actual phone QR check before staff rely on scanning (manual receipt verification remains available). Original 41 design frames remain unavailable; no pixel-perfect claim. Newly integrated folio/identity routes are gated and are not claimed as finished customer features (see docs/qa/LATEST-PAYMENT-FRONTEND-INTEGRATION-20261208.md).

This is a commercial frontend handoff, not a full-system release approval. No new runner, provider operation, access-control change, production deployment, main merge or GitHub Actions dispatch was initiated in this increment. Earlier runner usage and evidence limitations remain as previously recorded.
