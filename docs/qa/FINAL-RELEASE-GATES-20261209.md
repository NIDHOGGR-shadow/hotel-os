# Agent 05 — final release gate checkpoint, 9 December 2026

Tested immutable source: `e743f7fe644b582caeb8d6b6fdd59e4cf2185167`
Source tree: `cad7afcec974cee8ffc393845018d5f5f53558bc`
Canonical migration count: 73. Root API function count: 12. Locked dependencies: retained.
Machine-readable inventory: [CURRENT-RELEASE-ACCEPTANCE-20261208.json](CURRENT-RELEASE-ACCEPTANCE-20261208.json), updated to this exact tested source.

## Executed gates

| Gate | Result | Evidence and boundary |
| --- | --- | --- |
| Application regression | PASS 910/910 | [Run 48214687978](https://github.com/NIDHOGGR-shadow/hotel-os/actions/runs/48214687978), job 147999392959. Zero failed, skipped or cancelled. Live production smoke excluded. |
| Type checking and production build | PASS | Same completed successful source run, locked npm ci. |
| QR independent decoding | PASS 130/130 | Same run. Not a physical camera test. |
| SQL suite compilation | PASS 16/16 | Compilation only; not counted as execution. |
| Fresh PostgreSQL chain | PASS 73/73 | [Run 48214688084](https://github.com/NIDHOGGR-shadow/hotel-os/actions/runs/48214688084), job 147999393446. Actual native PostgreSQL 16 on standard hosted Linux VM, socket only, no Docker. Supabase Auth/Storage compatibility schema, not actual managed fresh installation. |
| SQL fixtures on fresh native PostgreSQL | PASS 21/21 | Actual rollback-only assertions, cleanup check. |
| Independent database sessions | PASS 65/65 | Actual PostgreSQL sessions; distinct backend PIDs and measured overlapping intervals for 16 notification claimants and 12 quota claimants; exactly one winner at the final quota boundary. Zero failed/skipped/cancelled. |
| Backup/restore | PASS | Actual 758396-byte pg_dump, pg_restore into separate database, complete row digest equality across 68 tables and normalized schema comparison (functions, constraints, grants, RLS). Synthetic hosted database only, not managed production disaster recovery. |
| Installed managed upgrade | PASS | 75 history entries, 73 canonical stems all present, two legacy-only entries retained; verified final repair applied only on isolated shared QA. |
| Installed managed SQL acceptance | PASS 21/21 | Exact current fixture blobs executed in three guarded rollback batches of 5, 8, and 8; no live provider, email, Auth HTTP, or actual Storage-byte operations. All guard counts returned zero and history unchanged at 75. |

## Defect resolution and engineering decisions

Initial native run 48213591493 (job 147995716140) passed 72 migrations, 15/19 fixtures and 63/64 database tests. Five failures identified: stale daily-close fixture expectation, ledger role scope outside a transaction, missing service grants in two folio fixtures, and an actual notification-worker double-claim race.

Intermediate run 48214220543 (job 147997810147) passed 72 migrations plus the staged repair, 18/20 fixtures and 64/64 session tests. Final remaining folio permission failures required existing service-only row-lock and journal operations to have their privileges explicitly declared rather than relying on managed defaults.

The forward migration name was reserved by actual Supabase CLI v2.81.3 at 20261209023505. Final migration blob ebff81dacc64c280143782bfbf050458ae82eee5. No original migration rewritten. Canonical notification claim now locks and rereads the delivery after the job lock, rechecks the lease against fresh clock time, and denies another active claimant. Existing service-only invoker routines receive the needed table/column permissions, including limited UPDATE on folios.created_at for SELECT FOR UPDATE and scoped journal inserts. No new authenticated/anon grant or new definer routine; Stripe ledger remains append-only. Fixture corrections preserve original behavioral assertions; final actual-overlap tests strengthen concurrency evidence.

Imported the exact eleven upstream frontend application/test/handoff paths from 5a72b3263e4e27b0ad495ed255ce10ca7e4c5578, without importing frontend-only workflow. Optional folio and identity UI wiring is implemented, not credential-certified or activated.

## Managed QA upgrade and cleanup

Another workstream advanced the historical shared QA from 45 to 74 migration entries. The 45-entry guard correctly refused stale baseline assumptions. Reconciled the installed history against every current canonical filename stem. Before applying the final repair, the exact body and five targeted fixtures passed together inside a guarded rollback. Then Agent 05 applied the verified final body, adding only a transaction-local precondition requiring 74 history entries, no prior repair and empty property/user/reservation/Storage/job/delivery counts. Managed migration assigned version 20261209024048 for the registered canonical filename stem. Verified 75 history entries: 73 canonical, zero missing, and legacy-only 20261207180000_reservation_email_outbox and 20261208163257_notification_final_lease_recovery. The latter two are historical upgrade entries, not additional fresh migrations. No history repair, destructive reset or production mutation.

Reexecuted all 21 canonical SQL fixtures on this installed schema, checking exact pinned blob identities and guarding/rolling back fixture writes. Results: QA-INSTALLED-MANAGED-LEASE-FOLIO-PASS (5), QA-INSTALLED-MANAGED-BATCH-1-PASS (8), QA-INSTALLED-MANAGED-BATCH-2-PASS (8). Final properties, auth.users, reservations, storage.objects, notification_jobs and notification_deliveries counts are zero; history remains 75. Earlier rollback/managed quota evidence is preserved but must not be confused with actual concurrent managed sessions.

The existing historical SQL compiler manifest retains baselineMigrations=45 for reproducibility. Do not run its historical migration chains against the upgraded shared database, or bypass their guard. The updated acceptance inventory records the actual current managed baseline.

## Security review and remaining release boundaries

Managed QA security advisor returned no ERROR groups, but not a clean security certification: 28 INFO RLS-enabled/no-policy findings (including private/service-only and QA-only objects), one WARN public btree_gist extension, and 72 WARN authenticated SECURITY DEFINER executable findings. Assess each intended RPC's authorization contract; no blanket revocations or misleading clean-security claim. [RLS advisor](https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy), [extension advisor](https://supabase.com/docs/guides/database/database-linter?lint=0014_extension_in_public), [RPC advisor](https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable).

Still open:
- Fresh managed Supabase provisioning, actual overlapping managed database sessions, exact integrated authenticated guest/staff/owner HTTP and Storage-byte journeys. No approved empty managed project; preserve the upgraded QA.
- Managed backup retention/restore, including Auth and Storage recovery. Native restoration proves actual database backup recovery but does not certify managed disaster recovery.
- Physical phone QR scanning and actual live payment acceptance deferred by Samuel; real Stripe merchant and Worthkind Identity configuration, verified Resend delivery and international implementation/acceptance not established. Keep optional features disabled pending acceptance.
- Production promotion and live smoke. No main merge, production migration, deployment, provider charge/refund, notification delivery or new paid infrastructure.

## Decision

Engineering handoff: PASS on the exact tested source and the specified SQL gates. Production promotion: NO GO until remaining environment, security review and enabled-provider acceptance requirements are satisfied. Commercial discussions may proceed without unsupported functionality claims. The documentation-only evidence commit is not a new runtime test revision. Agent 06 should use the pinned tested source and this gate inventory, not automatically promote the evidence commit.

