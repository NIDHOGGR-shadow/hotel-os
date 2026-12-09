# Agent 03 — Payments and Worthkind identity handoff

## Scope and provenance

Assignment: `docs/agent-prompts/03-payments-worthkind-identity.md` on `docs/hotel-os-six-agent-prompts-20261208`.
Designated branch: `release/payments-identity-completion`.
Starting source: `a411ace9adf1dc31a26d077d88b401b3abbc7ef0`.
Implementation commits:
- `3dc91d76202f9e39fdb211a418ab0fbc555175d5`: Stripe PaymentIntent evidence and signature hardening.
- `f99bd7cc9fc89ceb17d7ebd65efbaadc47da1cfc`: scoped Worthkind identity issuance and staff resolution.
- `e4923260c055f7b5386e7cafc319e88d82739e5a`: configuration example and signed receipt authorization/redemption regression cases.
- `b600b87820422fe79b8b58e9b60a2f7300292cd2`: independently verified capture evidence, late payment recovery and current stay check.
- `2763b4d0624bc342964e371f7b1bfea1ec21c7dd`: Stripe-specific finance audit, controlled refund execution and attendance verification.

The master engineering, security, payment, identity, validation, collaboration and test protocols govern this work. Source inspection and GitHub comparison are completed; runtime verification is NOT RUN. This handoff is not a release approval.

## Implemented

- Stripe settlement requires an expanded successful PaymentIntent, the exact intended and received amounts, matching currency, reference and environment, plus valid session creation timestamp. Webhook signatures reject duplicate or malformed timestamps and oversized headers; Stripe requests refuse redirects.
- Existing Paystack webhook verification supports the documented legacy SHA512 HMAC scheme and the separately configured timestamped signature scheme. No rewrite of existing correct verification or production credentials.
- Optional Worthkind signed service identities accompany existing receipt responses: `serviceIdentityStatus`, `serviceIdentityToken`, `serviceIdentityQr`. If the identity service is unavailable, the legacy receipt remains intact and signed identity status is explicitly unavailable.
- Stay identity refers to the reservation UUID, not a room or payment ID. Food identity refers to the immutable UUID suffix of the existing food purchase reference. No schema changes or additional payment routes.
- `POST /api/admin-reconciliation?service=receipt` accepts `{identityToken, action:"verify"|"redeem", version?}`. A legacy reference may not accompany the signed token. Verify performs no Hotel OS financial or attendance mutation. Redeem reuses existing payment/adjustment checks, role authorization, terminal claim and atomic food attendance. Replays cannot legitimately bypass the existing attendance rules.
- For stay resolution, the verified checkout must be uniquely linked to the reservation within the configured property. Ambiguous links fail closed.
- Unit/contract and handler regression tests cover malformed signatures, wrong scope, absent credentials, provider refusal, authorization, explicit actions, and repeat redemption. Test fixture responses are synthetic and are not provider acceptance.

## Real identity contract

Read the deployed Supabase Edge Function `service-identity`, version 1, project `hknumofcnaywhepntnbb` (Deke). The GitHub identity repository previously named in project context was inaccessible (404), so the deployed source is the inspected authority.

Base: `https://hknumofcnaywhepntnbb.supabase.co/functions/v1/service-identity`.
Service authentication: `Authorization: Bearer wk_<canonical base64url of 32 bytes>`.
Issue: POST `/v1/identities/issue`, `{tenantId,type,recordId,includeQr:true}`.
Resolve: POST `/v1/identities/resolve`, `{tenantId,token}`.
Product is `hotel-os`; supported Hotel OS receipt adapter types are `stay` and `food`. The service checks the actual Ed25519 signature and scopes (product, environment, tenant, type and key ID). Local token header checks only validate response consistency. The identifiers are stable, signed service identifiers, not JWTs, user credentials, proof of payment, or authorization to fulfill. No token expiry is invented. Key and client retirement govern revocation. Hotel OS staff membership, payment evidence, current reservation/order state and redemption rules remain mandatory. No private key is stored in Hotel OS.

