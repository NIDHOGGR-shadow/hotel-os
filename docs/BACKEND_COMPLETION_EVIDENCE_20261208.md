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
