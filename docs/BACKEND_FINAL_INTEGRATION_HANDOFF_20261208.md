# Agent 02 final backend integration handoff — 8 December 2026

**Disposition: database upgrade simulation PASS; integrated application release NO GO.** This branch is a workstream, not the production release candidate. Agent 05 owns the integrated candidate; Agent 06 owns activation. No automatic Vercel deployment is enabled for this branch. No production writes, provider transactions, new paid resources or CI dispatch occurred.

## Exact source selection

- Backend source/evidence checkpoint before this handoff: 5c11304ff111a2b2102e91b42397baa9690dca1f; the updated operations regression is committed alongside this document.
- Integrated SQL source: 0b1587ebf3979e87c233e75f429b8df51a6dc4b2; 1aa35bc89e8e9e5e9d83baf574d69848e0d2f02a has the same migration blobs. Agent 05's own final handoff is at docs/qa/FINAL-INTEGRATION-HANDOFF-20261208.md.
- Existing hosted isolated database: slexgiqzikirwkhnidoy; 45 recorded migration names (41 common historical bodies + four backend-only migration names). Recorded management timestamps may differ from source filename versions. Reconcile the history using the approved deployment workflow before any push; do not blindly rerun historical DDL.
- Backend workstream contains 60 timestamped files: 56 identical shared with the 63-file integrated candidate, four backend-only, seven integrated-only. Raw union 67 is NOT an approved migration chain. The integrated 63-file source is the canonical starting point; do not merge the entire divergent backend tree.

### Fresh canonical release

Preserve the 63 integrated migration files. Import these three backend-only migrations with their complete matched API/source dependencies:

| Exact migration | Git blob | Required integration |
|---|---|---|
| 20261207153000_online_food_inventory_settlement.sql | 7c6fd07cb60ab4da744342fac28a451c0f2ea9d0 | Add the versioned-food reconciliation below; preserve the integrated 5-argument kitchen RPC, assignment/exception workflow and attendance protection. |
| 20261207175740_restrict_self_service_owner_creation.sql | 1f98c6ec289db39d5f7ee6440614ef661a68d6e1 | Protected server/property-provisioning.js, correct dispatcher/rewrite, remove public legacy create_property contract only when the matching provisioning path is in place, confirmed-email owner claim; preserve legitimate staff invitations. |
| 20261207183748_public_room_rate_limits.sql | 2f0c65ce034aa9028fda8169899ce15ba45be33d | server/public-rate-limits.js plus matching availability and checkout hooks; confirm property scoping, trusted forwarding header and 429/Retry-After behavior in deployed routes. |

Do **not** introduce 20261207180000_reservation_email_outbox.sql or the old notification worker on a fresh canonical install. The integrated canonical queue supports room and arrangement confirmations. Preserve its verified-room settlement and receipt outbox dependencies. Keep provider and currency changes under Agents 03/04.

Register the reviewed `supabase/pending/versioned_food_inventory_reconciliation.sql` body as a new CLI-generated migration **after** both food migrations. Exact tested blob 4cc23c0d3ef87ff578f1b13dbebb78aaec5ec347. This is not already in the timestamped chain. The Supabase CLI is not available here; registry DNS and direct asset download were unavailable. Use approved runner with `supabase migration new versioned_food_inventory_reconciliation`, copy the exact reviewed SQL body into the generated file, review version ordering, then run actual fresh and upgrade acceptance. No version was fabricated.

### Upgrade where old reservation email outbox is already installed

Preserve its history. If the old queue must operate before cutover, register `supabase/pending/notification_final_lease_recovery.sql` through the same CLI workflow; this independently tested repair is for the old queue only.

