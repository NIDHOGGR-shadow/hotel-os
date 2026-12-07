# Hotel OS engineering handoff

## 2026-12-07 backend/infrastructure handoff

Branch `codex/backend-infrastructure` targets PR [#40](https://github.com/NIDHOGGR-shadow/hotel-os/pull/40), based on development commit `3ed16738c1242258f54a6744c92c7f203fa0176c`. The proposal branch remains draft and automatic Vercel deployment is disabled. The health route consolidation keeps the API entry count at the observed 12-function Hobby limit. No deployment has been attempted from this branch.

This branch adds paid online dining inventory settlement, a durable reservation email outbox, protected notification and hold-expiration worker routes, and restricted owner provisioning. Public self-service owner creation is removed; property creation is now a service-role operation that records a trusted invitation, and the HTTP route is disabled unless explicitly configured. The reviewed frontend visual gaps and backend dependency register remain below.

**Verification:** the source tree passed `npm test` with 671 total, 669 passed, 0 failed and 2 production-smoke skips; `npm run typecheck` and `git diff --check` passed. GitHub Actions run [47886471025](https://github.com/NIDHOGGR-shadow/hotel-os/actions/runs/47886471025) passed regression/typecheck and the complete repository migration chain plus PostgreSQL concurrency suite on disposable PostgreSQL. Run [47886471138](https://github.com/NIDHOGGR-shadow/hotel-os/actions/runs/47886471138) passed repository checks. These runs do not modify or verify the active Supabase database, external providers, production deployment or hotel acceptance.

**Still gated:** active Hotel migration history is behind the repository and the named disposable Supabase project contains out-of-repository migrations and data. Do not apply migrations until a clean isolated target is verified. Preview DB acceptance, email/worker scheduling, backup/restore, monitoring/alerting, live provider acceptance, hotel decisions on currency/timezone/privacy/refunds, and operator acceptance remain outstanding. Frontend visual/accessibility and management UI gaps are itemized below. Sales remain paused; payment flags remain off.

## 2026-12-07 online dining inventory settlement

The uploaded product review found that paid web dining orders reached a receipt queue, while recipe deductions were only posted by the separate staff-created restaurant order finalizer. Migration `20261207153000_online_food_inventory_settlement.sql` connects paid web orders to ingredient stock movements. At order creation, the database locks the menu item and snapshots active recipe quantities and units; tracked items without a valid recipe fail closed before payment initialization. At the authenticated restaurant/manager transition to `ready`, it rechecks the exact live verified charge and property/refund/redemption state, locks stock rows in stable order, rejects insufficient stock, and writes one idempotent `sale` movement per ingredient in the same transaction as the status change. A retry after a lost response returns the existing `ready` state without a second deduction.

Existing paid orders already marked ready are classified from their current menu item: untracked items become `not_tracked`; tracked items become `legacy_review` because historical ingredient consumption cannot be inferred safely. A manager-only, version-checked `hotel_review_food_inventory` RPC lets an owner or manager confirm the current recipe snapshot for a paid, not-ready legacy order. That action is audited and requires explicit confirmation. No automatic historical stock adjustment is made. The frontend follow-up on `codex/online-food-inventory-ui` displays separate payment, kitchen, handoff, receipt and ingredient states and provides an owner/manager-only confirmation action for eligible legacy orders. The five focused UI tests passed locally; browser/visual/accessibility acceptance and confirmation in an isolated preview remain open. The backend migration has passed disposable PostgreSQL CI.

**Verification:** Local `npm test` passed with 655 total, 653 passed, 0 failed and 2 production-smoke skips; `npm run typecheck` and `git diff --check` passed. GitHub Actions run [47877639143](https://github.com/NIDHOGGR-shadow/hotel-os/actions/runs/47877639143) passed both regression/typecheck and disposable PostgreSQL jobs on PR #40: the complete repository migration chain applied to PostgreSQL 16, and all 50 database integration/concurrency tests passed, including concurrent exactly-once deductions, role denial, insufficient-stock rollback, and manager review/version safeguards. This migration has not been applied to Supabase. Apply it only after the exact isolated target and its existing migration head are verified; the active Hotel project has known migration-history drift.

**Status:** active development; not a production release. Sales remain paused.
**Repository:** https://github.com/NIDHOGGR-shadow/hotel-os
**Branch:** `codex/backend-infrastructure`
**Design archive:** the 260-screen ZIP remains a separate upload and is not hosted in this repository. The CSV route map and Brilliant board URLs below are online; the archive was not duplicated into source.

## 2026-12-07 reservation email outbox

The prior booking email path was synchronous and reported provider acceptance to the webhook, but failed sends had no durable retry. Migration `20261207180000_reservation_email_outbox.sql` adds one notification job when a verified checkout transitions to a confirmed reservation. It stores the reservation and checkout reference, not a copied email address or rendered message. Duplicate settlement events converge on one job. Staff JWTs may read only the existing safe status columns; lease tokens and internal retry state are limited to service-side functions.

The worker claims due jobs with a two-minute lease and `SKIP LOCKED`, sends the existing escaped/idempotent Resend receipt, and records acceptance or schedules bounded retries (one minute, five minutes, 30 minutes, then two hours; five attempts maximum). `POST /api/notification-worker` requires a server-only `HOTEL_NOTIFICATION_WORKER_SECRET` of at least 32 characters, `RESEND_API_KEY`, `HOTEL_BOOKING_EMAIL_FROM`, and Supabase service credentials. Successful Paystack sends acknowledge the durable row; Stripe webhooks also attempt delivery after settlement. Provider acceptance remains distinct from inbox delivery.

**Verification:** local `npm test` passed with 662 total, 660 passed, 0 failed and 2 production-smoke skips; typecheck and diff checks passed. GitHub Actions run [47880218754](https://github.com/NIDHOGGR-shadow/hotel-os/actions/runs/47880218754) passed regression/typecheck and the full migration chain on disposable PostgreSQL 16; all 51 database integration/concurrency tests passed, including one enqueue under concurrent settlement, private claim-token privileges, exclusive claims, retry scheduling and successful completion. No actual email was sent for this implementation.

**Remaining operations gate:** no external scheduler is configured to call this route. Connect an approved scheduler with the secret header at an interval that honors the retry delays before describing email retries as operational. No backfill is attempted because older confirmed sessions do not establish whether a provider accepted the email. The sandbox purchase demo remains a direct test-only email path. No Supabase project or deployment has been changed.

## 2026-12-07 checkout hold expiration worker

The existing `hotel_expire_checkout_holds` database RPC safely expires only unpaid pending/initialized holds, uses `FOR UPDATE SKIP LOCKED`, and is granted only to `service_role`; availability and new checkout traffic also invoke it lazily. Added `POST /api/hold-expiration-worker` as a bounded, property-scoped invocation path through the existing Vercel dispatcher. It requires a 32-character `HOTEL_HOLD_EXPIRY_WORKER_SECRET`, `HOTEL_HOLD_EXPIRY_ENABLED=true`, a valid `HOTEL_PROPERTY_ID`, and server-side Supabase admin credentials. Each request processes at most 100 holds and returns only a count. The flag is off by default. This makes a future authorized scheduler possible without exposing service credentials or adding a Vercel function entry.

**Remaining operations gate:** no scheduler was configured and the worker was not called against either Supabase project. Before enabling it, provision the secret and flag only in the intended isolated environment, verify the configured property ID, then use an approved scheduler with a cadence suited to the hold TTL. The route is implementation only; no held bookings were expired by this change.

**Verification:** local `npm test` passed with 665 total, 663 passed, 0 failed and 2 production-smoke skips; `npm run typecheck` and `git diff --check` passed. Current-head GitHub Actions runs [47882071860](https://github.com/NIDHOGGR-shadow/hotel-os/actions/runs/47882071860) and [47882071896](https://github.com/NIDHOGGR-shadow/hotel-os/actions/runs/47882071896) passed regression/typecheck and the complete migration chain plus all 51 PostgreSQL integration/concurrency tests. These tests do not call the worker against Supabase.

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

### Frontend handoff gaps (documented, not implemented here)

The companion [frontend and visual assignment](HOTEL_OS_FRONTEND_VISUAL_ASSIGNMENT.md) remains a separate workstream. The Dec 3 PDF review and current route map leave these frontend acceptance items unverified or incomplete:

- Capture actual rendered screens and interaction states against the 260-frame route map at phone, tablet and desktop sizes; verify text fit, touch targets, keyboard/focus behavior, screen-reader status announcements, contrast, zoom and reduced motion. Existing source-level UI assertions are not visual acceptance.
- The PDF review found no dedicated staff/management design frames in its reviewed batch. Reception, housekeeping, maintenance, kitchen/stockroom, concierge/events, finance and owner workflows need operator-reviewed screen designs and role-specific browser acceptance.
- Show the server-authoritative selected room rate and complete stay total before payment. The current booking contract covers one room type per request; the interface must not imply multi-room support until that contract changes.
- Visually review payment-received/room-confirmation-pending, changed-price consent, declined/expired request recovery, status refresh and no-duplicate-payment states. Several request/recovery behaviors have source tests, but those tests do not prove the rendered hierarchy or comprehension.
- The inventory queue UI is implemented on `codex/online-food-inventory-ui`: it surfaces `inventory_status`, distinguishes payment, kitchen preparation, handoff and receipt redemption, and offers an explicit owner/manager-only review action for eligible `legacy_review` orders. Remaining acceptance is rendered browser review at phone/tablet/desktop widths, keyboard/screen-reader checks, and confirmation against a safe preview environment.
- Review property currency, dates and local times in guest and staff summaries, including a property outside Africa/Lagos. The backend currently has only partial property-local date/time support and does not yet provide end-to-end configurable currency acceptance.

### Backend and infrastructure dependency register

- **PARTIAL — migrations:** online-food settlement and the reservation email outbox pass the complete repository migration chain and concurrency suites in disposable GitHub Actions PostgreSQL 16 runs [47880218754](https://github.com/NIDHOGGR-shadow/hotel-os/actions/runs/47880218754) and [47880574271](https://github.com/NIDHOGGR-shadow/hotel-os/actions/runs/47880574271). This does not reconcile either Supabase project's migration history.
- **READ-ONLY Supabase recheck (2026-12-07):** the active `Hotel` project's migration history ends at `food_purchases_receipt_redemptions` (`20261125154722`), before the later repository migrations. The named `hotel-os-current5-disposable-20261205` target is not a clean empty target now: its history contains out-of-repository migration names, including a disposable guard, QA settlement guards and an older receipt outbox, and metadata reports 3 properties and 29 staff memberships. No records were inspected and no migration was applied to either project. Use disposable GitHub Actions PostgreSQL for clean-chain evidence until a verified clean isolated Supabase target is available.
- **READ-ONLY security lint (active Hotel project):** Supabase reports leaked-password protection disabled, 28 authenticated-callable `SECURITY DEFINER` functions and `btree_gist` in `public`. A catalog review found all 28 pin an empty `search_path`; 24 contain staff role or equivalent scope checks, while the owner/staff invitation claims are restricted to confirmed matching email invitations. `has_staff_role` checks only the caller's own membership. `create_hotel_property` was the exception: any signed-in user could create a property and grant themselves `owner`, contrary to the backend assignment. The branch removes that API action and adds `hotel_provision_property`, callable only by `service_role`, plus a separately secret-protected and disabled-by-default HTTP route. Provisioning writes the property, features, audit row and one-time owner invitation atomically; the owner must claim it through the existing confirmed-email flow. Isolated PostgreSQL coverage checks privileges, idempotency and the claim gate. The endpoint and migration are documented in `docs/SERVER_SETUP.md`. No advisor SQL or migration was applied to the active project; the live grant remains until migration history is reconciled and the change is separately authorized. Repository CI runs [47886471025](https://github.com/NIDHOGGR-shadow/hotel-os/actions/runs/47886471025) and [47886471138](https://github.com/NIDHOGGR-shadow/hotel-os/actions/runs/47886471138) passed on the backend branch. These disposable CI runs do not inspect or patch the active project's grants.
- **BLOCKED — safe preview integration:** the connected Vercel preview was found to inherit production Supabase configuration. This proposal branch is deployment-disabled. A separately isolated preview configuration and verified database identity are needed before DB-backed HTTP acceptance.
- **NOT RUN — service acceptance:** genuine Supabase Auth/Storage, approved email/SMS delivery, Turnstile and external identity were not verified. No provider credentials or verified sender configuration are available in source. Do not claim delivery from stored jobs or a payment provider from mocks.
- **PARTIAL — operations:** the reservation email outbox and protected notification worker are implemented; a protected, disabled-by-default property-scoped hold-expiration invocation path now wraps the existing service-only RPC. No scheduler is configured, and neither worker was called against Supabase. Backups/restore, migration forward-recovery rehearsal, scheduled hold/retry jobs, production monitoring/alerting, complete reconciliation/refund controls, and hotel owner/operator acceptance remain unverified or incomplete.
- **BLOCKED — commercial and policy decisions:** live payment acceptance belongs to the owner; supported property currencies, time-zone/business-date rules, privacy retention/deletion policy, refunds and notification recipients need hotel approval. Payment flags remain off.

## Next safe engineering sequence

1. Draft PR [#40](https://github.com/NIDHOGGR-shadow/hotel-os/pull/40) is open from `codex/backend-infrastructure` to `chatgpt/guest-experience-20261204`. GitHub Actions runs [47886471025](https://github.com/NIDHOGGR-shadow/hotel-os/actions/runs/47886471025) and [47886471138](https://github.com/NIDHOGGR-shadow/hotel-os/actions/runs/47886471138) passed regression/typecheck and disposable PostgreSQL checks on the newer backend head. The frontend follow-up is on `codex/online-food-inventory-ui`; Vercel deployments are disabled for both branches.
2. Reconcile the migration history against a verified disposable Supabase target before requesting any hosted database write. Do not apply the source branch's migration chain to the active Hotel project.
3. Continue the next backend slices: configurable property currency/business timezone, reliable notification worker/scheduling, kitchen inventory review visibility, and authorized backup/restore and monitoring acceptance.
4. Keep the frontend gap list above with the visual workstream. Preserve the 260-row screen map and do not mark unverified browser/assistive-technology results as passed.
5. Keep sales paused and stop before production changes, merge, public release, live financial activity, or paid resource changes; those require separate, target-specific authorization.
