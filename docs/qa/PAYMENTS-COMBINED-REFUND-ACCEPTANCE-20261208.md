# Combined payment database acceptance — 8 December 2026

Payment source: ef79e2721ae18b11e18ef9ac3b07688ca1baad8b. Integrated dependency source: 063d9395f5326dfbf4dc3cc64c2f7bb49b998b68.
Managed PostgreSQL 17.12, isolated project hotel-os-clean-acceptance-20261207 (slexgiqzikirwkhnidoy). Preflight: 45 migration records; no properties, Auth users, or storage objects; new folio schema absent.

Executed the following exact source bodies, in this order, in one guarded transaction. Removed only outer transaction wrappers, set lock_timeout=5s and statement_timeout=45s, then rolled back. No provider network calls, real financial transactions, notification sends, production mutations or migration registrations.

1. Integrated supabase/migrations/20261206143000_notification_outbox.sql
2. Integrated supabase/migrations/20261206144000_stripe_folio_integrity.sql
3. Integrated supabase/migrations/20261207103000_room_payment_settlement_integrity.sql
4. Integrated supabase/migrations/20261207142047_verified_room_receipt_outbox.sql
5. Integrated supabase/pending/legacy_notification_outbox_cutover.sql
6. Payment supabase/pending/stripe_folio_service_payments.sql
7. Payment supabase/pending/stripe_capture_ledger_permissions.sql
8. Payment supabase/pending/stripe_folio_refund_accounting.sql
9. Payment tests/sql/stripe-folio-refund-accounting.sql

Actual result: COMBINED_ROOM_FOLIO_REFUND_QA_PASSED. Post-rollback properties=0, users=0, objects=0, migrations=45, folio_absent=true, refunds_absent=true. This verifies compatibility of the pinned SQL dependencies, the refund/service fixture and ledger permission assertions. It does not certify the entire migration chain, hosted JavaScript execution, provider or UI journeys.

## Integration handoff

Three-way Git blob check: base 349c312fb99eb5119030ddb95b1e2281d3203b0e, incoming ef79e2721ae18b11e18ef9ac3b07688ca1baad8b, target 063d9395f5326dfbf4dc3cc64c2f7bb49b998b68.

| Path | Decision |
| --- | --- |
| server/folio-payments.js | safe exact import |
| server/stripe-webhook.js | safe exact import |
| tests/folio-payments.test.mjs | safe exact import |
| .env.example | manual reconcile |
| docs/agent-03-payments-identity-handoff.md | safe exact import |
| supabase/pending/stripe_folio_refund_accounting.sql | safe exact import |
| tests/sql/stripe-folio-refund-accounting.sql | safe exact import |

Agent 05/06 should import only the missing payment increment, preserve the target's independent modifications, and register pending SQL through the approved migration workflow; include prerequisite-dependent fixtures in the managed QA runner only after their migrations are present. The exact source checkout and runtime build must be tested. Do not enable new folio features or refund dispatch before release approval. Paystack use remains deferred. No main merge, deployment or credential changes. Owner/finance review remains required for disputes, ambiguous or failed refund claims, and further refunds or compensating entries. Missing live Stripe and Worthkind identity acceptance remain release gates. Integration worktree is owned by Agent 05, not modified by this payment agent.
