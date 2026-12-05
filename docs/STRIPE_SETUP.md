# Stripe room checkout

## Scope

The Hotel OS booking page offers Paystack for Nigerian NGN payments and Stripe-hosted card checkout for international guests. Both flows charge the hotel quote in NGN. The page asks the guest to choose; it does not infer nationality or card country. Stripe Checkout is for room reservations only in this increment. Dining, folio balances and refunds are not routed through Stripe here.

This is implementation code, not an activated payment service. No Stripe account, merchant eligibility, payout destination, fee schedule or live transaction has been verified. Stripe account country and NGN settlement eligibility must be confirmed by the hotel and Stripe before any activation.

## Flow and safeguards

1. The browser requests live room availability and submits the selected provider with the server-issued quote and stable checkout attempt ID.
2. The server re-reads the authoritative NGN quote, creates the pending reservation/hold through the existing quoted-checkout RPC, claims that checkout for exactly one provider, and creates a hosted Stripe Checkout Session with a stable idempotency key.
3. The Stripe session ID and provider are stored on the property-scoped checkout record. The browser only redirects to a validated `https://checkout.stripe.com/c/pay/...` URL.
4. The return page calls the read-only status action. A browser redirect never confirms payment. The server retrieves the Checkout Session from Stripe, checks its reference, mode, paid state, amount and currency, then calls the service-only settlement RPC.
5. Stripe webhooks use the exact raw request bytes and `Stripe-Signature`. The server validates the timestamped HMAC, retrieves the session from Stripe again, then invokes the same idempotent settlement RPC. Event IDs and provider session/payment-intent identities are unique in PostgreSQL.
6. A verified settlement confirms only the matching pending reservation and creates one verified folio payment. Mismatches or late payments return a manual-review status; they never create a second booking or silently change a different reservation.

## Routes

The single Vercel function `api/stripe.js` dispatches by `action`:

- `GET /api/stripe?action=checkout` reports readiness without contacting Stripe.
- `POST /api/stripe?action=checkout` creates a hosted room-checkout session.
- `GET /api/stripe?action=status&reference=...` verifies status and may settle an independently verified payment.
- `POST /api/stripe?action=webhook` receives Stripe Checkout events. Configure the Stripe endpoint to send `checkout.session.completed` and `checkout.session.async_payment_succeeded` to this exact path.

The webhook adapter disables automatic body parsing so signature checks operate on the raw bytes. Do not place the signing secret in browser code or send a Stripe secret to the client.

## Environment

All values below are server-side. Example entries in `.env.example` are placeholders only.

- `SUPABASE_URL` and `SUPABASE_SECRET_KEY` (or the existing supported service-role key) for the dedicated Hotel OS database.
- `HOTEL_PROPERTY_ID` for the property whose inventory is being sold.
- `HOTEL_PUBLIC_BASE_URL` as the explicit trusted HTTPS guest-site origin. Stripe requires this explicit value and refuses the prohibited legacy `hotel-os-livid.vercel.app` host.
- `HOTEL_PAYMENTS_ENABLED=true` and `HOTEL_STRIPE_CHECKOUT_ENABLED=true` are both required. Both are shown as `false` by default; do not turn them on as part of code development.
- `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` are server-only. Preview/development must use a Stripe test key; live keys are accepted by this handler only in a verified production environment.
- Production also requires `HOTEL_REAL_PROPERTY_VERIFIED=true`. This flag is an operational assertion, not a substitute for hotel approval, identity, legal, payout or provider acceptance.

Never configure a live key for preview, local development or tests. No real checkout or transaction was run for this change. The user’s direction is to prepare the code for a future self-payment, not deploy or activate checkout.

## Verification and open acceptance

Local evidence for this increment is recorded in [ENGINEERING_HANDOFF.md](ENGINEERING_HANDOFF.md). Automated mocks validate hosted-session creation, idempotency key, signatures, callback state, provider separation, status checking, and webhook settlement request. The new PostgreSQL test checks service-role-only grants, one-time settlement, folio writes, event deduplication, and mismatch handling; it runs only in the disposable GitHub Actions PostgreSQL container. Wait for that CI job after publishing the change.

Before activation, the hotel must verify Stripe account country and NGN acceptance, business identity, payout bank/currency, fees, tax handling, refund/dispute policies, webhook endpoint/signing secret, callback domain, support ownership and finance reconciliation, and give explicit approval. Per instruction, no payment sandbox checkout or live transaction was run for this implementation. The automated checks use synthetic requests and do not establish provider acceptance.
