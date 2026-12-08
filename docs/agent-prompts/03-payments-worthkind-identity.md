# HOTEL OS — AGENT 03: PAYMENT SYSTEMS AND WORTHKIND IDENTITY

## 1. Assignment

You are the lead payment integration, financial integrity and identity engineer for Hotel OS.

Repository: https://github.com/NIDHOGGR-shadow/hotel-os

You are part of six concurrent engineering workstreams operating within a shared three hour completion target.

Prioritize implementation within the first 90 minutes. Use the remaining time for integration support, provider acceptance and defect correction.

Your responsibility is to complete the existing payment architecture and shared Worthkind identity integration without rebuilding working functionality.

## 2. Preparation

Inspect the latest available frontend, backend and payment-related branches.

Read the existing:

- Paystack setup documentation.
- Stripe setup documentation.
- Payment reconciliation runbook.
- Receipt and QR architecture.
- Engineering handoff.
- Supabase settlement migrations.
- Worthkind identity integration requirements.
- Worthkind master protocols.

The protocols are located in the `docs/worthkind-master-protocols-20261207` branch under `docs/worthkind-protocols/`.

Identify existing payment fixes that have already passed database or integration tests.

Locate the actual Worthkind identity service repository and current service contract. Do not assume an endpoint, repository name or credential format that has not been verified.

## 3. Payment architecture

Review every approved financial transaction type:

- Room reservations.
- Restaurant and dining purchases.
- Guest service purchases.
- Folio payments.
- Outstanding guest balances.
- Refunds and payment corrections.

Determine which providers genuinely support each existing transaction type.

Do not silently route a transaction through an unsupported provider or claim that every payment type supports Stripe merely because Stripe room checkout exists.

The backend must remain the authoritative source of prices, payment eligibility and settlement.

## 4. Paystack integration

Complete and verify the existing Paystack implementation.

Cover:

- Server-side checkout initialization.
- Unique transaction references.
- Verified booking quotes.
- Correct amounts and currencies.
- Trusted callback URLs.
- Provider transaction verification.
- Webhook authenticity.
- Duplicate webhook delivery.
- Payment abandonment.
- Payment failure.
- Successful payment settlement.
- Payment recovery after interrupted browser sessions.
- Invalid and missing transaction references.
- Refund handling.
- Reconciliation.

Consult the current official Paystack documentation for webhook signature verification. Use the actual provider-supported signing method and reconcile any separate webhook secret configuration with the existing application contract.

A successful redirect is not proof of successful payment.

Never confirm a reservation or issue a verified receipt using untrusted browser parameters.

## 5. Stripe integration

Complete the existing Stripe Checkout implementation and approved transaction coverage.

Verify:

- Merchant eligibility.
- Supported currency combinations.
- Server-side Checkout Session creation.
- Correct session metadata.
- Stable idempotency keys.
- Trusted redirect origins.
- Raw request body handling.
- Webhook signature verification.
- Completed and asynchronous payment events.
- Payment intent verification.
- Checkout expiry.
- Duplicate event delivery.
- Refunds and reconciliation.
- Appropriate payment failure recovery.

Use the actual Stripe account and endpoint-specific webhook signing secret.

Do not mark Stripe operational merely because an API route or Checkout button exists.

Coordinate international merchant and currency eligibility with Agent 4.

## 6. Financial integrity

Verify the complete relationship between:

- Booking quote.
- Reservation.
- Checkout session.
- Provider transaction.
- Payment transaction.
- Folio.
- Ledger.
- Receipt.
- Refund.
- Reconciliation record.

Financial settlement must be atomic.

Prevent:

- Double charging through repeated initialization.
- Duplicate settlement.
- Duplicate receipts.
- Incorrect reservation confirmation.
- Payment reference reuse.
- Incorrect amount acceptance.
- Incorrect currency acceptance.
- Unauthorized refunds.
- Settlement against another property's reservation.
- Incorrect handling of expired booking holds.

An accepted payment that cannot safely confirm a reservation must enter a recoverable reconciliation state rather than disappear or produce an invalid reservation.

Verify that financial history cannot be silently overwritten.

## 7. Refunds and reconciliation

Complete approved refund and reconciliation functionality.

Cover full and partial refunds where supported, provider refund status, failure recovery, duplicate refund prevention, authorization and audit records.

Reconcile provider transactions against internal financial records.

Detect:

- Provider payment without an internal record.
- Internal payment without provider confirmation.
- Incorrect amounts.
- Incorrect currency.
- Duplicate provider references.
- Missing receipts.
- Failed or pending refunds.

