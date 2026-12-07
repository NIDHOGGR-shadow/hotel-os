# Hotel OS engineering handoff

## 2026-12-07 backend/infrastructure proposal branch

Branch `codex/backend-infrastructure` is based on development commit `3ed16738c1242258f54a6744c92c7f203fa0176c`. The observed Vercel Hobby deployment failure was caused by 13 API entry points exceeding the 12-function limit. The health endpoint is now served through the existing public-availability dispatcher, with a rewrite preserving `/api/health`; a regression check enforces the 12-entry count and health response. Automatic Vercel deployment is disabled for this proposal branch so publishing it cannot create a preview against the project's currently observed production database configuration. See [VERCEL_RELEASE.md](VERCEL_RELEASE.md).

Local verification on this tree: **654 tests total, 652 passed, 0 failed, 2 skipped**; `npm run typecheck` passed. No external deployment or database migration was performed. The active Hotel Supabase project has migration-history drift relative to this branch, so it must not receive this branch's migrations until reconciled and independently verified. The private-schema RLS advisor finding was reviewed read-only; the flagged tables are not directly granted to `anon` or `authenticated`, and no exposure or safe policy change was established. The failed Vercel deployment was not retried. This code change reduces the configured entry count to the Hobby limit but still needs an authorized preview deployment to establish host acceptance.

The supplied four-upload archive was reviewed. The Dec 3 screen review identifies an unconnected paid-web-dining-to-kitchen/ingredient-stock path, plus unresolved property currency/time-zone behavior and department workflows. Those are recorded as acceptance gaps, not implemented by this routing fix. The OpenCode candidate bundle (`a8ea7fbe9914afdd4ec018401d31e8752625ad09`) predates the current development tree and is not copied wholesale; its separate remote integration branch contains substantial frontend and backend changes requiring their own review. The design photo and 260-screen visual archives remain references, not backend source.

This increment does not complete all backend/infrastructure acceptance: isolated PostgreSQL migration-chain verification, active-project schema reconciliation, deployment/runtime acceptance, backups/restore, monitoring/alerting, and hotel operator acceptance remain open. Production, payment credentials, shared database state, CI resources, deployment settings, and automatic deployment of this proposal branch are untouched.

**Status:** active development; not a production release. Sales remain paused.
**Repository:** https://github.com/NIDHOGGR-shadow/hotel-os
**Branch:** `chatgpt/guest-experience-20261204`
**Published branch state verified:** `20598060a63d019082c33b8cf7d04c7e724dbc0e` (includes Stripe international card checkout, owner staff access management, guest reservation approvals, revocable cross-device My Stay access, exact replacement-price consent and actionable decline/expiry recovery).
**Design archive:** the 260-screen ZIP remains a separate local artifact and is not hosted in this public repository. The CSV route map and Brilliant board URLs below are online; the archive was not duplicated into source.

## Verification evidence at this handoff

