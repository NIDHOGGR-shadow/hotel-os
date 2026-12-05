# Hotel OS engineering handoff

**Status:** active development; not a production release. Sales remain paused.
**Repository:** https://github.com/NIDHOGGR-shadow/hotel-os
**Branch:** `chatgpt/guest-experience-20261204`
**Published branch state inspected:** `d98743b83c7a373a66aed2f3cff98b7696465406` (includes Stripe international card checkout and its verified handoff)
**Current local increment:** `c9b48028bedd8e9ef9c499eb5b9db4febd9cb20f` (owner staff access management; local checks pass, hosted CI pending)
**Design archive:** separate local `Hotel-OS-Design-Handoff-260-Screens.zip`; see its manifest for checksums, screen IDs and source links. No design art is duplicated into this code repository.

## Verification evidence at this handoff

A full local run from Node 22.23.1 in the feature checkout completed:

- `npm test`: **632 total; 630 passed, 0 failed, 2 skipped**. The skipped tests are production HTTP smoke checks; they were not enabled. Includes Stripe checkout, signature, webhook, status, booking-page provider-choice, owner staff-access action and interface tests.
- `npm run typecheck`: **passed** (`tsc --noEmit`).
- Hosted GitHub Actions run [`47542651240`](https://github.com/NIDHOGGR-shadow/hotel-os/actions/runs/47542651240) passed both jobs: isolated regression plus TypeScript typecheck, and the full migration chain with **39 PostgreSQL tests passed, 0 failed**. The Stripe settlement, webhook deduplication/concurrency, service-only RPC and mismatch-rejection tests all passed.
- The local staff-access increment adds an owner-only email directory and role/active-status changes, compare-and-set protection, audit records, and PostgreSQL role/property/owner tests. Local tests and typechecking pass; hosted CI still needs to apply and exercise this newest migration.
- `node --check` across JavaScript under `api/` and `server/`: **passed**.
- `git diff --check`: **passed**.
- Disposable PostgreSQL 16 integration/concurrency tests: **35 passed, 0 failed** in a newly created temporary container. The complete migration chain was applied to the fresh temporary container. Coverage includes inventory count approval, role/property boundaries, stale ledger rejection, movement and purchase-receipt idempotency, reservation approval, housekeeping inspection/maintenance, restaurant handoff exceptions, event assignment, concierge and facilities authorization, current-version checks, no booking side effects and audit records. Hosted workflow run `47537579269` passed both regression/typecheck and PostgreSQL jobs for commit `ef45b1b088cf3cf3c88b83bdcea8fc7dadd0f5ce`.
- Lint: **not configured** (`package.json` has no lint script or ESLint dependency).
- Production build: **not configured** (`package.json` has no build script/bundler). Vercel serves static files and serverless functions directly. Syntax/type checks are not a production build.
- No live payment, production database, deployment, production smoke, real guest data, or authenticated hotel-user acceptance was used. Local browser checks used synthetic fixtures only.

The test suite's two production smoke skips remain excluded from the pass total. Hosted CI verifies the pushed source tree and disposable PostgreSQL migration/test chain; it does not verify Stripe account eligibility, live provider configuration, deployment, production behavior or hotel-user acceptance.

The prior published increment adds inventory balances and retry-safe stock movements. The latest published increment adds internal suppliers, purchase orders, a manager approval gate, draft cancellation, partial/final receiving and atomic stock movements. Inventory staff can create a draft and request approval; owner/manager approval is required before an order becomes submitted or can be received. Receipt retries bind the same actor and payload and update order lines, balances, movements and audit in one transaction. No supplier message or payment is sent. It passed the full test suite (589 total, 587 passed, 0 failed, 2 skipped), type checking, syntax checks, a fresh PostgreSQL 16 migration plus 28 database tests, and a synthetic owner-browser fixture at 390/834/1440 px. The latest published checkpoint's GitHub Actions run `47526265476` passed both regression and PostgreSQL jobs. It has not received authenticated hotel-user acceptance.

Guest dining progress is also implemented: the paid-order receipt page requests only the property-scoped progress stage and displays received, preparing, ready, delivered or staff-review status. Restaurant staff can update preparation; a verified receipt redemption records service. Existing unit tests cover scope and data minimization, and a synthetic browser fixture rendered the preparing state without horizontal overflow at 390/834/1440 px. Design-specific visual/accessibility and authenticated acceptance remain open.

Housekeeping dispatch now has a manager/owner assignment queue for pending checkout turnover. The database checks active housekeeping membership within the same property, locks the task, only permits assignment while pending, and records an audit event; assigning does not change the room condition. The local UI exposes only housekeeping staff identifiers to authorized dispatchers and retains the existing staff claim/start/complete transitions. A synthetic manager browser fixture displayed and assigned a pending room at 390, 834 and 1440 px without horizontal overflow. Isolated PostgreSQL role, property, inactive-member, status and audit tests passed locally and in hosted CI run `47527600211`; design parity, accessibility and authenticated hotel acceptance remain open.

Event enquiries can now be assigned by owners/managers to active front-desk staff in the same property. The version-checked RPC locks the event enquiry, rejects closed or non-event enquiries and records an audit event. The guest and staff UI both state that this is an enquiry, not a confirmed venue or capacity promise. A synthetic manager browser fixture posted the assignment at 390/834/1440 px without horizontal overflow; the fresh PostgreSQL test asserts role/property boundaries, stale versions, no reservation side effect and one audit event. Event availability, capacity, guest confirmation and authenticated hotel acceptance remain open; hosted CI is pending for this increment.

Concierge and transport enquiry dispatch now has a dedicated invitation-only staff role. Owners/managers may assign active, non-closed concierge/transport service enquiries to active concierge members of the same property; database checks serialize the update, reject stale versions and closed items, and record assignment audits. Concierge staff can read and update only those two service topics in their own property; the role has no finance or booking controls. Assignment does not confirm transport, service availability or a guest arrangement. Focused and full SQL checks passed locally; role and workflow acceptance with an authenticated hotel user remains open.

Facility appointment requests can now be routed to a new invitation-only facilities role. Owners/managers assign only facility appointment enquiries to active facilities staff in the same property. Facilities staff can see and update only their assigned facility requests; the version-checked update is audited and does not reserve a schedule slot. The guest and staff screens distinguish a request from a confirmed appointment. The hotel still must check capacity and separately confirm the time; authenticated acceptance remains open.

Housekeeping turnover now has a separate manager/owner inspection gate after the assigned cleaner completes a checkout task. The manager checklist requires linen, bathroom, surfaces, amenities and safety checks; a failed inspection returns the room to cleaning. A maintenance finding creates a property-scoped issue assigned to facilities, blocks room readiness, and after repair returns the room to cleaning and a new inspection. Database policies restrict inspection to owner/manager, issue visibility to assigned facilities staff and dispatchers, and prevent a direct room-status update from bypassing an active turnover gate. The UI exposes inspection and maintenance queues. Verified locally: **599 automated tests (597 passed, 0 failed, 2 production smoke skips), TypeScript typecheck, JavaScript syntax and diff checks, and all 33 PostgreSQL tests on a fresh PostgreSQL 16 database**. Hosted GitHub Actions run `47532471475` passed both jobs for commit `84adee78a97ae6437046d01c4ca651a9e91754a8`; authenticated hotel acceptance and visual/accessibility review remain open.

Restaurant delivery handoff now has separate, audited `waiting`, `in_progress`, `exception` and `delivered` states. Restaurant/management staff can start a handoff, record a delivery issue with a required note, and resume after follow-up. The guest sees a property-scoped delivery stage without staff notes. Only a verified receipt redemption records `delivered`; it cannot be set by the handoff RPC. The database checks current property/role, version, verified live charge, ready-for-service preparation, refund state and redemption before updates. Verified locally: **603 automated tests (601 passed, 0 failed, 2 production smoke skips), TypeScript typecheck, JavaScript syntax and diff checks, and all 34 PostgreSQL tests on a fresh PostgreSQL 16 database**. Published as `61bd19bb4518ce6d1bfea5dae058be55f875f7d5`; both hosted regression and PostgreSQL jobs passed in run `47534795646`. Isolated payment-provider and authenticated hotel acceptance, visual/accessibility checks, and actual restaurant delivery procedures remain open.

Inventory staff can submit a physical count with a note; owner/manager review is required before a variance is posted. The database records the expected balance and variance, serializes stock movement writers on the item, checks that the ledger still matches the count snapshot, and records decisions in the audit log. A changed ledger makes the count stale and posts no adjustment. Direct adjustment is unavailable to inventory staff. Verified locally: **618 automated tests (616 passed, 0 failed, 2 production smoke skips), TypeScript typecheck, JavaScript syntax and diff checks, and all 35 PostgreSQL tests on a fresh PostgreSQL 16 database**. This increment is local and has not yet been published or hosted-CI verified; authenticated inventory-team acceptance remains open.

Owner and manager dashboards now show a property-scoped recent audit activity summary. The API projection intentionally excludes audit `details`, the browser renders only event metadata, and the underlying row policy remains owner/manager-only. Locally verified with API projection/order and UI role/privacy tests; hosted CI is pending.

## Preserve and publish safely

The restaurant handoff is published as `61bd19bb4518ce6d1bfea5dae058be55f875f7d5`; the folio/reconciliation display accuracy update is published as `967cd96b4b55789bfe88f2b95d3e7e4a9483a070`; inventory cycle-count review is published as `ef45b1b088cf3cf3c88b83bdcea8fc7dadd0f5ce`, with hosted CI run `47537579269` passing both jobs. Manager audit review is the current local increment. Preserve the existing branch work. Never reset, clean, stash, overwrite or force push. Review and stage intended files explicitly, retest, compare the remote tree with the tested commit and inspect CI before claiming verification.

Exclude `.env*`, credentials, guest/payment data, `node_modules`, local logs, and the design archive. `node_modules/` is ignored. No repository-local `.env` or other obvious credential file was present at inspection. Secret scanning is a review aid, not proof that every secret is absent; inspect all staged files before commit. Fake keys and identities inside tests are fixtures, not credentials.

## System outline and decisions

- Browser experience: static multi-page HTML/CSS/JavaScript; guest flows include public discovery, booking/checkout, contact/services, dining, receipts and the newer stay experience.
- Staff: role/property-scoped operations API and management pages; staff approval controls reservation changes; owners/managers, front desk, restaurant and finance roles have different capabilities.
- Staff access: owners can invite staff, view an owner-only team directory, change non-owner roles and deactivate/reactivate access. Each real access change is recorded in the property audit trail; owner identity is protected from this workflow. The latest SQL-backed change remains local until hosted CI passes.
- Audit: owners and managers can review a property-scoped recent activity summary; details that may contain private content are omitted from the read projection and UI.
- Server: Vercel serverless route adapters in `api/` dispatch to domain handlers in `server/`; `server/api-core.ts` centralizes validation and property-scoped operations.
- Persistence: Supabase PostgreSQL; migrations define RPCs, row-level permissions, audit/state transitions, locks and constraints. The application must not be represented as integrated with a live tenant until isolated environment configuration and acceptance are verified.
- Payments: Paystack remains the Nigerian NGN checkout; Stripe Checkout supports international card checkout through one `/api/stripe` action route for checkout, status and webhook processing. It stores provider/session identity, verifies signatures and server-retrieved amounts, and settles through a service-only database RPC. See [Stripe setup](STRIPE_SETUP.md). The UI offers an explicit provider choice; it does not infer guest nationality. Flags default off. Hosted CI passed, including the PostgreSQL settlement tests. Actual provider-account eligibility, provider configuration, fees/payouts and hotel-user acceptance remain unverified. Do not activate live checkout or issue real transactions during development.
- Decision: retain existing HTML/JS + TypeScript API + Vercel + Supabase architecture. Do not rewrite to a new framework merely to match older architecture notes. `docs/ARCHITECTURE.md` and `docs/ROADMAP.md` describe earlier recommendations and are not a description of the active implementation.
- Reservation decision: hotel approval precedes cancellation/reschedule/refund. Preserve the original booking until replacement confirmation. A refund is a separate authorized financial action tied to verified capture, not an automatic consequence of cancellation.

## Environment setup

1. Use Node 22+ and npm; install from `package.json` (`npm install`). No lockfile is tracked.
2. Copy `.env.example` only into a local ignored `.env` when needed. Inspect variable names and destination, never print secret values. The sample defaults are not usable credentials.
3. Use a dedicated disposable PostgreSQL/Supabase project for database migration and integration tests. The existing `Hotel` Supabase reference `ziknstqipzirkkwblwgg` was not proven isolated from production at this handoff; do not write to it.
4. Payment routing keeps Paystack as the Nigerian NGN route and Stripe for international card checkout. Provider credentials stay server-only. Feature flags remain off; do not activate live checkout or issue real transactions until separately authorized.
5. Vercel project settings and any preview database linkage require independent verification. Do not deploy or point previews at production for convenience.
6. Tests can be run with `npm test` and `npm run typecheck`. The isolated branch CI workflow starts a disposable PostgreSQL 16 container before applying every migration and running the database concurrency/approval suites. Do not run those guarded tests against an arbitrary existing database.

## Design inventory and route mapping

The canonical CSV is [DESIGN_SCREEN_ROUTE_MAP.csv](DESIGN_SCREEN_ROUTE_MAP.csv): every row maps a screen ID to board/module, exported asset, variant, related current route/source files, actor, current coverage classification, and remaining verification/gap. Its 260 entries are grouped:

| Board | Screens | Design source |
| --- | ---: | --- |
| Guest Billing and Checkout | 33 | https://brilliant.design/playground?seed=cg-knwbij7unjoyhdocrozl |
| Guest Experience | 126 | https://brilliant.design/playground?seed=cg-ns4gcbqnmkd6p0f2fnap |
| Guest Services, Billing and Recovery | 60 | https://brilliant.design/playground?seed=cg-321p65cs1jhx8zfjwwe1 |
| Reservation Approvals and Payment Control | 41 | https://brilliant.design/playground?seed=cg-k3jl0n1l26qaa7reylr2 |

Total: **260** design frames. This does not mean 260 implemented routes: many are responsive/theme variants or states mapped to shared pages; the CSV lists the appropriate related source files per screen. The separate archive has portable board previews and asset checksums. Staff and departmental operations designs had no verified separate source board in the design handoff.

## Feature state and remaining acceptance

Use the coverage CSV for each screen's finer status; do not mark design presence as implementation completion.

### Guest identity, account, privacy, recovery and folio

Implemented locally in the current tree, with unit/API/SQL coverage varying by flow: guest enquiry and service intake, reference/token-gated status tracking, feedback/follow-up intake, verified My Stay lookup and 15-minute read-only cross-device access, guest cancellation/rescheduling requests that wait for hotel approval, scoped folio reads, receipts/payment status, and selected error/retry/recovery behavior. The My Stay request flow was checked in a synthetic browser fixture; the visible pending status retains the original booking dates. Reservation approval and replacement availability have isolated PostgreSQL concurrency tests. Still needed: authenticated hotel-user acceptance, isolated payment-provider acceptance and visual/accessibility review across all mapped screens. Confirm identity proofing, code expiry/replay/rate limits, revocation, privacy/retention/deletion/export policy and account lifecycle against approved hotel policy. The 15-minute access code is read-only and is not an authenticated guest account or permission to mutate a stay.

Still open: a complete durable guest account/profile lifecycle; policy-approved consent and privacy controls; richer guest recovery and notifications; guest-visible pricing/consent handling for replacement stays whose price changes; integrated folio with all room/dining/service charges and payments; folio checkout, tax/adjustment rules, statements and correction workflows. Do not let guests bypass staff approval. The route map distinguishes these gaps from the already implemented, staff-approved request flow.

### Hotel departments and handoffs

Staff operations are not a completed hotel-wide operational system. Existing workflows cover selected reservation approvals, front-desk requests and event enquiry assignment, restaurant paid orders/preparation, delivery exceptions and guest progress, receipt verification, manager assignment and housekeeping inspection/maintenance turnover, arrival/departure handoffs, and locally tested inventory count review. Verify role matrix and tenant scoping per department using real authenticated isolated accounts. Owner staff invitations, directory, role changes and access deactivation are implemented in the current local increment; hosted PostgreSQL verification and owner acceptance remain open. Other outstanding or partial areas include concierge dispatch, facilities appointment availability/fulfillment, event space/date capacity checks and confirmed fulfillment, front-desk exception handling, inventory-team hotel acceptance, finance posting and daily close, owner reporting/exports, system-wide Auth session revocation, audit review and notification/shift handoffs. Supplier/order tracking exists but has no external supplier integration and has not had hotel-user acceptance. A separate staff/department design source was not verified; do not invent a screen inventory for it.

### Payment sandbox, refund and reconciliation

Local tests cover synthetic Paystack behavior and Stripe Checkout: server-priced NGN sessions, stable reference/idempotency, raw-body signature validation, server-side session retrieval, payment mode/amount/currency checks, service-only settlement, event deduplication and receipt status. The integration and migration passed hosted CI run `47542651240`, including all 39 PostgreSQL tests. This does not equal provider acceptance. Outstanding acceptance: provider account/currency eligibility, callback/signing configuration, ambiguous initialization recovery, merchant identity, authenticated guest receipt access, room/food fulfillment, reconciliation across charges/reservations/folios/refunds/payouts, refund authorization/limits/partial and duplicate requests, disputes/reversals/manual review, operator audit and alerting. Per instruction, no payment sandbox or real transaction has been run; the automated checks are synthetic. Refund execution and live checkout remain off pending the hotel's activation decision. Never issue a second refund on an uncertain result.

### Responsive, accessibility, theme and permissions

The source design set includes 390 px mobile, 834 px tablet and 1440 px desktop variants, with light/dark themes where represented. Current automated checks do not verify visual parity or every state. Remaining: browser/device matrix for all major routes and responsive widths; light/dark theme checks; keyboard-only and focus order; screen reader names/status/error announcements; contrast/reduced motion/zoom; form errors/loading/empty/error/permission/recovery states; role/property negative access tests for every mutation and read; session expiry and concurrent tabs. Record actual browser, viewport, role, state, and evidence per acceptance scenario.

## Next safe engineering sequence

1. Inspect and preserve all uncommitted changes; review the full production diff and all new migration SQL. Run tests and typecheck on the final intended tree.
2. Commit legitimate source, migrations, tests, README, handoff and 260-row mapping only; stage files explicitly. Verify staged diff and secret scan.
3. Push to `chatgpt/guest-experience-20261204` without force. Wait for and inspect isolated-regression CI, especially complete migration and PostgreSQL concurrency jobs; fix failures and push a new commit.
4. Continue the highest-risk gaps: guest-initiated approval UX and account/privacy policy; integration of folio and departmental handoffs; sandbox payment/refund/reconciliation acceptance; accessibility and responsive/theme/role acceptance.
5. Keep sales paused and stop before production changes, public release, merge, or live financial activity; those require separate approval.