## Credential inventory and configuration

Read Vercel variable names and targets without decrypting values. Production hotel-os had registered PAYSTACK_SECRET_KEY, PAYSTACK_WEBHOOK_SECRET, PAYSTACK_PUBLIC_KEY, SUPABASE_URL, SUPABASE_SECRET_KEY, SUPABASE_PUBLISHABLE_KEY, HOTEL_PROPERTY_ID, HOTEL_PAYMENTS_ENABLED and HOTEL_REAL_PROPERTY_VERIFIED. Presence does not establish valid credentials or enabled flags. The inspected isolated QA project had preview Supabase configuration and payment flags; provider keys were not visible. STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, WK_IDENTITY_API_KEY and HOTEL_WORTHKIND_IDENTITY_ENABLED were not visible in the inspected projects. Secret values and hidden variables were not read. No credentials or flags changed.

Required activation:
- Service-side WK_SERVICE_IDENTITY_CONFIG: environment, Ed25519 product key records, scoped client records with SHA256 token digest, allowed operations, tenants and identity types. Generate distinct approved credentials per environment. Do not paste keys into issues or commits.
- Hotel OS server-side WK_IDENTITY_API_KEY and HOTEL_WORTHKIND_IDENTITY_ENABLED (default false).
- Confirm identity service environment matches VERCEL_ENV: production -> live; preview/development -> test. The inspected service is configured for one environment; provision an approved separate environment rather than changing a live environment for testing. The service is ACTIVE but authenticated readiness and secret installation have not been established.
- Stripe merchant configuration, STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, HOTEL_STRIPE_CHECKOUT_ENABLED, currency eligibility and callback origin require independent approval. Do not activate or make real payments from this branch.

## Release acceptance matrix

| Area | Source status | Runtime evidence |
| --- | --- | --- |
| Paystack room and dining | Existing implementation retained; provider use deferred by Samuel | DEFERRED (not a pass) |
| Stripe room settlement | Hardened PaymentIntent verification | NOT RUN |
| Signed receipt issuance and resolve | Implemented, opt-in, real service contract | NOT RUN / credentials not visible |
| Signed receipt staff authorization and replay | Integrated existing attendance path | NOT RUN |
| Owner Paystack refund and reconciliation | Existing code retained | NOT RUN |
| Stripe refunds, disputes and attendance | Stripe-specific complete-history checks, owner-approved cancellation refund and verified attendance implemented | NOT RUN / real credentials outstanding |
| Other currencies, independent service/folio/balance payment flows | Not completed; Agent 04 currency/merchant and Agent 02 schema contracts needed | NOT RUN |
| Cloud regression / database concurrency / physical QR / provider acceptance | Pending | NOT RUN |

Late matching Stripe captures are recorded in the existing Stripe evidence ledger even after manual review; insert/readback is mandatory before acknowledgement. The evidence timestamp now uses the independently retrieved automatic card Charge creation time, not Checkout Session creation (not a claim of exact asynchronous capture time or payout time). Existing historical timestamps remain immutable. Refunded/disputed captures are routed to manual review instead of confirming a new booking. The browser callback checks current stay state; cancelled or checked-out stays are not active confirmed stays.

Stripe reconciliation uses Stripe's own bounded refund/dispute history with exact charge, intent, amount, currency and completeness checks. Owner-approved cancellation refund execution is opt-in via HOTEL_STRIPE_REFUND_EXECUTION_ENABLED=false by default, in addition to the existing general refund activation. One immutable terminal claim per payment, stable Stripe idempotency key, no blind retry after ambiguous provider POST, and authoritative read-only recovery. This intentionally retains the approved one-refund-per-payment policy; subsequent partial refunds and already attended receipts require manual review. No real refund was issued.

