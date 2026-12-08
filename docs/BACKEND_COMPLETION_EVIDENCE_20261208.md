# Agent 02 backend completion: catalog authorization checkpoint

Date: 2026-12-08. Scope: backend/database only. No release approval.
Base: `9cca28685dc559598554dc521f89fd01f18d9685` (codex/backend-infrastructure). Base tree: `cf9d25e1367be89e9bfe8c0122b8caadc97067b1`.
Reconciled source: integration/hotel-os-closure-20261207 at `8d12ce759c26e2e215b81b0288e16b759f060ea2`.
Controls: P001, P002, P003, P007, P008, P011, P035, P036, P037, P044, P050, P052, P059, P062, P065, P067, P071, P074, P075, P079. Assignment: Agent 02.

## Catalog media authorization (BE-CAT-01)

Implemented: adopt the exact existing closure migration `20261207101000_catalog_media_authorization.sql` (blob 8971be4db07cfe340b2083e3f0b0649999672436) and its SQL regression fixture (blob 4ba11af370c4820982343779b583b7864437cda9). The storage policy used inner catalog name columns instead of the outer storage object path; the historical RPC filename regex and function grants also differed from the intended contract. Corrected role, object, path and audit checks. No historical migration rewritten, no API signature change and no dependency added. Preserve this migration ID when integrating; do not duplicate it under a new version.

## Actual hosted verification

Environment: existing clean isolated Hotel OS acceptance project (PostgreSQL 17), confirmed active separately from the Hotel production project. Read-only inventory found zero properties, auth users and storage objects before fixture execution. Migration inventory: 45 recorded entries, names matching the 45 backend source files; Supabase management API assigned different recorded version timestamps. The closure and backend tips diverge; the 59/60/61 reports are not evidence of this branch's complete migration chain.

BE-CAT-01 baseline: FAIL. Ran tests/sql/catalog-media-authorization.sql against existing schema; SQLSTATE P0001, "Unsafe catalog function grants".
BE-CAT-01 corrected: PASS. In a single explicit PostgreSQL transaction, applied the exact migration body without its outer BEGIN/COMMIT, ran the unmodified SQL fixture, then ROLLBACK. Set lock_timeout 5s and statement_timeout 45s. Returned "catalog metadata authorization fixture passed; transaction rolled back".
Assertions include function grants, owner/manager upload metadata and attachment, seven bad path cases, missing/foreign/null references, front-desk and inactive staff denial, anonymous upload denial, persisted attachment and audit assertions, exact object count and fixture cleanup.

This was managed PostgreSQL execution using synthetic JWT-role fixtures, not authenticated Storage API byte transfer or live browser acceptance. Migration was rolled back; no persistent schema modification, production operation, payment, email, paid resource, deployment or GitHub Actions run was requested or performed. The final source imports the exact tested SQL and fixture. The fixture does not establish real Auth login, MIME byte inspection, replacement/deletion, public image rendering, complete migration replay or concurrent revocation acceptance.

## Integration handoff

The branch adds one migration to the 45-file base. Its version precedes the latest base migration and already exists on the closure branch. Reconcile the union by exact IDs/blob contents, not by applying cumulative patches or assuming recorded management timestamps equal source filenames. Do not run a migration push or alter existing migration history until Agent 5 coordinates the chosen merged chain. Run fresh and upgrade replays and actual Storage/Auth acceptance in verified isolation. The remaining closure SQL, provider/identity scope, international currency rules, all departmental integration, worker delivery and end-to-end regression remain outstanding. No claim of 25% or full completion.

Branch-specific automatic Vercel deployment is disabled in the repository config solely to prevent an unapproved deployment on publication. No existing branch routing or deployment setting changed. No new environment variables.

## Status

Implemented and targeted hosted SQL fixture PASS: BE-CAT-01. Full regression, fresh chain, upgrade chain, concurrent authorization, actual Storage byte acceptance, integrated app, provider and deployment acceptance: NOT RUN on this candidate. Production release: NO GO.


## Checkpoint 2: staff invitation integrity and verified review database contract

