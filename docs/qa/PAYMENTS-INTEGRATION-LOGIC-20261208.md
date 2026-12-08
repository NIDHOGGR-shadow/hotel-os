# Payment integration checkpoint — 8 December 2026

Inspected integrated candidate 215f404bff43374a061fa86c85ef9a9fce088fb6 against payment branch 5469183e44f1e1cfe1b6b476fe89c7c4770b2f8d. The payment server modules, Stripe adapter, Worthkind identity adapter, folio refund SQL, folio service SQL, capture permission SQL and existing Node payment regression files match the payment branch blobs exactly. The previously executed five-fixture hosted database batch remains applicable to those unchanged payment migration sources. This is Git source equality, not deployed application acceptance.

## Focused logic execution

Executed the exact extracted refund/adjustment handler functions from server/folio-payments.js and adjustment summary from server/stripe-audit.js at integrated commit 215f404bff43374a061fa86c85ef9a9fce088fb6 in an isolated JavaScript computation with controlled dependencies. No network, Node runtime or actual provider traffic was used. 13 checks passed, 0 failed:

- Owner claim before a single exact provider dispatch and accounting; manager denied; revoked owner denied; disabled admission denied; incorrect amount consent denied.
- Incomplete adjustment evidence denied; conflicting claim denied; lost response cannot dispatch twice; lost response after provider success recovers by read-only status; existing claim status remains available when new dispatch disabled.
- Foreign-property adjustment event ignored; local adjustment event reconciled without dispatch; duplicate provider refund identity rejected by the actual summary function.

The full Node test suite has NOT RUN on this SHA. Added permanent regression fixtures for lost-response-after-success and cross-property webhook reconciliation; these specific Node fixtures have not run in a Node runner. No new compute resources or provider requests. No real money moved.

## Remaining exact integration gaps

At the inspected candidate, guest-stay.js and stay.html contain no folio-payment API consumption. admin-reconciliation.js, manage-finance.js, manage.js and their corresponding pages lack the new refundRequestId/refund-status contract. staff-receipt.js does not consume identityToken or WK1 signed identifiers. Agent 01 must connect existing surfaces to the contracts in docs/agent-03-payments-identity-handoff.md while preserving legacy receipts and role checks. Agent 05 must import these added regression fixtures and the previously committed complete SQL acceptance manifest. Do not count frontend smoke evidence from a different SHA as this candidate's acceptance.

Vercel read-only deployment lookup returned zero deployments for exact integrated SHA in the two known Hotel/QA projects; running sandbox inventory for those projects was empty. No new potentially billable runner was started. Actual protected integrated preview, full Node/build/typecheck, registered pending migrations, active Stripe and Worthkind credentials, physical QR and owner-authorized real payment acceptance remain outstanding. Paystack deferred. Production untouched. No release approval.