Hosted QA metadata check, project hotel-os-clean-acceptance-20261207 (slexgiqzikirwkhnidoy), December 8, 2026: Stripe charge/event tables exist with RLS enabled; anon/authenticated cannot SELECT; service_role can SELECT and INSERT; settlement RPC is executable by service_role only (anon/authenticated denied). **Additional finding:** service_role also has UPDATE and DELETE on both Stripe evidence tables and neither has user triggers. Agent 02 must review and enforce append-only permissions, including default grants. No shared database changes were made by Agent 03. The application writes are insert-only; this is not proof of database immutability. Review integration conflicts with concurrent branches before merge.

## Verification and integration

GitHub source changes are pushed and checked using exact-parent updates. Local GitHub access was unavailable (DNS failure); hosted full test execution was not performed and limited GitHub Actions were not triggered. No production transaction, deployment, secret change or merge performed by this agent. Automatic platform deployment state is unverified. No 25/50/75/100 runtime checkpoint can be marked PASS. Historical tests on other commits are not evidence for this branch.

Agent 01: consume signed receipt fields and submit signed scanner verification/redemption using the explicit action contract; preserve legacy scanner compatibility.
Agent 02: verify late capture persistence against actual settlement RPC, remediate observed Stripe evidence UPDATE/DELETE privileges, coordinate currency and ledger contracts; no duplicate migration by Agent 03.
Agent 04: verify merchant eligibility, supported currency and fee/settlement contracts.
Agent 05: run existing payment/receipt suites plus tests/worthkind-identity.test.mjs and updated receipt-attendance tests on integrated hosted source, real isolated Supabase concurrency, provider and signed service acceptance. Verify forged signatures, wrong property, wrong role, disabled configuration, revoked credentials and replay.
Agent 06: review production configuration, activate only after acceptance; retain rollback and reconciliation evidence.

Official references: https://paystack.com/docs/payments/webhooks/ ; https://docs.stripe.com/api/payment_intents/object ; https://docs.stripe.com/webhooks/signature .

Release decision: NOT APPROVED. Source implementation and publication are not equivalent to a working deployed payment system.

## Follow-up scope

Samuel directed that Paystack need not be used now. Existing Paystack routes remain intact; no provider payment, refund, or credential activation was performed. Continue with Stripe and Worthkind identity acceptance once the required service credentials and merchant configuration exist. Relevant Stripe API contracts: https://docs.stripe.com/api/charges/object ; https://docs.stripe.com/api/refunds/list ; https://docs.stripe.com/api/disputes/list ; https://docs.stripe.com/api/refunds/create . New regression tests remain NOT RUN; the only newly passed hosted checks are the specific metadata/privilege observations above, not the full test protocol. Agent 05 must integrate the latest Agent 03 head, not an earlier candidate, and verify final source.


## Service charges and outstanding folio collection

New candidate: supabase/pending/stripe_folio_service_payments.sql. It adds approved service records, one unresolved Checkout Session per folio, append-only independently verified capture evidence and atomic posting to payment_transactions and folio_entries. The database verifies property scope, active finance role, idempotent approved service order, matching original live booking/room finance evidence, full posted amount and consent, and unique provider identities. An existing unclassified adjustment, refund or reversal causes review rather than an invented balance sign. Additional legitimate charges can leave a remaining due; late captures or changed lower balances are preserved for manual reconciliation. Test-mode provider evidence never credits the live folio. This is collection of hotel-approved service orders, not automatic pricing or booking of public enquiries.

New guest endpoint POST /api/public-availability?service=folio-payment:
- quote: {action:"quote",checkoutAttemptId} -> amountMinor, currency, reviewRequired, activeReference, activeStatus, checkoutAvailable.
- start: {action:"start",checkoutAttemptId,paymentAttemptId,amountMinor}; the paymentAttemptId is a persistent UUIDv4 and amountMinor must match the current authoritative quote. Returns a hosted Stripe authorization URL only after the exact session is bound durably. Return is /stay.html?folio_payment=<reference>; do not expose the original booking credential in any URL.
- status: {action:"status",checkoutAttemptId,reference}; independently verifies Stripe and atomically settles or surfaces review. Original high-entropy stay credential only; transferred access is not sufficient.

