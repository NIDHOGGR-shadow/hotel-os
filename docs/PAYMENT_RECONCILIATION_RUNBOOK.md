# Payment reconciliation operator runbook

Paystack and NGN remain the Nigeria payment path. The existing checkout, webhook and finance routes are unchanged by this worker.

The worker is read-only. It uses the configured hotel property and service-role key, with explicit `HOTEL_RECONCILIATION_ENABLED=true` and a live Paystack key. Do not give production credentials to feature-branch CI. Preview/development mode and test keys are rejected. Run only inside an authorized operator environment. Keep reports in access-restricted storage; they contain financial references, not customer contact details.

## Property reconciliation

Run the room and food scans separately:

```sh
node scripts/reconcile-payments.mjs property room
node scripts/reconcile-payments.mjs property food
```

Pass the returned coverage.nextCursor as the third argument until null. Each invocation audits at most 20 records. A page subtotal describes only that page, not settlement, net revenue, or complete history. Exit 0 = page obtained with no attention items; exit 2 = review required (JSON remains valid); exit 1 = page unavailable. A scheduler must preserve and process all pages and review exceptions. An unknown outcome is not authority to fulfill or refund.

## Merchant-wide orphan scan

Additionally set `HOTEL_MERCHANT_AUDIT_ENABLED=true` only for an authorized merchant operator. Example fixed UTC window:

```sh
node scripts/reconcile-payments.mjs merchant 2030-11-01T00:00:00Z 2030-11-02T00:00:00Z 1
```

Continue with coverage.nextPage until null; repeat recent windows to capture late changes. Dates are illustrative. Unattributed records are candidates for investigation, not automatically assigned to this property. Other-property records are counted without disclosing their reference. The merchant scan does not settle, refund, transfer, or modify any record.

## Release boundaries

This code is runnable as a scheduled command on an authorized host but no live schedule is installed. Persist output securely, inspect exit codes, and protect the operator environment. Do not enable a production scheduler until staging provider credentials and isolated storage have been verified. The owner-only refund route uses a durable audit-event claim shared with updated fulfillment handlers. It supports one in-app partial or full refund per original payment. Further refunds and previously fulfilled receipts require manual Paystack dashboard review. Keep HOTEL_REFUND_EXECUTION_ENABLED unset or false until isolated Paystack, real role authorization, and end-to-end rollout tests pass. All old redemption writers must be retired before enabling execution, or the shared claim cannot serialize them. A queued provider refund is not a completed refund. Never retry an uncertain refund by issuing a fresh refund. GET /api/admin-reconciliation?service=payment-refund&reference=... checks an existing claim without dispatching money.
