# Hotel OS Vercel release checks

The approved development base is `879b290ac4df5d05c77dbd30a7ea0e0297b5c49e`. Record the full candidate SHA and keep the release evidence with that SHA. Push, merge, and deployment each require approval.

## Verify the candidate

1. Confirm a clean checkout, record `git rev-parse HEAD`, and run `git merge-base --is-ancestor 879b290ac4df5d05c77dbd30a7ea0e0297b5c49e HEAD`.
2. Run `npm run typecheck`, the isolated Node regression suite from `.github/workflows/isolated-regression.yml`, and that workflow's full migration and concurrency checks in a disposable PostgreSQL 16 database. Leave provider sandbox and production smoke tests disabled.
3. Build that SHA with `npm run build` and `vercel build`. Record the CLI and Node versions and the project settings used. Confirm the generated output includes the public pages and no server source, SQL migrations, scripts, or tests among the static files. Check there are at most 12 function bundles if targeting Hobby. Keep `/api/marketing-config` routed through `/api/public-availability`.
4. Record the active deployment ID and commit, the database migration head, and a restorable database backup or recovery point before an approved release. Exercise representative guest and staff flows against an isolated candidate configuration with the payment flags off.

## Environment variable names

Compare project configuration by name and scope. Use the isolated project's property and credentials for local or preview checks.

| Purpose | Names |
| --- | --- |
| Supabase and property scope | `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` or `SUPABASE_ANON_KEY`, `SUPABASE_SECRET_KEY` or `SUPABASE_SERVICE_ROLE_KEY`, `HOTEL_PROPERTY_ID` |
| Guest origin, callback origin, and activation | `HOTEL_PUBLIC_URL`, `HOTEL_PUBLIC_BASE_URL`, `HOTEL_REAL_PROPERTY_VERIFIED`, `HOTEL_PAYMENTS_ENABLED` |
| Paystack | `PAYSTACK_SECRET_KEY`, `PAYSTACK_WEBHOOK_SECRET`, `PAYSTACK_REQUIRE_MODERN_SIGNATURE`, `HOTEL_TEST_PURCHASE_ENABLED`, `HOTEL_REFUND_EXECUTION_ENABLED` |
| Stripe | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `HOTEL_STRIPE_CHECKOUT_ENABLED` |
| Transactional email | `RESEND_API_KEY`, `HOTEL_BOOKING_EMAIL_FROM` |

Both public URL settings should use the hotel's HTTPS origin. Keep payment, Stripe, test purchase, and refund execution flags `false` until authorized. The operator-only refund environment override belongs to the explicit reconciliation workflow. Marketing and leads have a separate variable list in [marketing setup](MARKETING_SETUP.md) and the [Hotel OS marketing guide](HOTEL_OS_B2B_MARKETING.md).

## Rollback after an approved release

1. Pause affected hotel writes and payment or refund entry points if needed. Record the affected interval and payment references awaiting reconciliation.
2. Restore the previous known-good deployment using the recorded Vercel deployment ID and verify that it serves the expected commit. Check booking availability, staff access, verified receipt lookup, and My Stay with approved smoke fixtures.
3. Check database compatibility with the restored app. The daily-close migration adds tables and functions, so prefer leaving those in place and retaining the audit history. If schema or data recovery is required, pause writes and choose a reviewed forward correction or a restore into an isolated database. Reconcile reservations, captures, and ledger changes after the recovery point before resuming traffic.
4. Confirm that payment references with uncertain outcomes are reconciled before retrying any payment or refund. Document the recovery and resume writes only after the verification checks pass.