Staff endpoint /api/admin-reconciliation?service=folio-payment:
- POST {reservationId,serviceOrderId,category,amountMinor,approvalNote} with authenticated owner, manager or accountant. The UUIDv4 serviceOrderId is reused for the same actual approved service order; category is laundry, spa, retail, cosmetics, transport, event, recreation, facility_appointment or other_service. The approval note records the staff-confirmed actual order, not proof that an arbitrary public enquiry is billable.
- GET with no reference returns bounded recent recorded attempts; GET with reference reads current Stripe evidence, adjustments and durable posting match without mutation.
- POST {action:"recover",reference,stripeSessionId?} for finance recovery of an uncertain initialization; independently retrieve and scope the exact live Stripe session, recheck staff role, then bind and reconcile. No amount from a recovery request is trusted.
- Webhook routes independently signed checkout.session.completed, checkout.session.async_payment_succeeded and checkout.session.expired folio events to this adapter; room and Paystack paths remain separate.

Activation: HOTEL_FOLIO_SERVICE_CHARGES_ENABLED=false and HOTEL_STRIPE_FOLIO_ENABLED=false by default. The service-charge RPC itself is authorized by active finance membership, not by an application environment flag. Do not apply or expose the new staff charge workflow to production before release approval. Stripe remains NGN pending Agent 04's currency/merchant integration. Finance must review externally adjusted captures and unresolved payments; folio-specific automated refund policy/accounting is not implemented. No charge was made.

Integration: Agent 02 must promote the pending SQL to a versioned migration in the integrated branch (Supabase CLI is not installed in this session; do not invent a timestamp). Agent 01 must consume the guest quote, checkout, recovery and status contract on the stay page and provide the authenticated finance service-charge and audit screens. Agent 05 must include tests/folio-payments.test.mjs and tests/sql/stripe-folio-service-payments.sql in the hosted acceptance. Existing room and dining APIs remain unchanged. No new Vercel function is added; both existing routers are extended and must be merged with Agent 02's independent router changes.

### Hosted database acceptance evidence (December 8, 2026)

PASS: executed exact candidate SQL and tests/sql/stripe-folio-service-payments.sql from commit d108e58379ea407d7a4dfb1f9d1f46013081449b in a single transaction on hotel-os-clean-acceptance-20261207 (slexgiqzikirwkhnidoy). Result: FOLIO_QA_ASSERTIONS_PASSED. Transaction rolled back. Follow-up catalog checks confirmed all three new tables absent and synthetic properties absent. No provider requests, live charges, permanent database changes or production flags were made. This tests database behavior using synthetic provider records, not Stripe acceptance. Checks: denied unauthorized charge, exact order replay, changed price refusal, incomplete historic room ledger refusal, property isolation, authoritative quote and amount consent, one active attempt, session replacement refusal, wrong settlement amount refusal, atomic payment posting, settlement replay, late capture persistence after replacement attempt, and ambiguous adjustment/refund review. Append-only new capture grants verified. The actual QA database still has an older hotel_complete_stripe_checkout implementation that omits the room charge; the test explicitly verifies rejection before adding the missing synthetic fixture entry. Agent 02/05 must reconcile the integrated room settlement migrations and run the final full test protocol. API tests are committed but not executed; Stripe and Worthkind authenticated end-to-end acceptance remain outstanding. All existing Paystack provider usage remains deferred per Samuel.

### Room settlement recovery follow-up

New checkout flags still gate admission but do not gate verification of existing Stripe room/folio captures. Valid keys and environment/property restrictions remain mandatory. The webhook now looks up a property-scoped room reference before filtering the provider session, so a known paid attempt with a missing session binding cannot be incorrectly acknowledged as unknown. Independently verified matching capture may attach the missing session only via conditional null-binding update; it is placed in manual review and durable evidence is read back. A conflicting binding returns a retryable failure, never confirms a booking. Unknown foreign room references retain existing nonprocessed behavior. Added regression cases for paused admission, unbound capture, conflicting binding, foreign provider session and wrong amount. Source reviewed; new API regressions not executed. Agent 05 must merge this change with Agent 02's webhook changes and run hosted runtime acceptance. No provider calls made by this implementation session.