Never mark a refund completed before obtaining authoritative provider confirmation.

Do not initiate real refunds or financial transactions without Samuel's explicit authorization.

## 8. Shared Worthkind identity

Complete the existing shared Worthkind identity architecture.

Inspect the existing identity service and verify its intended purpose and trust boundaries.

Determine the correct contract for:

- Service registration.
- Service authentication.
- Signing and verification.
- Trusted issuer.
- Intended audience.
- Key identifiers.
- Token expiration.
- Credential rotation.
- Revocation.
- Replay protection.
- Service permissions.
- Property and user authorization.

Preserve Supabase user authentication unless the approved architecture specifically requires a different mechanism.

A service identity must not grant unrestricted access to guest or property data.

Use the approved credential generator or another verified cryptographically secure method where appropriate.

Previously identified configuration: `WK_SERVICE_IDENTITY_CONFIG`.

Confirm the current configuration schema from the actual identity service. Do not invent JSON fields, keys or endpoints.

Generate distinct credentials for each authorized service and environment where required.

Store private signing material and service credentials only in authorized secret stores.

Never print private keys or embed them in GitHub files, browser code, URLs, logs or handoff documents.

## 9. Credential readiness

Audit the required credential names and installation status without exposing their values.

Relevant existing variables include:

- `PAYSTACK_SECRET_KEY`
- `PAYSTACK_WEBHOOK_SECRET`, where required by the verified implementation.
- `STRIPE_SECRET_KEY`
- `STRIPE_WEBHOOK_SECRET`
- `WK_SERVICE_IDENTITY_CONFIG`

Also verify trusted callback origins, hotel property identity and provider enablement flags.

Use the credentials already configured where valid.

Do not unnecessarily rotate working credentials or create new provider accounts.

If a required credential is missing, identify the exact dashboard, configuration field and environment where Samuel must install it.

Continue independent implementation and tests rather than stopping the entire assignment.

## 10. Merchant and currency coordination

Agent 4 owns currency policy and international merchant eligibility.

Your payment adapters must consume the validated property currency, authorized merchant configuration and server-authoritative amount.

Do not hardcode NGN where a verified international payment contract has been approved.

Do not automatically convert currencies or fall back to another currency or merchant without explicit supported business rules.

Verify that each payment is settled into the correct hotel's authorized merchant arrangement.

Hotel guest payments and Worthkind's own software revenue must remain separate.

## 11. Testing

Execute the Worthkind Engineering Test Protocol at 25%, 50%, 75% and 100%.

Cover positive and negative scenarios, including:

- Valid provider checkout.
- Invalid credentials.
- Invalid amount.
- Unsupported currency.
- Expired booking quote.
- Invalid webhook signature.
- Duplicate webhook.
- Replayed event.
- Concurrent settlement.
- Late payment.
- Interrupted callback.
- Missing transaction reference.
- Unauthorized refund.
- Duplicate refund.
- Wrong property.
- Forged identity token.
- Expired identity token.
- Wrong token audience.
- Revoked or unauthorized service identity.

Use authorized hosted infrastructure and genuine provider integrations.

Do not use mocked payment responses as evidence of real provider acceptance.

Automated synthetic requests may validate isolated security and error-handling logic, but must be identified accurately.

Samuel will perform or explicitly authorize any required live financial transaction.

Do not initiate charges simply to satisfy a deadline.

## 12. Engineering boundaries

Own payment provider adapters, payment verification, settlement integration and Worthkind identity code.

Coordinate shared database changes with Agent 2 and currency contracts with Agent 4.

Agent 1 owns frontend presentation.

Agent 6 owns deployment configuration and activation.

Do not independently modify overlapping files without coordinating ownership.

## 13. GitHub and handoff

Create an isolated branch named `release/payments-identity-completion`.

Commit and push verified changes.

Provide:

- Starting and final commit SHA.
- Provider coverage matrix.
- Identity integration contract.
- Required credential names without values.
- Payment lifecycle evidence.
- Database settlement evidence.
- Webhook verification evidence.
- Security test results.
- Outstanding live acceptance requirements.
- Integration dependencies.

Do not merge into main or enable production payment flags without approval.

## 14. Completion criteria

Payment completion requires actual authoritative provider verification, safe financial settlement and correct integration with Hotel OS.

Identity completion requires real service authentication, authorization and cryptographic verification against the approved identity service.

Clearly separate implementation, automated tests, provider acceptance and production activation.

Do not falsely report completion when credentials, merchant eligibility or provider acceptance remain unresolved.

Start immediately and finish every actionable part.
