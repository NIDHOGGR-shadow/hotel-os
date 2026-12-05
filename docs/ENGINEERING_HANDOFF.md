# Hotel OS engineering handoff

**Status:** active development; not a production release. Sales remain paused.
**Repository:** https://github.com/NIDHOGGR-shadow/hotel-os
**Branch:** `chatgpt/guest-experience-20261204`
**Handoff base inspected:** `e17afd0b126ff1d673cce673b9dfc329d1d029b4` (earlier audit snapshot; see latest verified increment below)
**Design archive:** separate local `Hotel-OS-Design-Handoff-260-Screens.zip`; see its manifest for checksums, screen IDs and source links. No design art is duplicated into this code repository.

## Verification evidence at this handoff

A full local run from Node 22.23.1 in the feature checkout completed:

- `npm test`: **589 total; 587 passed, 0 failed, 2 skipped**. The skipped tests are production HTTP smoke checks; they were not enabled.
- `npm run typecheck`: **passed** (`tsc --noEmit`).
- `node --check` across JavaScript under `api/` and `server/`: **passed**.
- `git diff --check`: **passed**.
- Disposable PostgreSQL 16 integration/concurrency tests: **28 passed, 0 failed** across payment/checkout concurrency and reservation approval suites. The complete migration chain was applied to a fresh temporary container; tests included stock movement and purchase receipt idempotency, authorization, approval gating, payload binding and concurrency. The branch workflow `.github/workflows/isolated-regression.yml` provides hosted evidence for the latest published increment.
- Lint: **not configured** (`package.json` has no lint script or ESLint dependency).
- Production build: **not configured** (`package.json` has no build script/bundler). Vercel serves static files and serverless functions directly. Syntax/type checks are not a production build.
- No live payment, production database, deployment, production smoke, real guest data, or authenticated hotel-user acceptance was used. Local browser checks used synthetic fixtures only.

Earlier reported test counts were stale; use the evidence above for the current checkout. The test suite's two skips remain excluded from the pass total.

The prior published increment adds inventory balances and retry-safe stock movements. The latest increment adds internal suppliers, purchase orders, a manager approval gate, draft cancellation, partial/final receiving and atomic stock movements. Inventory staff can create a draft and request approval; owner/manager approval is required before an order becomes submitted or can be received. Receipt retries bind the same actor and payload and update order lines, balances, movements and audit in one transaction. No supplier message or payment is sent. It passed the full test suite (589 total, 587 passed, 0 failed, 2 skipped), type checking, syntax checks, a fresh PostgreSQL 16 migration plus 28 database tests, and a synthetic owner-browser fixture at 390/834/1440 px. Hosted GitHub Actions run 47525040607 passed both regression and PostgreSQL jobs. It has not received authenticated hotel-user acceptance.

Guest dining progress is also implemented: the paid-order receipt page requests only the property-scoped progress stage and displays received, preparing, ready, delivered or staff-review status. Restaurant staff can update preparation; a verified receipt redemption records service. Existing unit tests cover scope and data minimization, and a synthetic browser fixture rendered the preparing state without horizontal overflow at 390/834/1440 px. Design-specific visual/accessibility and authenticated acceptance remain open.

## Preserve and publish safely

The checkout inspected for this handoff had `HEAD` at the base SHA above and the branch tracking `origin/chatgpt/guest-experience-20261204` with zero ahead/behind commits. It contained **35 modified tracked files plus 10 new source/migration/test files** before adding this documentation/map. Do not reset, clean, stash, or overwrite this work. Review the complete diff and migration order, run the checks, then commit intended files and push only to the feature branch. Never force push. This documentation/map update is an additional change and must be included with the intended implementation when committing.

Exclude `.env*`, credentials, guest/payment data, `node_modules`, local logs, and the design archive. `node_modules/` is ignored. No repository-local `.env` or other obvious credential file was present at inspection. Secret scanning is a review aid, not proof that every secret is absent; inspect all staged files before commit. Fake keys and identities inside tests are fixtures, not credentials.

## System outline and decisions

