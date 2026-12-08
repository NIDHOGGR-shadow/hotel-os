# Core booking and stay lifecycle — independent hosted QA, 8 December 2026

Candidate source 063d9395f5326dfbf4dc3cc64c2f7bb49b998b68. Existing isolated PostgreSQL project hotel-os-clean-acceptance-20261207, 45 historical migration entries. No production operations.

## QA-CORE-BOOKING: PASS

Executed the eight exact pinned components of the public-booking suite in scripts/hosted-sql-acceptance.json. Four candidate migration blobs match that manifest byte-for-byte; the first three fixtures also match the candidate. The fourth fixture (backend-unpaid-hold-lifecycle.sql, blob 03d4f1937a672b389c65df36d4b0eb2dc1e890ea) came from the pinned backend commit 88fd5fd54bd000c24cacc6691155b5d2ceff9a31. Public profile and booking scope, hotel-local date checks, owner lead recovery and unpaid-hold lifecycle passed together. Rollback confirmed properties=0, reservations=0, users=0, storage objects=0, migration history=45.

## QA-STAY-HANDOFF: PASS

New reusable tests/sql/core-stay-handoff.sql adapts the existing reservation approval regression to the approved hosted rollback environment. It creates a synthetic verified checkout row (not a real payment), checks denied departure before arrival, guest replay, cross-property and wrong role denial, confirmation only by front desk, contradictory decision rejection, repeated approval idempotency, exactly one correct-room housekeeping task, unaffected other room, and exactly two transition/decision audit entries. Executed actual installed PostgreSQL routines and verified zero reservations and housekeeping rows after rollback. No QR camera, actual Auth session, concurrency, provider, browser or fresh migration chain acceptance is implied.

No language change, new product features, paid runner, deployment or production write. Final integrated runtime acceptance and pending migrations remain mandatory before release.