### Stripe ledger permission closure

The existing hosted QA database granted service_role UPDATE, DELETE and TRUNCATE on the Stripe capture and webhook-event ledgers despite their intended insert/read contract. The new pending SQL explicitly resets those grants, retains SELECT and INSERT, asserts RLS and checks effective role privileges. Hosted isolated QA result: STRIPE_LEDGER_APPEND_ONLY_QA_PASSED (synthetic event insert/read, idempotent insert and denied update/delete/truncate for both Stripe tables). Test executed inside a rolled-back transaction, not installed permanently. No provider calls, payment data changes or Paystack changes. Agent 02/05 must promote this candidate to an ordered migration and test full integrated settlement, then apply only through approved release. Existing room RPC runs as postgres definer and does not modify these evidence tables. Paystack and broader financial table grants are separate backend hardening scope; this change does not certify them. Supabase CLI unavailable for migration naming in this session.

### Folio refunds and adjustment accounting

New dependent pending SQL: supabase/pending/stripe_folio_refund_accounting.sql (after stripe_folio_service_payments.sql). Owner-only one-time dispatch claim with exact consent and immutable provider refund evidence. POST /api/admin-reconciliation?service=folio-payment with {action:"refund",reference,refundRequestId,amountMinor,reason,confirm:"REFUND <reference> <amountMinor>"}; dispatch requires HOTEL_REFUND_EXECUTION_ENABLED, HOTEL_STRIPE_REFUND_EXECUTION_ENABLED, HOTEL_FOLIO_REFUND_EXECUTION_ENABLED and verified live property configuration. New flag defaults false. POST {action:"refund-status",reference} independently recovers existing claim without a second provider refund. Validated signed Stripe refund/dispute webhook events retrieve current complete provider history and post successful refunds exactly once; existing folio status/recovery also synchronizes current evidence. Original payment gross stays immutable; refund is a distinct folio entry. Pending refunds, disputes, changed historical evidence and unposted captures are review-only, not fabricated monetary adjustments. Refunded or disputed folios remain nonchargeable until the hotel makes an explicit accounting/credit decision; no automatic recharging or automatic dispute loss/writeoff policy. A failed or ambiguous dispatch cannot be automatically retried. Full payment provider acceptance and accounting policy for review resolution remain outstanding. No provider requests or actual funds moved in this work.

Hosted QA result FOLIO_REFUND_ACCOUNTING_QA_PASSED: applied both exact candidate SQL files in a rollback transaction on slexgiqzikirwkhnidoy and verified owner/property authorization, idempotent claim, exact amount, freeze, pending no-post, mismatched intent/total rejection, successful refund journal once, and changed historical evidence review. Tests use synthetic provider evidence, not Stripe transactions. Agent 02/05 must order and test both pending migrations and extend the final integrated acceptance. References: https://docs.stripe.com/api/refunds/create ; https://docs.stripe.com/api/refunds/object .

Additional refund route fixtures cover owner claim before dispatch, replay, lost provider response, paused admission, revoked owner and incomplete evidence. Runtime tests NOT RUN here. Follow-up QA catalog confirmed the temporary folio/refund tables and fixture properties were absent after rollback. The folio refund policy deliberately permits only one automatic dispatch per original capture; further partial refunds and compensating entries need explicit finance review.

### Combined payment dependency acceptance

PASS: exact integrated room/outbox migrations plus Stripe service, ledger permissions and folio refund candidates executed with the refund fixture in a guarded rollback transaction. See docs/qa/PAYMENTS-COMBINED-REFUND-ACCEPTANCE-20261208.md for pinned refs, actual result and integration decisions. No permanent database changes. Runtime and provider acceptance still unverified.

### Full payment SQL fixture acceptance

PASS: all five payment SQL fixtures and eight migration bodies in one guarded rollback batch, result FULL_PAYMENT_SQL_FIXTURE_BATCH_PASSED. See docs/qa/PAYMENTS-FULL-SQL-FIXTURE-ACCEPTANCE-20261208.md and docs/qa/payment-complete-sql-acceptance.json. Pending-schema fixtures relocated unchanged to docs/qa/sql/; archived historical refs are still valid. Runtime, credentials, migration registration and provider acceptance remain separate gates.