Switch to the canonical integrated dispatcher and queue. Stop all legacy dispatchers and reconcile any in-flight sends, queued, failed or overlapping legacy receipt jobs first; do not assume non-delivery. Register `supabase/pending/legacy_notification_outbox_cutover.sql` (9f2e107d135c95b56c3142d1a13386596d1070f7) after canonical notification and verified room receipt prerequisites. It blocks unresolved/overlapping rows, preserves accepted historical receipt deduplication, disables the old trigger and revokes old worker RPCs, and no-ops when legacy schema is absent. Do not activate old and canonical dispatchers simultaneously. Fresh-path no-op is source-reviewed; actual fresh chain has not been executed.

### API and infrastructure boundary

Keep the integrated `server/api-core.ts` versioned assignment/preparation/handoff and reporting actions; do not replace with the historical backend dispatcher (the historical branch still maps turnover and preparation to obsolete overloads). Import the manager inventory review action and its complete validation/UI contract only with matching versioned workflow. Resolve property-provisioning and rate-limit hooks as coherent groups; the Agent 05 handoff reports its attempted source integration was blocked. No bypass or unilateral integration commit. Preserve integrated build command/output directory and route count. Preserve existing hold-expiration worker design and add matching scheduler/secret configuration only in approved deployment; a SQL outbox is not a running scheduler. Do not activate any real email, payment or shared identity service until its owner approves and verifies it.

## Combined hosted SQL evidence

Actual execution over the existing 45-entry historical database, one explicit transaction: 22 missing integrated migration bodies in chronological order, followed by the exact two reconciliation bodies, then 14 fixture files. Both separate legacy lease and cutover fixtures passed in earlier transactions. **16 distinct fixture files have execution evidence; 14 in the combined run, 2 in separate legacy-specific runs.** No provider requests, actual payment, actual email, real Auth login, storage byte transfer or real camera scan occurred.

Combined fixtures in execution order:

1. backend-department-dispatch-reporting.sql
2. backend-operations-reconciliation.sql (updated c2c1818a1cd47ae360e0a8459ed9e151d2cf02e8; require immutable snapshot and correct changed-report flags)
3. backend-provisioning-rate-limits.sql
4. catalog-media-authorization.sql
5. owner-lead-recovery.sql
6. property-booking-dates.sql
7. public-property-profile.sql
8. backend-inventory-purchasing.sql
9. legacy-receipt-guards.sql
10. staff-invitation-integrity.sql
11. verified-guest-reviews.sql
12. versioned-food-inventory-reconciliation.sql
13. room-payment-settlement-integrity.sql (integrated source)
14. verified-room-receipt-outbox.sql (integrated source)

Separate: notification-final-lease-recovery.sql and legacy-notification-outbox-cutover.sql. The latter uses the exact pending SQL body as transaction-local hotel_qa.cutover_sql setting and must execute before the cutover on a legacy-bearing isolated environment. The old-queue fixture does not belong in the canonical post-cutover runner.

Execution result: all 22 integrated upgrade migrations, 2 reconciliation bodies and 14 combined SQL fixtures passed. Post-rollback properties=0, auth.users=0, storage.objects=0, notification_jobs=0, migration history=45, canonical outbox schema rolled back. Initial combined run found changed report projection mismatch; stronger corrected fixture retest passed. No automatic chain or production readiness inferred.

## Remaining hard gates

- Complete and register exact integrated migration/handler groups, including forward reconciliation bodies. Run full fresh chain on authorized clean hosted environment, and actual non-destructive upgrade acceptance with correct migration history.
- Exact integrated SHA build, typecheck, regression and actual HTTP API (including 401/403, rate-limit, concurrent holds, staff and tenant scopes); actual Supabase Auth session and storage bytes.
- Approved notification sender and scheduler; actual provider acceptance separately; queue timeout and process restart checks. Independent QR decoder and physical camera/attendance verification by QA.
- Confirm backups exist and perform approved isolated restore/rollback drill; repeat security advisor against actual final schema, not historical baseline. No destructive or paid action authorized.
- Agent 05 records acceptance, Agent 06 decides release; no production promotion on the basis of these rollback simulations.

This is the maximum verified backend database closure on the existing authorized cloud environment. Pending CLI registration, matched API wiring and final release acceptance remain real dependencies.