BE-STAFF-01: source migration `20261207130619_staff_invitation_integrity_and_private_rls.sql` (blob 21345239a5278fdfcb0aa74dc7c954cac63e768c), test `tests/sql/staff-invitation-integrity.sql` (blob 6f503406f32aeb6eae5933c76e5bc782836808ab). The baseline fixture failed with SQLSTATE P0001 "Private RLS missing". The corrected fixture passed on the same managed PostgreSQL database, inside an explicit rollback transaction. It tests three private-table RLS controls, revoked public API privileges, denial of the legacy direct staff grant/owner demotion, verified initial owner claim and replay, events-role invitation, null role and cross-property rejection, revocation, invite claim and replay, optimistic stale update denial, deactivation/reactivation, final memberships and cleanup. Auth provider invitation emails and actual Auth sessions were not exercised.

BE-REVIEW-01: source migration `20261207093000_verified_guest_reviews.sql` (blob 002b7c6ff5c0753f7c12984e61d59d71fee94eff), test `tests/sql/verified-guest-reviews.sql` (blob 09b333454685fd81ca48fe210a2e77161ac86c5c). Corrected fixture PASS on managed PostgreSQL in a rollback transaction. It tests explicit consent, eligible completed stay, rejection of wrong property and invalid input, idempotent replay and conflicting submissions, moderation role isolation/version checks, public projection, consent withdrawal, audit minimization and cleanup. Verified-session records are synthetic fixtures; payment-provider acceptance is not implied. Guest and public catalog API wiring remains unverified and is not changed in this checkpoint.

BE-COMBINED-01: all three imported migrations, in source order (review, catalog, staff), executed in a single explicit transaction over the existing isolated 45-migration database. Ran the three original SQL fixtures sequentially, then ROLLBACK. Returned "combined review, catalog and staff fixtures passed; all schema and fixture writes rolled back". No production changes. The migration and fixture blobs are identical to the reviewed closure files. This is a combined targeted upgrade simulation, not a fresh migration chain or application regression.

### Migration reconciliation

Before these two new imports, the branch had 46 migration files and the integration closure had 63. Exactly 42 migration paths were shared, all with identical Git blob hashes. Four files existed only on the backend branch (online food inventory settlement, restricted self-service owner creation, reservation email outbox, public room rate limits). Twenty-one existed only on closure at that checkpoint. After importing staff and review the backend candidate contains 48 files; the closure contains 63; 44 paths are shared, 4 backend-only, 19 closure-only. A raw union would have 67 paths, not an accepted chain. The 59/60/61 historical totals do not match the current source inventories.

The distinct notification outbox migrations are especially important to reconcile rather than blindly applying both. Shared booking currency, payment settlement, receipt outbox and provider integration changes require Agents 3 and 4. No edits to their adapters. Continue integrating nonconflicting operational migrations and API handlers with Agent 5; run exact fresh and upgrade chain checks before installation. No persistent migration application or full-suite pass claimed.

## Checkpoint 3: nonbreaking operations database contracts
Imported exact closure migration blobs for daily close, shift handoffs, guest folio statements and reconciliation reviews. Added tests/sql/backend-operations-reconciliation.sql, actually executed against the existing isolated managed PostgreSQL 17 database after the four migration bodies in one transaction, then rolled back. Result: "operations: shift, daily close, folio statement, reconciliation review fixture passed". Assertions cover grants; team isolation, conflict and replay, separate acknowledgement, durable state and audit; daily report fingerprint, stale/current-date/foreign close denial, immutable close/replay; service-only minimal folio projection and wrong/unknown reference denial; accountant-only scoped reconciliation review, conflict/replay, foreign-reference denial and exactly-once audit. Synthetic ledger/verified-session fixtures are not real payment-provider tests. No persistent schema or fixture writes. No API/UI acceptance or full-chain replay. Source now has 52 migrations, of which 48 are shared with closure; four backend-only and 15 closure-only remain. Raw union still 67, not an accepted chain. The turnover version migration requires simultaneous client/API contract changes and the two outbox migrations need reconciliation; neither was applied blindly.