- Workstream 1 accountless guest identity/privacy lifecycle is published in draft PR [#37](https://github.com/NIDHOGGR-shadow/hotel-os/pull/37), based on the latest development tip `9f240bfb65e6c6bea14870213138381b4c36d0e2`. Published implementation commit `e56084b6f23d69e0d1229bbf4e3fc9752ee264e2` and merge checkpoint `2bde6f57cb04245fdc5442301d5075a86b27a053` passed GitHub Actions run [47556574912](https://github.com/NIDHOGGR-shadow/hotel-os/actions/runs/47556574912): isolated regression/typecheck and the complete disposable PostgreSQL migration chain including guest privacy property, role, replay, consent, contact-change and table-privilege checks. Repository verification run [47556574878](https://github.com/NIDHOGGR-shadow/hotel-os/actions/runs/47556574878) also passed. The third-party Vercel preview check failed without accessible logs; no deployment was requested, retried or changed. Local post-merge verification passed **649 total, 647 passed, 0 failed, 2 production-smoke skips**, TypeScript typecheck, JavaScript syntax and diff checks. No local PostgreSQL, shared Supabase project, production, payment sandbox, real guest data or live payment test was used.

The latest hosted GitHub Actions run [47555928136](https://github.com/NIDHOGGR-shadow/hotel-os/actions/runs/47555928136) passed for branch head `20598060a63d019082c33b8cf7d04c7e724dbc0e`:

- Isolated regression suite: **642 passed, 0 failed**.
- Backend TypeScript typecheck: **passed**.
- Complete migration chain applied in the GitHub Actions disposable PostgreSQL service; **44 PostgreSQL integration/concurrency tests passed, 0 failed**.
- The My Stay status query selects a deterministic latest request when timestamps tie. Guest decline/expiry recovery, exact reschedule price consent, and missing/reversed date guidance before price quotes are covered by hosted checks.

The current increment used GitHub Actions for database verification; no local Supabase/PostgreSQL database was started. This CI evidence does not replace authenticated hotel-user acceptance, visual parity, accessibility or live provider eligibility checks. Linting and a production build are not configured in `package.json`; do not report them as passed.

No live payment, production database, deployment, real guest data or production smoke test was used. Keep sales paused.

## Preserve and publish safely

The restaurant handoff is published as `61bd19bb4518ce6d1bfea5dae058be55f875f7d5`; the folio/reconciliation display accuracy update is published as `967cd96b4b55789bfe88f2b95d3e7e4a9483a070`; inventory cycle-count review is published as `ef45b1b088cf3cf3c88b83bdcea8fc7dadd0f5ce`, with hosted CI run `47537579269` passing both jobs. Manager audit review, owner staff access, invitation withdrawal, and My Stay review guidance are published and verified through CI. Preserve the existing branch work. Never reset, clean, stash, overwrite or force push. Review and stage intended files explicitly, retest, compare the remote tree with the tested commit and inspect CI before claiming verification.

Exclude `.env*`, credentials, guest/payment data, `node_modules`, local logs, and the offline design archive. The 260-screen CSV and original Brilliant board URLs below are the online design references. The ZIP is not currently hosted in this repository. `node_modules/` is ignored. No repository-local `.env` or other obvious credential file was present at inspection. Secret scanning is a review aid, not proof that every secret is absent; inspect all staged files before commit. Fake keys and identities inside tests are fixtures, not credentials.

## System outline and decisions

- Browser experience: static multi-page HTML/CSS/JavaScript; guest flows include public discovery, booking/checkout, contact/services, dining, receipts and the newer stay experience.
- Staff: role/property-scoped operations API and management pages; staff approval controls reservation changes; owners/managers, front desk, restaurant and finance roles have different capabilities.
- Staff access: owners can invite staff, view an owner-only team directory, change non-owner roles and deactivate/reactivate access. Each real access change is recorded in the property audit trail; owner identity is protected from this workflow.
- Audit: owners and managers can review a property-scoped recent activity summary; details that may contain private content are omitted from the read projection and UI.
- Server: Vercel serverless route adapters in `api/` dispatch to domain handlers in `server/`; `server/api-core.ts` centralizes validation and property-scoped operations.
- Persistence: Supabase PostgreSQL; migrations define RPCs, row-level permissions, audit/state transitions, locks and constraints. The application must not be represented as integrated with a live tenant until isolated environment configuration and acceptance are verified.
- Payments: Paystack remains the Nigerian NGN checkout; Stripe Checkout supports international card checkout through one `/api/stripe` action route for checkout, status and webhook processing. It stores provider/session identity, verifies signatures and server-retrieved amounts, and settles through a service-only database RPC. See [Stripe setup](STRIPE_SETUP.md). The UI offers an explicit provider choice; it does not infer guest nationality. Flags default off. Hosted CI passed, including the PostgreSQL settlement tests. Actual provider-account eligibility, provider configuration, fees/payouts and hotel-user acceptance remain unverified. Do not activate live checkout or issue real transactions during development.
- Decision: retain existing HTML/JS + TypeScript API + Vercel + Supabase architecture. Do not rewrite to a new framework merely to match older architecture notes. `docs/ARCHITECTURE.md` and `docs/ROADMAP.md` describe earlier recommendations and are not a description of the active implementation.
- Reservation decision: hotel approval precedes cancellation/reschedule/refund. Preserve the original booking until replacement confirmation. A refund is a separate authorized financial action tied to verified capture, not an automatic consequence of cancellation.

## Environment setup

1. Use Node 22+ and npm; install from `package.json` (`npm install`). No lockfile is tracked.
2. Copy `.env.example` only into a local ignored `.env` when needed. Inspect variable names and destination, never print secret values. The sample defaults are not usable credentials.
3. Use the disposable PostgreSQL service in GitHub Actions for migration and integration tests. Do not connect tests to a Supabase project unless its isolation is independently established and explicitly authorized.
4. Payment routing keeps Paystack as the Nigerian NGN route and Stripe for international card checkout. Provider credentials stay server-only. Feature flags remain off; do not activate live checkout or issue real transactions until separately authorized.
5. Vercel project settings and any preview database linkage require independent verification. Do not deploy or point previews at production for convenience.
6. Tests can be run with `npm test` and `npm run typecheck`. The isolated branch CI workflow starts a disposable PostgreSQL 16 container before applying every migration and running the database concurrency/approval suites. Do not run those guarded tests against an arbitrary existing database.

## Workstream 3 — department operations and handoffs

**Feature branch:** `codex/workstream-3-department-operations`  
**Base:** `cb75082cd61ac64b3d680ef9c8e6e42e7b4f1c0d` (latest development branch head before this increment)  
**Scope:** assigned operational work, event/facility availability and handoffs. Guest service intake remains in Workstream 2; billing and payment remain in Workstream 4.

### Source-backed responsibility audit

- Owner/manager: existing staff invitations, role changes, access withdrawal, audit review, housekeeping dispatch/inspection, inventory approvals, department assignment and reservation controls. This increment adds manager-owned event/facility resources and hotel-local availability.
- Front desk: existing reservation and general guest-service workflows. Event enquiries are no longer routed to front desk by default and front desk cannot read or mutate event-department work.
- Events: new invitation-only `events` membership role. Staff can read only event enquiries assigned to their active same-property membership, accept/update the enquiry, confirm a matching venue slot, record an exception, resume and complete.
- Facilities: existing assigned room-maintenance and facility-enquiry role. Assigned facilities staff can confirm a matching appointment slot, report/resume exceptions and complete the appointment.
- Housekeeping: existing pending-turnover assignment, staff cleaning, manager inspection, reclean loop and facilities-maintenance handoff.
- Restaurant: existing paid-order preparation, delivery exception, verified receipt redemption and guest progress; payment/refund work remains outside this stream.
- Concierge: existing assigned concierge/transport enquiries; service availability remains an explicit hotel follow-up and is not treated as booked.
- Inventory: existing draft purchase requests, manager approval, receiving, stock movement and manager-reviewed physical counts.

### Event and facility availability

The repository had guest preferred date/time fields and assignment RPCs, but no event-space or appointment availability model. The new migration adds property-scoped resources and hotel-local availability slots. Managers create resources and windows. Event resources require a party limit and allow one event booking per slot; a facility slot has an explicit appointment capacity. Overlapping active windows for one resource are rejected while the resource row is locked.

Assignment and acceptance do not reserve a slot. A current assigned event/facilities staff member or owner/manager must explicitly confirm a resource and matching slot. The transaction locks the enquiry and slot, checks active same-property authorization, department, preferred date/time, party limit and remaining capacity, then records the booking, updates the enquiry and audit trail atomically. A capacity race returns a recoverable conflict without changing the enquiry or consuming capacity. The booking request key makes retry after a lost response return the original booking.

Booked arrangements have version-checked `confirmed`, `in_progress`, `exception` and `completed` transitions. An exception needs an internal note; a completion resolves the original enquiry. Guest tracking returns only resource name, date, local start/end and booking status; internal notes and staff identity are excluded. Hotel OS records confirmation but does not send an email or message. Staff must contact the guest through the hotel's approved channel; notification delivery is not implemented by this increment.

Calendar times are hotel-local times stored without a timezone offset. The staff screen labels them as hotel local time. This follows the resource schedule model and avoids pretending the request's preferred time is a reservation.

Confirmed arrangements cannot currently be cancelled or reassigned through a dedicated manager review flow. The database rejects cancellation of the linked enquiry while a confirmed arrangement exists. Hotel policy must define who may cancel or reassign and whether exceptions require manager approval; until that workflow is implemented, staff must escalate through the hotel's approved process and leave the booking unchanged.

### Changed screens and source IDs

The 260 visual design frames remain unchanged. The screen-route CSV now maps two code routes that have no supplied design asset:

- `W3-OPS-CALENDAR`: manager event/facility resource and slot management at `manage.html#enquiriesTab`.
- `W3-OPS-EVENT-QUEUE`: assigned event staff workspace at `manage.html#staffWorkspace`.

Existing `GS-EVT-*`, `GS-FAC-*` and `GE-08-*` route rows were updated for the new event role, explicit slot confirmation and guest-visible appointment details. The referenced 260-screen ZIP was not attached or opened; no staff-specific Brilliant board was present in the shared links.

### Verification and remaining acceptance

- GitHub Actions run [47560264887](https://github.com/NIDHOGGR-shadow/hotel-os/actions/runs/47560264887) passed on feature code commit `ec2af6bd65650595c4f65fd5fcb0ae3eeaf1b108`: 646/646 regression tests, backend TypeScript typecheck, the complete migration chain on disposable PostgreSQL, and 47/47 PostgreSQL integration/concurrency tests.
- Supabase verification used only the restored, empty disposable project `hotel-os-current5-disposable-20261205` (`uxjpfcgllbsgnrzxiowb`). The department resource calendar migration applied successfully. A synthetic transaction verified event assignment visibility, front-desk and wrong-property denial, stale-version rejection, explicit confirmation and retry idempotency, exception/resume/completion, and capacity rejection. The transaction rolled back; follow-up counts showed zero fixture properties/users and zero service resources, slots or bookings. The active Hotel project was not touched. No local database tests were run.
- Supabase Advisor returned a critical `rls_disabled` finding for `hotel_private.owner_invites`, `hotel_private.staff_invites` and `hotel_private.reservation_policy_snapshots`. Its generic enable-RLS SQL was not applied; review the private schema exposure and intended function access before choosing a policy-safe remediation.
- Responsive/accessibility checks cover labeled controls and live status regions in source. Full browser checks at 390/834/1440 px, keyboard/screen-reader review, visual parity and authenticated hotel acceptance remain open.
- No real guest records, live payment, production resource, production database or production deployment was used. The PR's Vercel preview build failed with `exceeded_serverless_functions_per_deployment` (Hobby limit: 12 functions). No notification was sent.

## Design inventory and route mapping

The canonical CSV is [DESIGN_SCREEN_ROUTE_MAP.csv](DESIGN_SCREEN_ROUTE_MAP.csv): every row maps a screen ID to board/module, exported asset, variant, related current route/source files, actor, current coverage classification, and remaining verification/gap. Its 260 entries are grouped:

| Board | Screens | Design source |
| --- | ---: | --- |
| Guest Billing and Checkout | 33 | https://brilliant.design/playground?seed=cg-knwbij7unjoyhdocrozl |
| Guest Experience | 126 | https://brilliant.design/playground?seed=cg-ns4gcbqnmkd6p0f2fnap |
| Guest Services, Billing and Recovery | 60 | https://brilliant.design/playground?seed=cg-321p65cs1jhx8zfjwwe1 |
| Reservation Approvals and Payment Control | 41 | https://brilliant.design/playground?seed=cg-k3jl0n1l26qaa7reylr2 |

Total: **260** design frames. This does not mean 260 implemented routes: many are responsive/theme variants or states mapped to shared pages; the CSV lists the appropriate related source files per screen. The Brilliant board URLs above and this CSV are the online design references. Staff and departmental operations designs had no verified separate source board in the design handoff.

## Feature state and remaining acceptance

Use the coverage CSV for each screen's finer status; do not mark design presence as implementation completion.

### Guest identity, account, privacy, recovery and folio

Implemented locally in the current tree, with unit/API/SQL coverage varying by flow: guest enquiry and service intake, reference/token-gated status tracking, feedback/follow-up intake, verified My Stay lookup and 15-minute read-only cross-device access, guest cancellation/rescheduling requests that wait for hotel approval, scoped folio reads, receipts/payment status, and selected error/retry/recovery behavior. Workstream 1 retains an accountless guest model: a verified same-tab checkout may view the reservation guest's limited profile, save explicit optional-marketing consent, request a reviewed contact change, and submit data-access or deletion requests. Contact changes and deletion never apply automatically. The front desk can triage request metadata; only owners/managers see requested contact values and record decisions. Private request/preference tables deny direct anon/authenticated/service-role reads, and all decisions are audited. Personal profile and privacy mutations remain forbidden to the 15-minute transferred code. Same-tab browser access now expires after 30 minutes without activity and has an explicit local end-access control; this does not revoke the underlying verified checkout reference server-side. The My Stay request flow was checked in a synthetic browser fixture; the visible pending status retains the original booking dates. Reservation approval and replacement availability have isolated PostgreSQL concurrency tests. Still needed: authenticated hotel-user acceptance, hosted disposable-PostgreSQL CI for the new migration, hotel-approved retention/export/deletion operating policy, server-side same-tab credential rotation/revocation, notification delivery, and complete visual/accessibility review across mapped screens. The 15-minute access code remains read-only, property-scoped, revocable, and is not an authenticated guest account or permission to mutate a stay.

Still open: hotel policy approval and operator acceptance for retention/export/deletion handling; server-revocable same-tab access and stronger recovery/notifications; integrated folio with all room/dining/service charges and payments; folio checkout, tax/adjustment rules, statements and correction workflows. Guest reschedule price quotes and exact-amount consent are implemented and covered by hosted regression, backend typecheck, and complete migration/PostgreSQL CI run 47554174518 on commit 650a66e6596b53ee41f6cc66d87d8e31d7421718. Broader authenticated hotel acceptance and visual/theme/accessibility review remain open. In commit 06e63d397cb0a1f53e9d437120b21f15e4c331f2, declined or expired requests now explain that the original stay remains active and offer a new request when booking terms allow or hotel contact for help; hosted regression run 47554804547 passed. Do not let guests bypass staff approval. The route map distinguishes these gaps from the already implemented, staff-approved request flow. The guest reschedule quote and price-consent implementation was not edited by Workstream 1.

### Hotel departments and handoffs

Staff operations are not a completed hotel-wide operational system. Existing workflows cover selected reservation approvals, front-desk requests, event enquiry assignment, restaurant paid orders/preparation and delivery exceptions, receipt verification, manager assignment, housekeeping inspection/maintenance turnover, arrival/departure handoffs, and inventory count review. This increment separates event enquiries from front desk, adds an invitation-only events role, and adds manager-managed resource calendars with assigned events/facilities confirmation, exception, resume and completion transitions. SQL locks confirmed slots and checks capacity, membership, property, expected versions and idempotency; assignment still does not reserve capacity or confirm service. Guest status reveals only confirmed resource/date/time. Staff notifications are not sent by this increment.

Remaining partial areas include concierge dispatch without booking availability, front-desk exception handling, independent handoff/notification delivery, inventory team hotel acceptance, finance posting and daily close, owner reports/exports, and system-wide auth session revocation. Housekeeping, restaurant and inventory review remain existing workflows; this increment does not replace them. A separate staff or department design source was not verified.
### Payment, refund and reconciliation

Local tests cover synthetic Paystack behavior and Stripe Checkout: server-priced NGN sessions, stable reference/idempotency, raw-body signature validation, server-side session retrieval, payment mode/amount/currency checks, service-only settlement, event deduplication and receipt status. Hosted CI run `47542651240` included all 39 PostgreSQL tests. This does not equal provider acceptance. Outstanding acceptance: provider account/currency eligibility, callback/signing configuration, ambiguous initialization recovery, merchant identity, authenticated guest receipt access, room/food fulfillment, reconciliation across charges/reservations/folios/refunds/payouts, refund authorization/limits/partial and duplicate requests, disputes/reversals/manual review, operator audit and alerting. No provider sandbox or real transaction has been run; the user declined payment-sandbox work. Refund execution and live checkout remain off pending the hotel's activation decision. Never issue a second refund on an uncertain result.

### Responsive, accessibility, theme and permissions

The source design set includes 390 px mobile, 834 px tablet and 1440 px desktop variants, with light/dark themes where represented. Current automated checks do not verify visual parity or every state. Remaining: browser/device matrix for all major routes and responsive widths; light/dark theme checks; keyboard-only and focus order; screen reader names/status/error announcements; contrast/reduced motion/zoom; form errors/loading/empty/error/permission/recovery states; role/property negative access tests for every mutation and read; session expiry and concurrent tabs. Record actual browser, viewport, role, state, and evidence per acceptance scenario.

## Next safe engineering sequence

1. Inspect and preserve all uncommitted changes; review the full production diff and all new migration SQL. Run tests and typecheck through GitHub Actions; do not start a local Supabase or PostgreSQL test database.
2. Commit legitimate source, migrations, tests, README, handoff and 260-row mapping only; stage files explicitly. Verify staged diff and secret scan.
3. Push to `chatgpt/guest-experience-20261204` without force. Wait for and inspect isolated-regression CI, especially complete migration and PostgreSQL concurrency jobs; fix failures and push a new commit.
4. Continue the highest-risk gaps: guest account/privacy policy; integration of folio and departmental handoffs; provider configuration, refund/reconciliation and hotel acceptance without sandbox or live transactions; accessibility and responsive/theme/role acceptance.
5. Keep sales paused and stop before production changes, public release, merge, or live financial activity; those require separate approval.