### Integration checkpoint

Exact payment server/migration blobs observed in integrated candidate 215f404bff43374a061fa86c85ef9a9fce088fb6. Thirteen isolated refund/adjustment handler checks passed with synthetic dependencies; full Node and actual provider acceptance remain NOT RUN. Added permanent lost-response-after-success and property-isolated adjustment regression cases. See docs/qa/PAYMENTS-INTEGRATION-LOGIC-20261208.md for exact evidence and missing UI consumption. No new runner or deployment initiated.

### Production-first stay identity recovery

POST /api/public-availability?service=stay-identity with application/json {checkoutAttemptId} (original high-entropy booking UUID only). Returns reservationId, serviceIdentityStatus:'ready', serviceIdentityToken, serviceIdentityQr and identityPurpose:'stay_identifier' only after real production property config, scoped verified checkout, active reservation, matching verified finance transaction/folio credit, live original capture evidence, and authenticated issue from the deployed Worthkind service. No Stripe/Paystack API call, charge, settlement, or attendance. Transferred access and payment reference alone are not accepted. If credentials are absent or the identity service is unavailable return 503; no synthetic token or QR and no impact on existing My Stay access. Staff must still perform signed POST receipt verification and current provider/authorization checks. UI should load this separately from normal stay data and keep existing legacy receipt behavior. Key rotation/revocation follows the actual shared service; the stable reservation identifier is independent of the signing key. Only production live issuance here.

Real production schema read-only inspection (8 Dec): service_role SELECT on hotel_checkout_sessions, reservations, folios, payment_transactions, folio_entries and paystack_verified_charges confirmed. The inspected database does not yet contain stripe_verified_charges or checkout payment_provider/provider_session_id columns. Adapter intentionally selects the verified transaction's provider instead of relying on not-yet-deployed columns. Aggregate read-only inspection found zero active verified stays, so no actual guest identity issuance could be tested. Actual Supabase service-identity Edge Function ACTIVE v1. Production Vercel environment metadata showed HOTEL_PROPERTY_ID, HOTEL_REAL_PROPERTY_VERIFIED, HOTEL_PUBLIC_URL and PAYSTACK_SECRET_KEY names, but not WK_IDENTITY_API_KEY, HOTEL_WORTHKIND_IDENTITY_ENABLED, STRIPE_SECRET_KEY or STRIPE_WEBHOOK_SECRET. No secret values accessed or changed. No provider sandbox, synthetic records, fake service or live transaction used. Runtime and authenticated real service issuance remain unverified; Agent 01/05 must connect and import route, Agent 06 installs approved credentials and migrations. Do not overwrite Agent 02's independent router additions.

### Stripe room payment recovery (credentials deferred)

Implemented POST /api/admin-reconciliation?service=stripe-room-recovery.
Bearer-authenticated active owner or accountant in the configured property, JSON {reference,stripeSessionId,confirm:"RECOVER <reference> <stripeSessionId>"}. Live merchant configuration required, independent of new checkout admission. Returns manual_review and evidenceRecorded only after independent expanded Stripe Checkout capture validation, owner/accountant recheck, conditional scoped binding, immutable capture write and matching readback. Existing same-session manual review can be retried; changed bindings, other properties, invalid role, unverified capture, test session and already confirmed booking are refused. No charge, refund, reservation confirmation, notification or fulfillment is initiated. Signed webhook now uses the same recovery helper and safely recognizes the exact binding won by a concurrent recovery. New route reuses existing Vercel function and schema, no migration or new configuration needed beyond the previously deferred Stripe credentials. Do not overwrite integration agent's property-provisioning or other router branches when importing.

Source validation only, no synthetic execution, provider sandbox, live provider request, deployment or database mutation. Full hosted/runtime verification and UI import remain outstanding. Keep existing Paystack and Worthkind behavior unchanged. 