- Browser experience: static multi-page HTML/CSS/JavaScript; guest flows include public discovery, booking/checkout, contact/services, dining, receipts and the newer stay experience.
- Staff: role/property-scoped operations API and management pages; staff approval controls reservation changes; owners/managers, front desk, restaurant and finance roles have different capabilities.
- Server: Vercel serverless route adapters in `api/` dispatch to domain handlers in `server/`; `server/api-core.ts` centralizes validation and property-scoped operations.
- Persistence: Supabase PostgreSQL; migrations define RPCs, row-level permissions, audit/state transitions, locks and constraints. The application must not be represented as integrated with a live tenant until isolated environment configuration and acceptance are verified.
- Payments: Paystack adapters/webhook and reconciliation code; only sandbox acceptance can establish payment integration. No live keys or live transactions during development.
- Decision: retain existing HTML/JS + TypeScript API + Vercel + Supabase architecture. Do not rewrite to a new framework merely to match older architecture notes. `docs/ARCHITECTURE.md` and `docs/ROADMAP.md` describe earlier recommendations and are not a description of the active implementation.
- Reservation decision: hotel approval precedes cancellation/reschedule/refund. Preserve the original booking until replacement confirmation. A refund is a separate authorized financial action tied to verified capture, not an automatic consequence of cancellation.

## Environment setup

1. Use Node 22+ and npm; install from `package.json` (`npm install`). No lockfile is tracked.
2. Copy `.env.example` only into a local ignored `.env` when needed. Inspect variable names and destination, never print secret values. The sample defaults are not usable credentials.
3. Use a dedicated disposable PostgreSQL/Supabase project for database migration and integration tests. The existing `Hotel` Supabase reference `ziknstqipzirkkwblwgg` was not proven isolated from production at this handoff; do not write to it.
4. Use Paystack sandbox keys and an explicitly isolated callback/webhook only. `PAYSTACK_SECRET_KEY`, `PAYSTACK_WEBHOOK_SECRET` and `SUPABASE_SERVICE_ROLE_KEY` are server-only. Keep live mode off.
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

Staff operations are not a completed hotel-wide operational system. Existing workflows cover selected reservation approvals, front-desk requests, restaurant paid orders/preparation and guest progress, receipt verification, housekeeping turnover and arrival/departure handoffs. Verify role matrix and tenant scoping per department using real authenticated isolated accounts. Outstanding or partial areas include concierge dispatch, facilities appointment availability/fulfillment, event enquiry assignment, front-desk exception handling, housekeeping assignment/inspection/maintenance escalation, physical dining order delivery exceptions, inventory stock counts and variance approval, finance posting and daily close, owner reporting/exports, staff administration, audit review and notification/shift handoffs. Supplier/order tracking exists but has no external supplier integration and has not had hotel-user acceptance. A separate staff/department design source was not verified; do not invent a screen inventory for it.

### Payment sandbox, refund and reconciliation

Local tests cover synthetic checkout validation, stable references, webhook evidence, guarded settlement, receipt/fulfillment constraints, selected retries/concurrency logic and read-only reconciliation logic. These do not equal Paystack sandbox acceptance. Outstanding acceptance: isolated provider test keys and callback; success/decline/timeout/duplicate/out-of-order webhook lifecycle; ambiguous initialization recovery; provider amount/currency/reference/merchant verification; settlement rollback/replay; guest receipt access; room/food fulfillment; reconciliation across charge, order/reservation, folio, refund and payout; refund policy authorization/limits/partial and duplicate requests; chargeback/reversal/manual review; operator audit and alerting. Refund execution remains off until isolated end-to-end acceptance. Never issue a second refund on an uncertain result.

### Responsive, accessibility, theme and permissions

The source design set includes 390 px mobile, 834 px tablet and 1440 px desktop variants, with light/dark themes where represented. Current automated checks do not verify visual parity or every state. Remaining: browser/device matrix for all major routes and responsive widths; light/dark theme checks; keyboard-only and focus order; screen reader names/status/error announcements; contrast/reduced motion/zoom; form errors/loading/empty/error/permission/recovery states; role/property negative access tests for every mutation and read; session expiry and concurrent tabs. Record actual browser, viewport, role, state, and evidence per acceptance scenario.

## Next safe engineering sequence

1. Inspect and preserve all uncommitted changes; review the full production diff and all new migration SQL. Run tests and typecheck on the final intended tree.
2. Commit legitimate source, migrations, tests, README, handoff and 260-row mapping only; stage files explicitly. Verify staged diff and secret scan.
3. Push to `chatgpt/guest-experience-20261204` without force. Wait for and inspect isolated-regression CI, especially complete migration and PostgreSQL concurrency jobs; fix failures and push a new commit.
4. Continue the highest-risk gaps: guest-initiated approval UX and account/privacy policy; integration of folio and departmental handoffs; sandbox payment/refund/reconciliation acceptance; accessibility and responsive/theme/role acceptance.
5. Keep sales paused and stop before production changes, public release, merge, or live financial activity; those require separate approval.
