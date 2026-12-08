# Full payment SQL fixture batch — 8 December 2026

Exact 13-source batch (8 migration bodies, 5 fixture files) executed on managed PostgreSQL 17.12 in the existing isolated QA project. See payment-complete-sql manifest in this directory for pinned commits, paths, and Git blob identities. Applied only the listed bodies in one transaction with 5-second lock timeout and 60-second statement timeout; removed only outer transaction wrappers. All five fixtures passed together. No provider requests or permanent schema changes.

Database result:
FULL_PAYMENT_SQL_FIXTURE_BATCH_PASSED
properties=0, users=0, objects=0, migrations=45, folio_absent=true, refunds_absent=true

This is combined payment SQL fixture coverage, not full migration-chain or live provider/runtime acceptance. The new manifest uses the integrated candidate's existing reusable acceptance engine schema; its Node compiler has not been executed here. Merge the payment-complete-sql suite into scripts/hosted-sql-acceptance.json, preserve the other workstreams, and use the existing guarded hosted SQL runner. The three prerequisite-dependent payment fixtures are relocated byte-for-byte to docs/qa/sql/ to prevent the existing tests/sql/*.sql loop from running them before their pending migrations are registered. Historical pinned refs in the manifest remain valid. Do not delete or replace active migrations, and do not activate Stripe folio or refund flags before approval.

Integration environment reconciliation: append HOTEL_FOLIO_REFUND_EXECUTION_ENABLED=false to the integrated .env.example only if absent. Preserve its independent keys. No actual credentials or flags changed. Existing Paystack integration untouched. Agent 05 owns integrated branch and Agent 06 deployment; this commit changes only the Agent 03 branch.
